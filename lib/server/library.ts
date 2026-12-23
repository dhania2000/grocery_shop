import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { RowDataPacket } from 'mysql2/promise'
import type { Attrs, Group, Library, MasterVariant, Pack } from '@/lib/library'
import type { Me } from '@/lib/permissions'
import { UserError } from './errors'
import { getPool, HOST_SHOP } from './mysql'
import seed from './library-seed.json'

type R = Record<string, any>
export const FILE = '003_product_library.sql'
const MODE: Record<string, 'weight' | 'volume' | 'packed'> = { loose_weight: 'weight', loose_volume: 'volume', packed: 'packed' }
export const SEED_REV = createHash('sha256').update(JSON.stringify(seed)).digest('hex').slice(0, 12)
/** The same library entry has the same id in every database, for ever. */
export const seedId = (code: string) => { const h = createHash('sha256').update(`apni-dukaan:${code}`).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}` }
export const json = <T,>(v: unknown, none: T): T => { if (!v) return none; if (typeof v !== 'string') return v as T; try { return JSON.parse(v) as T } catch { return none } }

/** "g 0 500 1000" → loose by weight, 500 g packet, 1 kg packet. "p" → one piece. */
export function sizes(s: string) {
  const [unit, ...list] = s.split(' ')
  if (unit === 'p') return [{ mode: 'packed', net: null as number | null, unit: null as string | null }]
  const base = unit === 'm' ? 'ml' : unit === 'n' ? 'pc' : 'g'
  return list.map(Number).map((n) => (n ? { mode: 'packed', net: n, unit: base } : { mode: unit === 'm' ? 'loose_volume' : 'loose_weight', net: null, unit: null }))
}

/** The SQL is put into the build (next.config.mjs), so it is there even when the host keeps only the built app. */
const sql = async () => process.env.LIBRARY_SQL || readFile(path.join(/* turbopackIgnore: true */ process.cwd(), 'database', 'migrations', FILE), 'utf8')

/** Adds the library's tables if they are missing and fills or refreshes the shared list. Safe to run again, and from two servers at once. */
async function prepare() {
  const conn = await getPool().getConnection()
  let locked = false
  try {
    const q = async (s: string, a: unknown[] = []) => (await conn.query(s, a))[0] as RowDataPacket[]
    const ready = async () => (await q(`SHOW TABLES LIKE 'catalog_reviews'`)).length > 0
    if ((await ready()) && (await q('SELECT 1 FROM catalog_groups WHERE seed_rev=? LIMIT 1', [SEED_REV])).length) return
    // Never waits long for a busy table, and never holds the shop up.
    await conn.query('SET SESSION lock_wait_timeout=20')
    locked = Number((await q(`SELECT GET_LOCK('apni-dukaan-library', 50) l`))[0].l) === 1
    if (!locked) throw new Error('library: another server is still preparing it')
    if (!(await ready())) {
      const parts = (await sql()).replace(/^\s*--.*$/gm, '').split(/;\s*(?:\r?\n|$)/).map((x) => x.trim()).filter(Boolean)
      for (const s of parts) {
        // An earlier start may have stopped half way: what is already there is left alone.
        try { await conn.query(s) } catch (e) { if (!['ER_DUP_FIELDNAME', 'ER_TABLE_EXISTS_ERROR', 'ER_DUP_KEYNAME'].includes((e as { code?: string }).code ?? '')) throw e }
      }
      if ((await q(`SHOW TABLES LIKE 'schema_migrations'`)).length) await conn.query('INSERT IGNORE INTO schema_migrations (name, sha256) VALUES (?,?)', [FILE, createHash('sha256').update(await sql()).digest('hex')])
    }
    if ((await q('SELECT 1 FROM catalog_groups WHERE seed_rev=? LIMIT 1', [SEED_REV])).length) return
    await conn.beginTransaction()
    const group = 'INSERT INTO catalog_groups (uuid, parent_id, level, category, name_hi, name_en, aliases, image, sell_mode, sort_order, seed_rev) VALUES ? ON DUPLICATE KEY UPDATE parent_id=VALUES(parent_id), category=VALUES(category), name_hi=VALUES(name_hi), name_en=VALUES(name_en), aliases=VALUES(aliases), image=COALESCE(VALUES(image), image), sell_mode=VALUES(sell_mode), is_active=1, sort_order=VALUES(sort_order), seed_rev=VALUES(seed_rev)'
    const many = async (s: string, list: unknown[][]) => { for (let n = 0; n < list.length; n += 500) await conn.query(s, [list.slice(n, n + 500)]) }
    const idsOf = async () => new Map((await q('SELECT id, uuid FROM catalog_groups WHERE shop_id IS NULL')).map((r) => [r.uuid as string, r.id as number]))
    const image = (x: object) => ('image' in x ? (x.image as string) : null)
    // An entry keeps its id when it moves to another family, so a shop's items stay linked to it.
    await many(group, seed.parents.map((p, n) => [seedId(p.id), null, 'parent', p.category, p.hi, p.en, JSON.stringify(p.aliases), image(p), sizes(p.sizes)[0].mode, n * 10, SEED_REV]))
    let ids = await idsOf()
    await many(group, seed.parents.flatMap((p) => p.types.map((t, n) => [seedId(t.id), ids.get(seedId(p.id)), 'type', p.category, t.hi, t.en, JSON.stringify(t.aliases), image(t), sizes(('sizes' in t && t.sizes) || p.sizes)[0].mode, n * 10, SEED_REV])))
    ids = await idsOf()
    const variants = seed.parents.flatMap((p) => p.types.flatMap((t) => sizes(('sizes' in t && t.sizes) || p.sizes).map((v, n) => [seedId(`${t.id}/${v.mode === 'packed' ? v.net ?? 'pc' : 'loose'}`), ids.get(seedId(t.id)), v.mode, v.net, v.unit, n * 10, SEED_REV])))
    await many('INSERT INTO catalog_variants (uuid, group_id, sell_mode, net_qty, net_unit, sort_order, seed_rev) VALUES ? ON DUPLICATE KEY UPDATE group_id=VALUES(group_id), sell_mode=VALUES(sell_mode), net_qty=VALUES(net_qty), net_unit=VALUES(net_unit), is_active=1, sort_order=VALUES(sort_order), seed_rev=VALUES(seed_rev)', variants)
    // What an older list had and this one does not: put away, unless a shop keeps something in it. Never deleted.
    await conn.query('UPDATE catalog_variants SET is_active=0 WHERE seed_rev IS NOT NULL AND seed_rev<>?', [SEED_REV])
    // A shop's own wording of a type follows it to its new family.
    await conn.query(`UPDATE catalog_groups o JOIN catalog_groups m ON m.id=o.master_id JOIN catalog_groups p ON p.id=o.parent_id SET o.parent_id=m.parent_id
        WHERE o.level='type' AND p.shop_id IS NULL AND p.seed_rev IS NOT NULL AND p.seed_rev<>? AND m.seed_rev=?`, [SEED_REV, SEED_REV])
    for (const level of ['type', 'parent']) {
      const old = await q(`SELECT g.id FROM catalog_groups g WHERE g.shop_id IS NULL AND g.level=? AND g.is_active=1 AND g.seed_rev IS NOT NULL AND g.seed_rev<>?
          AND NOT EXISTS (SELECT 1 FROM products p WHERE p.group_id=g.id AND p.deleted_at IS NULL) AND NOT EXISTS (SELECT 1 FROM catalog_groups c WHERE c.parent_id=g.id AND c.is_active=1)`, [level, SEED_REV])
      if (old.length) await conn.query('UPDATE catalog_groups SET is_active=0 WHERE id IN (?)', [old.map((r) => r.id)])
    }
    await conn.query('UPDATE catalog_groups o JOIN catalog_groups m ON m.id=o.master_id SET o.is_active=0 WHERE m.is_active=0 AND m.seed_rev<>?', [SEED_REV])
    await conn.commit()
  } catch (e) {
    await conn.rollback().catch(() => {})
    throw e
  } finally {
    if (locked) await conn.query(`SELECT RELEASE_LOCK('apni-dukaan-library')`).catch(() => {})
    await conn.query('SET SESSION lock_wait_timeout=DEFAULT').catch(() => {})
    conn.release()
  }
}

const state = globalThis as unknown as { adLibrary?: { at: number; ok: Promise<boolean> } }
/** True when the library can be used. A failure never stops billing: the shop works as before and it is tried again a minute later. */
export function libraryReady() {
  const s = state.adLibrary
  if (s && Date.now() < s.at) return s.ok
  const ok = prepare().then(() => true, (e) => {
    console.error('[library]', e)
    if (state.adLibrary?.ok === ok) state.adLibrary = { at: Date.now() + 60000, ok: Promise.resolve(false) }
    return false
  })
  state.adLibrary = { at: Infinity, ok }
  return ok
}
export async function needLibrary() {
  if (!(await libraryReady())) throw new UserError('सामान की लाइब्रेरी अभी तैयार नहीं है। थोड़ी देर बाद फिर करें।')
}

/** Changes whenever the shared library does. */
export async function libraryRev() {
  const [r] = (await getPool().query(`SELECT COUNT(*) n FROM catalog_reviews WHERE status='approved'`)) as unknown as [{ n: number }[]]
  return `${SEED_REV}.${r[0].n}`
}

/** For a row of the shop's own, `ref` is the uuid the row is known by: its master's, when it only rewords a shared one. */
const wire = (g: R): Group => ({
  uuid: g.ref ?? g.uuid, parentUuid: g.parent ?? null, level: g.level, category: g.category, nameHi: g.name_hi, nameEn: g.name_en ?? undefined, roman: g.name_roman ?? undefined, aliases: json<string[]>(g.aliases, []), description: g.description ?? undefined, image: g.image ?? undefined,
  mode: MODE[g.sell_mode], sort: g.sort_order, active: !!g.is_active, ...(g.shop_id && !g.master_id ? { own: true } : {}),
})

export async function masterLibrary(): Promise<Library> {
  await needLibrary()
  const q = async (s: string) => (await getPool().query(s))[0] as R[]
  const [rev, groups, variants] = await Promise.all([libraryRev(),
    q('SELECT g.*, p.uuid parent FROM catalog_groups g LEFT JOIN catalog_groups p ON p.id=g.parent_id WHERE g.shop_id IS NULL AND g.is_active=1 ORDER BY g.id'),
    q('SELECT v.*, g.uuid gu FROM catalog_variants v JOIN catalog_groups g ON g.id=v.group_id WHERE v.is_active=1 ORDER BY v.group_id, v.sort_order, v.id')])
  const at = new Set(groups.map((g) => g.uuid as string))
  const link = (list: string[]) => list.map(seedId).filter((u) => at.has(u))
  return { rev, cats: seed.categories.map((c) => ({ code: c.code, hi: c.hi, en: c.en, ...('optional' in c && c.optional ? { optional: true } : {}), also: link(c.also) })), packs: seed.packs.map((p) => ({ code: p.code, hi: p.hi, en: p.en, first: p.first as Pack['first'], items: link(p.items) })),
    groups: groups.map(wire), variants: variants.map((v): MasterVariant => ({ uuid: v.uuid, groupUuid: v.gu, mode: MODE[v.sell_mode], ...(v.net_qty === null ? {} : { netQty: Number(v.net_qty), netUnit: v.net_unit }), ...(v.brand ? { brand: v.brand } : {}), ...(v.attributes ? { attrs: json<Attrs>(v.attributes, {}) } : {}), ...(v.image ? { image: v.image } : {}) })) }
}

/** Only this shop's own parents and types, and its own wording for shared ones. */
export const OWN_GROUPS = `SELECT g.*, p.uuid parent, m.uuid ref FROM catalog_groups g LEFT JOIN catalog_groups p ON p.id=g.parent_id LEFT JOIN catalog_groups m ON m.id=g.master_id WHERE g.shop_id={shop} ORDER BY g.id`
export const ownGroups = (rows: R[]) => rows.map(wire)

/** The host shop's owner sees what waits; everyone else sees what became of their own. */
export async function reviews(me: Me) {
  await needLibrary()
  const host = me.shopId === HOST_SHOP
  const rows = (await getPool().query(`SELECT r.id, r.status, r.note, r.created_at at, r.shop_id=? mine, COALESCE(g.name_hi, p.name_hi) name, COALESCE(g.level, 'variant') level, COALESCE(g.category, c.name_hi) category, COALESCE(g.image, i.url) image, COALESCE(gp.name_hi, pg.name_hi) parent
      FROM catalog_reviews r LEFT JOIN catalog_groups g ON g.id=r.group_id LEFT JOIN catalog_groups gp ON gp.id=g.parent_id LEFT JOIN products p ON p.id=r.product_id LEFT JOIN catalog_groups pg ON pg.id=p.group_id LEFT JOIN product_categories c ON c.id=p.category_id LEFT JOIN product_images i ON i.product_id=p.id AND i.is_primary=1
      WHERE r.shop_id=? ${host ? `OR r.status='pending'` : ''} ORDER BY r.status='pending' DESC, r.id DESC LIMIT 100`, [me.shopId, me.shopId]))[0] as R[]
  return { host, list: rows.map((r) => ({ ...r, mine: !!r.mine })) }
}

/** A photo that is part of the shared library, or that the host is asked to look at, may be opened from another shop. */
export async function sharedPhoto(me: Me, url: string) {
  if (!(await libraryReady())) return false
  const [r] = (await getPool().query(`SELECT EXISTS(SELECT 1 FROM catalog_groups WHERE shop_id IS NULL AND image=?) OR EXISTS(SELECT 1 FROM catalog_variants WHERE image=?)
      OR (? AND EXISTS(SELECT 1 FROM catalog_reviews r LEFT JOIN catalog_groups g ON g.id=r.group_id LEFT JOIN product_images i ON i.product_id=r.product_id WHERE r.status='pending' AND (g.image=? OR i.url=?))) ok`,
  [url, url, me.shopId === HOST_SHOP && me.permissions.includes('settings.manage'), url, url])) as unknown as [{ ok: number }[]]
  return !!r[0].ok
}
