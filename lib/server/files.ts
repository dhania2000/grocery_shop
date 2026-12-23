import { randomBytes } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import type { Me, Permission } from '@/lib/permissions'
import { AuthError, LostFileError, UserError } from './errors'
import { sharedPhoto } from './library'
import { sha256 } from './hash'
import { getPool } from './mysql'

/** Files live in the database (migration 004): a host may replace the app's folder with every new version. Small pieces, for hosts that limit the size of one query. */
const TABLE = `CREATE TABLE IF NOT EXISTS attachment_data (attachment_id BIGINT UNSIGNED NOT NULL, part SMALLINT UNSIGNED NOT NULL, data MEDIUMTEXT CHARACTER SET ascii NOT NULL COMMENT 'base64', PRIMARY KEY (attachment_id, part)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
const PIECE = 400_000
let made: Promise<unknown> | undefined
const table = () => (made ??= getPool().query(TABLE).catch((e) => { made = undefined; throw e }))
async function keep(id: number, buf: Buffer) {
  await table()
  const text = buf.toString('base64')
  for (let n = 0; n * PIECE < text.length; n++) await getPool().query('INSERT IGNORE INTO attachment_data (attachment_id, part, data) VALUES (?,?,?)', [id, n, text.slice(n * PIECE, (n + 1) * PIECE)])
}
async function load(id: number, key: string, size: number) {
  await table()
  const [parts] = (await getPool().query('SELECT data FROM attachment_data WHERE attachment_id=? ORDER BY part', [id])) as unknown as [{ data: string }[]]
  const buf = Buffer.from(parts.map((p) => p.data).join(''), 'base64')
  if (parts.length && buf.length === size) return buf
  // Added before files moved into the database: taken over the first time it is opened.
  const old = await readFile(path.join(root(), key)).catch(() => { throw new LostFileError('फ़ाइल सर्वर पर नहीं है, फिर से जोड़ें') })
  await keep(id, old)
  return old
}
/** Where files were kept earlier. Outside /public on purpose: they are only reachable through the permission check below. */
const root = () => path.resolve(/* turbopackIgnore: true */ process.env.STORAGE_DIR || 'storage')

/** Kind of file → who may add it, who may open it, and whether it is a private document. */
const KINDS: Record<string, { add: Permission[] | null; see: Permission[] | null; private: boolean }> = {
  product: { add: ['product.manage'], see: null, private: false },
  customer: { add: ['customer.manage'], see: ['customer.manage', 'credit.create', 'credit.collect'], private: false },
  logo: { add: ['settings.manage'], see: null, private: false },
  bill: { add: ['purchase.manage', 'expense.create'], see: ['purchase.manage', 'report.view'], private: false },
  /** A person's own photo: everyone may set their own. */
  person: { add: null, see: null, private: false },
  document: { add: ['service.manage'], see: ['document.view'], private: true },
}
const TYPES: [string, string, (b: Buffer) => boolean][] = [
  ['image/jpeg', 'jpg', (b) => b[0] === 0xff && b[1] === 0xd8],
  ['image/png', 'png', (b) => b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'],
  ['image/webp', 'webp', (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP'],
  ['application/pdf', 'pdf', (b) => b.subarray(0, 5).toString() === '%PDF-'],
]
const has = (me: Me, list: Permission[]) => list.some((p) => me.permissions.includes(p))

export async function saveFile(me: Me, kind: string, file: File, job?: { uuid: string; name: string }) {
  const k = Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined
  if (!k) throw new UserError('गलत फ़ाइल')
  if (k.add && !has(me, k.add)) throw new AuthError('फ़ाइल जोड़ने की अनुमति नहीं है')
  if (file.size > 5 * 1024 * 1024) throw new UserError('फ़ाइल 5 MB से छोटी होनी चाहिए')
  const buf = Buffer.from(await file.arrayBuffer())
  // The real content decides the type, never the name the phone sent.
  const type = TYPES.find(([, , test]) => test(buf))
  if (!type || (type[1] === 'pdf' && !['bill', 'document'].includes(kind))) throw new UserError('सिर्फ फोटो या PDF चलेगी')

  const db = getPool()
  let jobId: number | null = null
  if (kind === 'document') {
    const [j] = (await db.query('SELECT id, created_by, assigned_to FROM service_requests WHERE uuid=? AND shop_id=?', [job?.uuid ?? '', me.shopId])) as unknown as [{ id: number; created_by: number; assigned_to: number }[]]
    if (!j[0]) throw new UserError('काम नहीं मिला')
    if (!me.permissions.includes('service.view_all') && ![j[0].created_by, j[0].assigned_to].includes(me.id)) throw new AuthError('यह काम आपका नहीं है')
    jobId = j[0].id
  }
  const key = `${kind}/${randomBytes(18).toString('hex')}.${type[1]}`
  const [set] = (await db.query(`SELECT setting_value v FROM shop_settings WHERE shop_id=? AND setting_key='document_retention_days'`, [me.shopId])) as unknown as [{ v: string }[]]
  const [r] = (await db.query(`INSERT INTO attachments (shop_id, storage_key, original_name, mime_type, size_bytes, sha256, is_sensitive, retention_until, uploaded_by) VALUES (?,?,?,?,?,?,?,${k.private ? 'CURDATE() + INTERVAL ? DAY' : '?'},?)`,
    [me.shopId, key, file.name.slice(0, 200), type[0], buf.length, sha256(buf), k.private ? 1 : 0, k.private ? Number(set[0]?.v ?? 180) : null, me.id])) as unknown as [{ insertId: number }]
  await keep(r.insertId, buf)
  if (jobId) {
    const name = String(job?.name ?? 'दस्तावेज').slice(0, 80)
    const [u] = (await db.query(`UPDATE service_request_documents SET attachment_id=?, status='received' WHERE service_request_id=? AND document_type=? AND attachment_id IS NULL LIMIT 1`, [r.insertId, jobId, name])) as unknown as [{ affectedRows: number }]
    if (!u.affectedRows) await db.query(`INSERT INTO service_request_documents (service_request_id, attachment_id, document_type, status) VALUES (?,?,?,'received')`, [jobId, r.insertId, name])
    await db.query('UPDATE shops SET data_rev=data_rev+1 WHERE id=?', [me.shopId])
  }
  if (kind === 'person') await db.query('UPDATE users SET photo_url=? WHERE id=?', [`/api/files/${r.insertId}`, me.id])
  await db.query('INSERT INTO audit_logs SET ?', [{ shop_id: me.shopId, user_id: me.id, action: 'file_upload', entity_type: 'attachment', entity_id: r.insertId, reason: kind }])
  return { id: r.insertId, url: `/api/files/${r.insertId}` }
}

export async function openFile(me: Me, id: number) {
  const db = getPool()
  const [rows] = (await db.query('SELECT * FROM attachments WHERE id=? AND deleted_at IS NULL', [id])) as unknown as [Record<string, any>[]]
  const f = rows[0]?.shop_id === me.shopId || (rows[0] && String(rows[0].storage_key).startsWith('product/') && (await sharedPhoto(me, `/api/files/${id}`))) ? rows[0] : undefined
  if (!f) throw new UserError('फ़ाइल नहीं मिली')
  const k = KINDS[String(f.storage_key).split('/')[0]]
  let allowed = !!k && (!k.see || has(me, k.see))
  if (allowed && k.private && !me.permissions.includes('service.view_all')) {
    // An operator opens the papers of his own work only.
    const [own] = (await db.query('SELECT 1 FROM service_request_documents d JOIN service_requests j ON j.id=d.service_request_id WHERE d.attachment_id=? AND ? IN (j.created_by, j.assigned_to) LIMIT 1', [id, me.id])) as unknown as [unknown[]]
    allowed = own.length > 0
  }
  if (!allowed) {
    await db.query('INSERT INTO audit_logs SET ?', [{ shop_id: me.shopId, user_id: me.id, action: 'permission_denied', entity_type: 'attachment', entity_id: id }])
    throw new AuthError('यह फ़ाइल देखने की अनुमति नहीं है')
  }
  if (k.private) await db.query('INSERT INTO audit_logs SET ?', [{ shop_id: me.shopId, user_id: me.id, action: 'file_open', entity_type: 'attachment', entity_id: id }])
  return { type: String(f.mime_type), private: k.private, data: await load(id, String(f.storage_key), Number(f.size_bytes)) }
}

/** Private documents are removed when their keep-until date passes; the record of having had them stays. */
export async function purgeExpired() {
  await table()
  const db = getPool()
  const [rows] = (await db.query('SELECT id, storage_key FROM attachments WHERE deleted_at IS NULL AND retention_until < CURDATE() LIMIT 500')) as unknown as [{ id: number; storage_key: string }[]]
  for (const f of rows) {
    await rm(path.join(root(), f.storage_key), { force: true })
    await db.query('DELETE FROM attachment_data WHERE attachment_id=?', [f.id])
    await db.query('UPDATE attachments SET deleted_at=UTC_TIMESTAMP() WHERE id=?', [f.id])
    await db.query('UPDATE service_request_documents SET attachment_id=NULL WHERE attachment_id=?', [f.id])
  }
  return rows.length
}
