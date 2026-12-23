import { randomBytes } from 'node:crypto'
import { cache } from 'react'
import { cookies, headers } from 'next/headers'
import type { RowDataPacket } from 'mysql2/promise'
import type { Me, Permission } from '@/lib/permissions'
import { AuthError } from './errors'
import { sha256 } from './hash'
import { SHOP_ID, getPool, isDbConfigured } from './mysql'

export const SESSION_COOKIE = 'ad_session'
const SESSION_DAYS = 30

/**
 * Whoever makes the owner account owns the shop, so on a live server that needs the key from the server's own settings.
 * 'missing' = a live server without a key: nobody can become the owner until it is set.
 */
export function setupKey(): 'none' | 'missing' | 'needed' {
  if ((process.env.SETUP_KEY?.length ?? 0) >= 8) return 'needed'
  return process.env.NODE_ENV === 'production' ? 'missing' : 'none'
}

function cookieOptions(expires: Date) {
  return {
    httpOnly: true,
    path: '/',
    expires,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
  }
}

export async function clientIp() {
  const h = await headers()
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || null
}

export async function createSession(userId: number) {
  const token = randomBytes(32).toString('base64url')
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)
  const h = await headers()
  await getPool().execute(
    'INSERT INTO user_sessions (user_id, shop_id, token_hash, ip_address, user_agent, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, SHOP_ID, sha256(token), await clientIp(), h.get('user-agent')?.slice(0, 300) ?? null, expires],
  )
  ;(await cookies()).set(SESSION_COOKIE, token, cookieOptions(expires))
}

export async function destroySession() {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (token && isDbConfigured()) {
    await getPool().execute('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE token_hash = ? AND revoked_at IS NULL', [
      sha256(token),
    ])
  }
  jar.delete(SESSION_COOKIE)
}

/** Verified identity for this request, read fresh from MySQL. Null = not signed in. */
export const getMe = cache(async (): Promise<Me | null> => {
  if (!isDbConfigured()) return null
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null

  const pool = getPool()
  const [users] = await pool.execute<RowDataPacket[]>(
    `SELECT u.id, u.name, u.mobile
       FROM user_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP()
        AND u.status = 'active' AND u.deleted_at IS NULL
      LIMIT 1`,
    [sha256(token)],
  )
  const u = users[0]
  if (!u) return null

  const [roles] = await pool.execute<RowDataPacket[]>(
    `SELECT r.code, r.name_hi FROM role_assignments ra JOIN roles r ON r.id = ra.role_id
      WHERE ra.user_id = ? AND ra.shop_id = ? ORDER BY r.id LIMIT 1`,
    [u.id, SHOP_ID],
  )
  if (!roles[0]) return null

  const [perms] = await pool.execute<RowDataPacket[]>(
    `SELECT p.code FROM role_assignments ra
       JOIN role_permissions rp ON rp.role_id = ra.role_id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE ra.user_id = ? AND ra.shop_id = ?
        AND p.id NOT IN (SELECT permission_id FROM user_permission_overrides WHERE user_id = ? AND shop_id = ? AND effect = 'deny')
     UNION
     SELECT p.code FROM user_permission_overrides o JOIN permissions p ON p.id = o.permission_id
      WHERE o.user_id = ? AND o.shop_id = ? AND o.effect = 'allow'`,
    [u.id, SHOP_ID, u.id, SHOP_ID, u.id, SHOP_ID],
  )

  return {
    id: Number(u.id),
    name: String(u.name),
    mobile: String(u.mobile),
    role: String(roles[0].code),
    roleHi: String(roles[0].name_hi ?? roles[0].code),
    permissions: perms.map((p) => String(p.code) as Permission),
  }
})

export { AuthError }

export async function requirePermission(permission: Permission) {
  const me = await getMe()
  if (!me) throw new AuthError('पहले लॉगिन करें')
  if (!me.permissions.includes(permission)) throw new AuthError('आपको यह काम करने की अनुमति नहीं है')
  return me
}

export async function ownerExists() {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT 1 FROM role_assignments ra JOIN roles r ON r.id = ra.role_id JOIN users u ON u.id = ra.user_id
      WHERE r.code = 'owner' AND ra.shop_id = ? AND u.deleted_at IS NULL LIMIT 1`,
    [SHOP_ID],
  )
  return rows.length > 0
}
