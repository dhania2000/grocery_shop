import { afterAll, beforeAll, expect, test } from 'vitest'
import { setup, type T } from './helpers'

let t: T
beforeAll(async () => { t = await setup('scale') }, 60_000)
afterAll(() => t.pool.end())

test('45 a big shop: 3000 items, 3000 customers, 6000 bills stay quick', async () => {
  const id = await t.product('नमूना', 4500, 4000, 1_000_000_000)
  const many = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
  const insert = async (table: string, cols: string, rows: unknown[][]) => { for (let i = 0; i < rows.length; i += 1000) await t.pool.query(`INSERT INTO ${table} (${cols}) VALUES ?`, [rows.slice(i, i + 1000)]) }
  const [p] = await t.q('SELECT * FROM products WHERE uuid=?', [id])
  const copy = Object.keys(p).filter((k) => !['id', 'uuid', 'name_hi', 'sku'].includes(k))
  await t.pool.query(`INSERT INTO products (uuid, name_hi, ${copy.join(',')}) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1000) SELECT UUID(), CONCAT('सामान ', i), ${copy.map((c) => `p.${c}`).join(',')} FROM n JOIN products p ON p.id=${p.id}`)
  await t.pool.query(`INSERT INTO products (uuid, name_hi, ${copy.join(',')}) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1000) SELECT UUID(), CONCAT('माल ', i, '-', k), ${copy.map((c) => `p.${c}`).join(',')} FROM n JOIN (SELECT 1 k UNION SELECT 2) m JOIN products p ON p.id=${p.id}`)
  await insert('customers', 'shop_id, account_type_id, uuid, name, mobile', many(3000).map((i) => [1, 1, crypto.randomUUID(), `ग्राहक ${i}`, String(9000000000 + i)]))
  const first = (await t.ok('sale.create', { lines: [t.line(id, 1000, 4500)], payments: [t.cash(4500)] })).id
  const [s] = await t.q('SELECT * FROM sales WHERE uuid=?', [first])
  const sc = Object.keys(s).filter((k) => !['id', 'uuid', 'invoice_no'].includes(k))
  for (const k of many(6)) await t.pool.query(`INSERT INTO sales (uuid, invoice_no, ${sc.join(',')}) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1000) SELECT UUID(), CONCAT('S', ?, '-', i), ${sc.map((c) => `s.${c}`).join(',')} FROM n JOIN sales s ON s.id=${s.id}`, [k])
  const [it] = await t.q('SELECT * FROM sale_items WHERE sale_id=? LIMIT 1', [s.id])
  const ic = Object.keys(it).filter((k) => !['id', 'sale_id'].includes(k))
  await t.pool.query(`INSERT INTO sale_items (sale_id, ${ic.join(',')}) SELECT s.id, ${ic.map((c) => `i.${c}`).join(',')} FROM sales s JOIN sale_items i ON i.id=${it.id} WHERE s.id<>${s.id}`)

  const { pull } = await import('@/lib/server/pull')
  const { runReport } = await import('@/lib/server/reports')
  const took = async (f: () => Promise<unknown>) => { const a = performance.now(); const r = await f(); return [Math.round(performance.now() - a), r] as const }
  const [ms1, data] = await took(() => pull(t.owner))
  const [ms2] = await took(() => t.ok('sale.create', { lines: [t.line(id, 1000, 4500)], payments: [t.cash(4500)] }))
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)
  const [ms3] = await took(() => runReport(t.owner, 'product_sales', { from: today, to: today }))
  console.log(`pull ${ms1} ms, ${Math.round(JSON.stringify(data).length / 1024)} KB; one bill ${ms2} ms; report ${ms3} ms`)
  expect(ms1).toBeLessThan(4000)
  expect(ms2).toBeLessThan(1500)
  expect(ms3).toBeLessThan(2000)
}, 60_000)
