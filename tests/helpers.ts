import { randomUUID } from 'node:crypto'
import mysql from 'mysql2/promise'
import { migrate } from '../scripts/migrate.mjs'
import type { Me, Permission } from '@/lib/permissions'

/** Each test file gets its own throwaway database on TEST_DATABASE_URL's server. */
export async function setup(name: string) {
  const server = process.env.TEST_DATABASE_URL
  if (!server) throw new Error('Set TEST_DATABASE_URL, e.g. mysql://root@127.0.0.1:3417')
  const db = `ad_test_${name}`
  const admin = await mysql.createConnection(server)
  await admin.query(`DROP DATABASE IF EXISTS ${db}`)
  await admin.query(`CREATE DATABASE ${db} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  await admin.end()
  const uri = `${server.replace(/\/$/, '')}/${db}`
  process.env.DATABASE_URL = uri
  await migrate(uri, () => {})

  const { getPool } = await import('@/lib/server/mysql')
  const { execute } = await import('@/lib/server/commands')
  const { checkIntegrity } = await import('@/lib/server/integrity')
  const pool = getPool()
  const q = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args))[0] as Record<string, any>[]
  const gl = async (code: string) => Number((await q(`SELECT COALESCE(SUM(jl.debit_paise-jl.credit_paise),0) b FROM journal_lines jl JOIN financial_accounts f ON f.id=jl.account_id WHERE f.code=?`, [code]))[0].b)

  const user = async (role: string): Promise<Me> => {
    const [u] = (await pool.query(`INSERT INTO users (organization_id, name, mobile) VALUES (1, ?, ?)`, [role, `9${Math.floor(Math.random() * 1e9)}`.padEnd(10, '0')])) as unknown as [{ insertId: number }]
    await pool.query('INSERT INTO role_assignments (user_id, shop_id, role_id) SELECT ?, 1, id FROM roles WHERE code=?', [u.insertId, role])
    const perms = await q('SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id JOIN roles r ON r.id=rp.role_id WHERE r.code=?', [role])
    return { id: u.insertId, shopId: 1, name: role, mobile: '', role, roleHi: role, permissions: perms.map((p) => p.code as Permission) }
  }
  const owner = await user('owner')
  const run = (type: string, payload: unknown, me = owner, id = randomUUID(), at = Date.now()) => execute(me, { id, type, payload, at })
  /** Runs a command that must succeed. */
  const ok = async (type: string, payload: unknown, me = owner, id = randomUUID()) => {
    const r = await run(type, payload, me, id)
    if (!r.ok) throw new Error(`${type}: ${r.error}`)
    return { ...r.data, id } as Record<string, any> & { id: string }
  }
  const product = async (nameHi: string, pricePaise: number, costPaise: number, openingStock: number, mode = 'weight') =>
    (await ok('product.save', { nameHi, mode, pricePaise, costPaise, openingStock })).id
  const customer = async (name: string, type = 'udhar') => (await ok('customer.save', { name, type })).id
  const line = (productUuid: string, qtyBase: number, unitPricePaise: number, extra = {}) => ({ productUuid, name: '', qtyBase, qtyLabel: `${qtyBase}`, unitPricePaise, ...extra })
  const sound = async () => (await checkIntegrity(pool, 1)).filter((c) => !c.ok)
  return { pool, uri, q, gl, user, owner, run, ok, product, customer, line, sound, cash: (paise: number) => ({ method: 'cash', paise }), upi: (paise: number) => ({ method: 'upi', paise }) }
}
export type T = Awaited<ReturnType<typeof setup>>
