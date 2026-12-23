'use server'

import type { RowDataPacket } from 'mysql2/promise'
import { cookies } from 'next/headers'
import { EMAIL_WRONG, emailOf } from '@/lib/email'
import { AuthError, SESSION_COOKIE, clientIp, destroySession, getMe } from '@/lib/server/auth'
import { sha256 } from '@/lib/server/hash'
import { audit, getPool } from '@/lib/server/mysql'
import { emailTaken } from '@/lib/server/new-shop'
import { hashPassword, validatePassword, verifyPassword } from '@/lib/server/password'
import type { ActionResult } from './staff'

async function guarded(run: (me: NonNullable<Awaited<ReturnType<typeof getMe>>>) => Promise<ActionResult>): Promise<ActionResult> {
  try {
    const me = await getMe()
    if (!me) throw new AuthError('पहले लॉगिन करें')
    return await run(me)
  } catch (e) {
    if (e instanceof AuthError) return { ok: false, error: e.message }
    console.error('[account]', e)
    return { ok: false, error: 'सेव नहीं हुआ, फिर से कोशिश करें' }
  }
}
const thisSession = async () => sha256((await cookies()).get(SESSION_COOKIE)?.value ?? '')

export async function changePassword(current: string, next: string) {
  return guarded(async (me) => {
    const pool = getPool()
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT password_hash FROM users WHERE id=?', [me.id])
    if (!(await verifyPassword(String(current ?? ''), rows[0]?.password_hash ?? null))) return { ok: false, error: 'अभी का पासवर्ड गलत है' }
    const bad = validatePassword(String(next ?? ''))
    if (bad) return { ok: false, error: bad }
    await pool.execute('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?', [await hashPassword(next), me.id])
    await pool.execute('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL AND token_hash<>?', [me.id, await thisSession()])
    await audit(pool, { shopId: me.shopId, userId: me.id, action: 'password_change', entityType: 'user', entityId: me.id, ip: await clientIp() })
    return { ok: true }
  })
}

/** For an account from the days of mobile-number login: from now on it opens with this email. */
export async function addEmail(value: string, password: string) {
  return guarded(async (me) => {
    const email = emailOf(value)
    if (!email) return { ok: false, error: EMAIL_WRONG }
    const conn = await getPool().getConnection()
    try {
      await conn.beginTransaction()
      const taken = await emailTaken(conn, email)
      const [[u]] = await conn.execute<RowDataPacket[]>('SELECT email, password_hash FROM users WHERE id=?', [me.id])
      const bad = u.email ? 'ईमेल पहले से जुड़ा है' : !(await verifyPassword(String(password ?? ''), u.password_hash)) ? 'पासवर्ड गलत है' : taken ? 'इस ईमेल से पहले ही खाता है' : ''
      if (bad) {
        await conn.rollback()
        return { ok: false, error: bad }
      }
      await conn.execute('UPDATE users SET email=? WHERE id=?', [email, me.id])
      await audit(conn, { shopId: me.shopId, userId: me.id, action: 'email_add', entityType: 'user', entityId: me.id, ip: await clientIp() })
      await conn.commit()
      return { ok: true }
    } catch (e) {
      await conn.rollback()
      throw e
    } finally {
      conn.release()
    }
  })
}

/** Signs out every other phone and computer of this user. */
export async function logoutOthers() {
  return guarded(async (me) => {
    await getPool().execute('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL AND token_hash<>?', [me.id, await thisSession()])
    await audit(getPool(), { shopId: me.shopId, userId: me.id, action: 'logout_others', entityType: 'user', entityId: me.id, ip: await clientIp() })
    return { ok: true }
  })
}

/** Ends this phone's login without leaving the page, so the phone can clean up first. */
export async function endSession() {
  return guarded(async (me) => {
    await destroySession()
    await audit(getPool(), { shopId: me.shopId, userId: me.id, action: 'logout', entityType: 'user', entityId: me.id, ip: await clientIp() })
    return { ok: true }
  }).then((r) => (r.ok || r.error === 'पहले लॉगिन करें' ? { ok: true as const } : r))
}
