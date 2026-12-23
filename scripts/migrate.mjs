// Applies database/apni_dukaan.sql and database/migrations/*.sql, each exactly once.
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { dbUrl, missingDb } from './db-url.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'database')

export async function migrate(uri, log = console.log) {
  const conn = await mysql.createConnection({ uri, multipleStatements: true, charset: 'utf8mb4', timezone: 'Z' })
  try {
    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(120) NOT NULL PRIMARY KEY, sha256 CHAR(64) NOT NULL, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
    const [done] = await conn.query('SELECT name FROM schema_migrations')
    const applied = new Set(done.map((r) => r.name))
    // Databases created earlier through phpMyAdmin already hold the base schema and maybe later files.
    const has = async (table) => (await conn.query('SHOW TABLES LIKE ?', [table]))[0].length > 0
    const already = { 'apni_dukaan.sql': await has('organizations'), '002_business_engine.sql': await has('supplier_ledger'), '003_product_library.sql': await has('catalog_reviews') }
    const files = ['apni_dukaan.sql', ...(await readdir(path.join(root, 'migrations'))).filter((f) => f.endsWith('.sql')).sort()]
    for (const f of files) {
      if (applied.has(f)) continue
      const sql = await readFile(f === 'apni_dukaan.sql' ? path.join(root, f) : path.join(root, 'migrations', f), 'utf8')
      if (already[f]) log(`= ${f} (already in database)`)
      else {
        await conn.query(sql)
        log(`+ ${f}`)
      }
      await conn.query('INSERT INTO schema_migrations (name, sha256) VALUES (?, ?)', [f, createHash('sha256').update(sql).digest('hex')])
    }
  } finally {
    await conn.end()
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!dbUrl()) {
    console.error(`Not set: ${missingDb().join(', ')} (see .env.example)`)
    process.exit(1)
  }
  migrate(dbUrl()).then(() => console.log('Database is up to date'), (e) => { console.error(e.message); process.exit(1) })
}
