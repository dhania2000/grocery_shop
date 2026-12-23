import mysql from 'mysql2/promise'
import { dbUrl } from '@/scripts/db-url.mjs'

/**
 * Connection to the owner's self-hosted MySQL 8 / MariaDB 10.6+ database
 * (schema: database/apni_dukaan.sql). Configure with:
 *   DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME   (or one DATABASE_URL)
 */
export const SHOP_ID = 1
export const ORG_ID = 1

const globalForPool = globalThis as unknown as { adPool?: mysql.Pool }

export function isDbConfigured() {
  return Boolean(dbUrl())
}

export function getPool() {
  const uri = dbUrl()
  if (!uri) throw new Error('DB_HOST, DB_USER and DB_NAME are not set')
  if (!globalForPool.adPool) {
    globalForPool.adPool = mysql.createPool({
      uri,
      connectionLimit: Number(process.env.DATABASE_POOL ?? 8),
      timezone: 'Z',
      charset: 'utf8mb4',
      decimalNumbers: true,
      dateStrings: ['DATE'],
      ...(process.env.DATABASE_SSL === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
    })
    // CURRENT_TIMESTAMP defaults must be UTC whatever the server's own zone is.
    globalForPool.adPool.pool.on('connection', (c: { query: (sql: string) => void }) => c.query("SET time_zone = '+00:00'"))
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
