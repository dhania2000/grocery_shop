import mysql from 'mysql2/promise'

/**
 * Connection to the owner's self-hosted MySQL 8 / MariaDB 10.6+ database
 * (schema: database/apni_dukaan.sql). Configure with:
 *   DATABASE_URL=mysql://USER:PASSWORD@HOST:3306/DATABASE
 */
export const SHOP_ID = 1
export const ORG_ID = 1

const globalForPool = globalThis as unknown as { adPool?: mysql.Pool }

export function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL)
}

export function getPool() {
  const uri = process.env.DATABASE_URL
  if (!uri) throw new Error('DATABASE_URL is not set')
  if (!globalForPool.adPool) {
    globalForPool.adPool = mysql.createPool({
      uri,
      connectionLimit: 5,
      timezone: 'Z',
      charset: 'utf8mb4',
      ...(process.env.DATABASE_SSL === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
    })
  }
  return globalForPool.adPool
}

export async function audit(
  conn: mysql.Pool | mysql.PoolConnection,
  e: { userId: number | null; action: string; entityType: string; entityId?: number | null; reason?: string; ip?: string | null },
) {
  await conn.execute(
    'INSERT INTO audit_logs (shop_id, user_id, action, entity_type, entity_id, reason, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [SHOP_ID, e.userId, e.action, e.entityType, e.entityId ?? null, e.reason?.slice(0, 255) ?? null, e.ip?.slice(0, 45) ?? null],
  )
}
