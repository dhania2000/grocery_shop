import mysql from 'mysql2/promise'
import { dbUrl } from '@/scripts/db-url.mjs'

/**
 * Connection to the owner's self-hosted MySQL 8 / MariaDB 10.6+ database
 * (schema: database/apni_dukaan.sql). Configure with:
 *   DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, DB_NAME
 */
/** The first shop belongs to whoever runs the server. A backup holds every shop, so only that shop may make or take one. */
export const HOST_SHOP = 1

const globalForPool = globalThis as unknown as { adPool?: mysql.Pool }

export function isDbConfigured() {
  return Boolean(dbUrl())
}

/** Why the database could not be used, in words the owner can act on. Never contains a value from the settings. */
export function dbProblem(e: unknown) {
  const code = String((e as { code?: string } | null)?.code ?? '')
  if (code === 'ER_ACCESS_DENIED_ERROR') return 'DB_USERNAME या DB_PASSWORD गलत है। सही हों तो DB_HOST में 127.0.0.1 की जगह localhost डालकर देखें।'
  if (code === 'ER_DBACCESS_DENIED_ERROR') return 'DB_NAME गलत है, या इस user को यह डेटाबेस खोलने की अनुमति नहीं है।'
  if (code === 'ER_BAD_DB_ERROR') return 'DB_NAME गलत है। इस नाम का डेटाबेस नहीं मिला।'
  if (code === 'ER_NO_SUCH_TABLE') return 'डेटाबेस जुड़ गया, पर टेबल नहीं बनी हैं। phpMyAdmin में दोनों SQL फ़ाइलें चढ़ाएँ।'
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return 'DB_HOST गलत है। इस नाम का सर्वर नहीं मिला।'
  if (['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ECONNRESET'].includes(code)) return 'DB_HOST या DB_PORT पर डेटाबेस जवाब नहीं दे रहा।'
  return `डेटाबेस नहीं खुला${code ? ` (${code})` : ''}। सर्वर का Runtime log देखें।`
}

export function getPool() {
  const uri = dbUrl()
  if (!uri) throw new Error('DB_HOST, DB_USERNAME and DB_NAME are not set')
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
  e: { shopId: number | null; userId: number | null; action: string; entityType: string; entityId?: number | null; reason?: string; ip?: string | null },
) {
  await conn.execute(
    'INSERT INTO audit_logs (shop_id, user_id, action, entity_type, entity_id, reason, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [e.shopId, e.userId, e.action, e.entityType, e.entityId ?? null, e.reason?.slice(0, 255) ?? null, e.ip?.slice(0, 45) ?? null],
  )
}
