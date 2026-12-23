'use server'

import { redirect } from 'next/navigation'
import type { RowDataPacket } from 'mysql2/promise'
import { EMAIL_WRONG, emailOf } from '@/lib/email'
import { limited } from '@/lib/server/api'
import { clientIp, createSession, destroySession, getMe } from '@/lib/server/auth'
import { saveFile } from '@/lib/server/files'
import { audit, getPool, isDbConfigured } from '@/lib/server/mysql'
import { emailTaken, openShop } from '@/lib/server/new-shop'
import { hashPassword, validatePassword, verifyPassword } from '@/lib/server/password'

export type FormState = { error?: string }

const MAX_FAILS = 5
const LOCK_MINUTES = 15
const GENERIC = 'ईमेल या पासवर्ड गलत है'

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max)

/** Makes a new, separate shop and signs its owner in. */
export async function signup(_: FormState, form: FormData): Promise<FormState> {
  if (!isDbConfigured()) return { error: 'डेटाबेस जुड़ा नहीं है' }
  const shopName = text(form.get('shop'), 150)
  const name = text(form.get('name'), 150)
  const email = emailOf(form.get('email'))
  const password = String(form.get('password') ?? '')
  if (!shopName) return { error: 'दुकान का नाम डालें' }
  if (!name) return { error: 'अपना नाम डालें' }
  if (!email) return { error: EMAIL_WRONG }
  const pwErr = validatePassword(password)
  if (pwErr) return { error: pwErr }
  if (password !== String(form.get('confirm') ?? '')) return { error: 'दोनों पासवर्ड एक जैसे नहीं हैं' }
  // Anyone may sign up, so one address (and everyone together) can only make so many shops an hour.
  const ip = await clientIp()
  if (limited(`signup:${ip}`, 10, 3600_000) || limited('signup', 100, 3600_000)) return { error: 'बहुत सारे खाते बन चुके हैं। एक घंटे बाद कोशिश करें।' }

  const hash = await hashPassword(password)
  const conn = await getPool().getConnection()
  let made: { userId: number; shopId: number }
  try {
    await conn.beginTransaction()
    if (await emailTaken(conn, email)) {
      await conn.rollback()
      return { error: 'इस ईमेल से खाता पहले से है। लॉगिन करें।' }
    }
    made = await openShop(conn, { shopName, name, email, hash })
    await audit(conn, { ...made, action: 'signup', entityType: 'user', entityId: made.userId, ip })
    await conn.commit()
  } catch (e) {
    await conn.rollback()
    console.error('[auth] signup failed', e)
    return { error: 'खाता नहीं बन पाया, फिर से कोशिश करें' }
  } finally {
    conn.release()
  }
  // The account is what matters: a photo that cannot be saved is added later from Settings.
  const photo = form.get('photo')
  if (photo instanceof File && photo.size > 0) {
    await saveFile({ id: made.userId, shopId: made.shopId, name, email, role: 'owner', roleHi: '', permissions: [] }, 'person', photo).catch((e) => console.error('[auth] photo not saved', e))
  }
  await createSession(made.userId)
  redirect('/', 'replace')
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  if (!isDbConfigured()) return { error: 'डेटाबेस जुड़ा नहीं है' }
  const typed = text(form.get('email'), 200)
  const email = emailOf(typed)
  // Accounts made before emails came in have none: they still open with their mobile number until one is added.
  const mobile = /^[+\d\s-]+$/.test(typed) ? typed.replace(/\D/g, '').slice(-10) : ''
  const password = String(form.get('password') ?? '')
  if ((!email && mobile.length !== 10) || !password) return { error: GENERIC }

  const pool = getPool()
  const ip = await clientIp()
  // One address trying many accounts is stopped even though no single account is locked.
  const [tries] = await pool.execute<RowDataPacket[]>(
    `SELECT COUNT(*) n FROM audit_logs WHERE action = 'login_failed' AND ip_address <=> ? AND created_at > UTC_TIMESTAMP() - INTERVAL ? MINUTE`,
    [ip, LOCK_MINUTES],
  )
  if (ip && Number(tries[0].n) >= 20) return { error: `बहुत बार गलत पासवर्ड। ${LOCK_MINUTES} मिनट बाद कोशिश करें।` }
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT id, password_hash, status, failed_login_count, locked_until > UTC_TIMESTAMP() AS locked,
            (SELECT MIN(shop_id) FROM role_assignments WHERE user_id = users.id) AS shop_id
       FROM users WHERE ${email ? 'email = ?' : 'email IS NULL AND mobile = ?'} AND deleted_at IS NULL LIMIT 1`,
    [email || mobile],
  )
  const u = rows[0]
  const ok = await verifyPassword(password, u?.password_hash ?? null)

  if (!u) {
    await audit(pool, { shopId: null, userId: null, action: 'login_failed', entityType: 'user', ip })
    return { error: GENERIC }
  }
  if (Number(u.locked)) return { error: `बहुत बार गलत पासवर्ड। ${LOCK_MINUTES} मिनट बाद कोशिश करें।` }
  if (!ok) {
    const fails = Number(u.failed_login_count) + 1
    if (fails >= MAX_FAILS) {
      await pool.execute(
        'UPDATE users SET failed_login_count = 0, locked_until = UTC_TIMESTAMP() + INTERVAL ? MINUTE WHERE id = ?',
        [LOCK_MINUTES, u.id],
      )
    } else {
      await pool.execute('UPDATE users SET failed_login_count = ? WHERE id = ?', [fails, u.id])
    }
    await audit(pool, { shopId: u.shop_id, userId: Number(u.id), action: 'login_failed', entityType: 'user', entityId: Number(u.id), ip })
    return { error: GENERIC }
  }
  if (u.status !== 'active') return { error: GENERIC }

  await pool.execute(
    'UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP() WHERE id = ?',
    [u.id],
  )
  await audit(pool, { shopId: u.shop_id, userId: Number(u.id), action: 'login', entityType: 'user', entityId: Number(u.id), ip })
  await createSession(Number(u.id))
  redirect('/', 'replace')
}

export async function logout() {
  const me = await getMe()
  await destroySession()
  if (me) await audit(getPool(), { shopId: me.shopId, userId: me.id, action: 'logout', entityType: 'user', entityId: me.id, ip: await clientIp() })
  redirect('/login', 'replace')
}
