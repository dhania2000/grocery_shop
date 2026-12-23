import { randomBytes, randomUUID } from 'node:crypto'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { HOST_SHOP } from './mysql'
import seed from './shop-seed.json'

/** Columns that point at another starting row, and the table that row is in. */
const LINKS: Record<string, Record<string, keyof typeof seed>> = {
  products: { category_id: 'product_categories', tax_config_id: 'tax_configurations' },
  product_aliases: { product_id: 'products' },
  product_images: { product_id: 'products' },
  inventory_balances: { product_id: 'products' },
  service_catalog: { category_id: 'service_categories' },
  service_pricing: { service_id: 'service_catalog' },
  wallet_accounts: { provider_id: 'banking_providers' },
}
const NO_SHOP = ['product_aliases', 'product_images', 'service_pricing']

/** users.mobile must be filled and different for everyone. People sign in with an email now, so it gets a stand-in that no one can type at login. */
export const noMobile = () => `-${randomBytes(6).toString('hex')}`

/** One email is one login on the whole server. Also makes sign-ups wait for each other. */
export async function emailTaken(conn: PoolConnection, email: string) {
  await conn.query('SELECT id FROM organizations WHERE id=1 FOR UPDATE')
  const [r] = await conn.query<RowDataPacket[]>('SELECT 1 FROM users WHERE email=? LIMIT 1', [email])
  return r.length > 0
}

/** Same starting lists as the first shop had on its first day (a test compares the two). */
async function fill(conn: PoolConnection, shop: number) {
  const ids: Record<string, Map<number, number>> = {}
  for (const [table, list] of Object.entries(seed) as [keyof typeof seed, Record<string, unknown>[]][]) {
    ids[table] = new Map()
    for (const { id, ...row } of list) {
      for (const [column, target] of Object.entries(LINKS[table] ?? {})) if (row[column]) row[column] = ids[target].get(Number(row[column]))
      const [r] = await conn.query<ResultSetHeader>(`INSERT INTO ${table} SET ?`, [{ ...row, ...(NO_SHOP.includes(table) ? {} : { shop_id: shop }), ...(table === 'products' ? { uuid: randomUUID() } : {}) }])
      if (id) ids[table].set(Number(id), r.insertId)
    }
  }
}

/**
 * Makes a shop and its owner. The very first sign-up gets the shop that the database came with; every later one gets
 * a new shop with its own books. Call inside a transaction, after emailTaken().
 */
export async function openShop(conn: PoolConnection, o: { shopName: string; name: string; email: string; hash: string }) {
  const [used] = await conn.query<RowDataPacket[]>('SELECT 1 FROM role_assignments WHERE shop_id=? LIMIT 1', [HOST_SHOP])
  let org = 1
  let shopId = HOST_SHOP
  const names = { name: o.shopName, name_hi: o.shopName }
  if (used.length) {
    org = (await conn.query<ResultSetHeader>('INSERT INTO organizations SET ?', [{ name: o.shopName, owner_name: o.name }]))[0].insertId
    shopId = (await conn.query<ResultSetHeader>('INSERT INTO shops SET ?', [{ ...names, organization_id: org }]))[0].insertId
    await fill(conn, shopId)
  } else {
    await conn.query('UPDATE organizations SET ? WHERE id=?', [{ name: o.shopName, owner_name: o.name }, org])
    await conn.query('UPDATE shops SET ?, data_rev=data_rev+1 WHERE id=?', [names, shopId])
  }
  const [u] = await conn.query<ResultSetHeader>('INSERT INTO users (organization_id, name, email, mobile, password_hash, last_login_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP())', [org, o.name, o.email, noMobile(), o.hash])
  await conn.query(`INSERT INTO role_assignments (user_id, shop_id, role_id) SELECT ?, ?, id FROM roles WHERE code='owner' AND shop_id IS NULL`, [u.insertId, shopId])
  return { userId: u.insertId, shopId }
}
