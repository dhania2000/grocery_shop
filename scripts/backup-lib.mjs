import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'
import mysql from 'mysql2/promise'
import { migrate } from './migrate.mjs'

const MAGIC = Buffer.from('ADB1')
const HEAD = 4 + 16 + 12
const connect = (uri) => mysql.createConnection({
  uri, charset: 'utf8mb4', timezone: 'Z', dateStrings: true, jsonStrings: true, supportBigNumbers: true, bigNumberStrings: true,
  ...(process.env.DATABASE_SSL === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
})
const keyOf = (secret, salt) => {
  if (!secret || secret.length < 16) throw new Error('BACKUP_KEY (at least 16 characters) is not set')
  return scryptSync(secret, salt, 32)
}

async function* walk(dir, base = dir) {
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) yield* walk(p, base)
    else yield path.relative(base, p).replaceAll('\\', '/')
  }
}

/** Writes one encrypted file with every table and every stored document. The database is read as one consistent snapshot. */
export async function backup({ uri, secret, dir, storage }) {
  await mkdir(dir, { recursive: true })
  const db = await connect(uri)
  const name = `apni-dukaan-${new Date().toISOString().replace(/[:.]/g, '-')}.adb`
  const full = path.join(dir, name)
  const [salt, iv] = [randomBytes(16), randomBytes(12)]
  const cipher = createCipheriv('aes-256-gcm', keyOf(secret, salt), iv)
  let rows = 0
  async function* lines() {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
    await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT')
    const [tables] = await db.query("SELECT table_name t FROM information_schema.tables WHERE table_schema=DATABASE() AND table_type='BASE TABLE' ORDER BY 1")
    yield `${JSON.stringify({ v: 1, at: new Date().toISOString() })}\n`
    for (const { t } of tables) {
      if (t === 'schema_migrations') continue
      const step = t === 'attachment_data' ? 20 : 1000 // photos are big: a few at a time
      for (let from = 0; ; from += step) {
        const [part] = await db.query(`SELECT * FROM \`${t}\` ORDER BY 1, 2 LIMIT ${step} OFFSET ${from}`)
        if (part.length) yield `${JSON.stringify({ t, r: part })}\n`
        rows += part.length
        if (part.length < step) break
      }
    }
    for await (const f of walk(storage)) yield `${JSON.stringify({ f, d: (await readFile(path.join(storage, f))).toString('base64') })}\n`
    yield `${JSON.stringify({ end: rows })}\n`
  }
  try {
    await writeFile(`${full}.part`, Buffer.concat([MAGIC, salt, iv]))
    await pipeline(Readable.from(lines()), createGzip(), cipher, createWriteStream(`${full}.part`, { flags: 'a' }))
    const f = await open(`${full}.part`, 'a')
    await f.write(cipher.getAuthTag())
    await f.close()
    await rename(`${full}.part`, full)
  } catch (e) {
    await rm(`${full}.part`, { force: true })
    throw e
  } finally {
    await db.end()
  }
  const hash = createHash('sha256')
  await pipeline(createReadStream(full), new Transform({ transform(c, _, cb) { hash.update(c); cb() } }).resume())
  return { name, size: (await stat(full)).size, sha256: hash.digest('hex'), rows }
}

async function* entries(file, secret) {
  const size = (await stat(file)).size
  const f = await open(file)
  const head = Buffer.alloc(HEAD)
  const tag = Buffer.alloc(16)
  await f.read(head, 0, HEAD, 0)
  await f.read(tag, 0, 16, size - 16)
  await f.close()
  if (!head.subarray(0, 4).equals(MAGIC)) throw new Error('This is not an Apni Dukaan backup')
  const d = createDecipheriv('aes-256-gcm', keyOf(secret, head.subarray(4, 20)), head.subarray(20, HEAD)).setAuthTag(tag)
  const out = createGunzip()
  const done = pipeline(createReadStream(file, { start: HEAD, end: size - 17 }), d, out)
  done.catch((e) => out.destroy(e))
  for await (const l of createInterface({ input: out, crlfDelay: Infinity })) yield JSON.parse(l)
  await done
}

/** Reads the whole file and proves it is complete and untampered, without touching any database. */
export async function verify(file, secret) {
  let rows = 0
  let end = -1
  for await (const e of entries(file, secret)) {
    if (e.t) rows += e.r.length
    if (e.end !== undefined) end = e.end
  }
  if (end !== rows) throw new Error(`Backup is incomplete: ${rows} of ${end} rows`)
  return rows
}

/** Restores into an EMPTY database only, so a mistake can never overwrite a running shop. */
export async function restore({ uri, secret, file, storage, log = console.log }) {
  await verify(file, secret)
  await migrate(uri, log)
  const db = await connect(uri)
  try {
    const [[u]] = await db.query('SELECT COUNT(*) n FROM users')
    if (Number(u.n) > 0) throw new Error('This database already has users. Restore only into a new, empty database.')
    await db.query('SET FOREIGN_KEY_CHECKS=0')
    const [tables] = await db.query("SELECT table_name t FROM information_schema.tables WHERE table_schema=DATABASE() AND table_type='BASE TABLE'")
    const known = new Set(tables.map((t) => t.t))
    for (const t of known) if (t !== 'schema_migrations') await db.query(`DELETE FROM \`${t}\``)
    let rows = 0
    await db.beginTransaction()
    for await (const e of entries(file, secret)) {
      if (e.t && known.has(e.t)) {
        const cols = Object.keys(e.r[0])
        await db.query(`INSERT INTO \`${e.t}\` (${cols.map((c) => `\`${c}\``).join(',')}) VALUES ?`, [e.r.map((r) => cols.map((c) => r[c]))])
        rows += e.r.length
      } else if (e.f && storage) {
        const p = path.resolve(storage, e.f)
        if (!p.startsWith(path.resolve(storage) + path.sep)) throw new Error('Bad path in backup')
        await mkdir(path.dirname(p), { recursive: true })
        await writeFile(p, Buffer.from(e.d, 'base64'))
      }
    }
    await db.query('DELETE FROM user_sessions')
    await db.commit()
    return rows
  } finally {
    await db.end()
  }
}
