'use server'

import { redirect } from 'next/navigation'
import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise'
import { createHash, timingSafeEqual } from 'node:crypto'
import { limited } from '@/lib/server/api'
import { clientIp, createSession, destroySession, getMe, setupKey } from '@/lib/server/auth'
import { ORG_ID, SHOP_ID, audit, getPool, isDbConfigured } from '@/lib/server/mysql'
import { hashPassword, validatePassword, verifyPassword } from '@/lib/server/password'

export type FormState = { error?: string }

const MAX_FAILS = 5
const LOCK_MINUTES = 15
const GENERIC = 'मोबाइल नंबर या पासवर्ड गलत है'

const mobileOf = (v: FormDataEntryValue | null) => String(v ?? '').replace(/\D/g, '').slice(-10)
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max)

export async function setupOwner(_: FormState, form: FormData): Promise<FormState> {
  if (!isDbConfigured()) return { error: 'डेटाबेस जुड़ा नहीं है' }
  const name = text(form.get('name'), 150)
  const mobile = mobileOf(form.get('mobile'))
  const password = String(form.get('password') ?? '')
  if (!name) return { error: 'अपना नाम डालें' }
  if (!/^[6-9]\d{9}$/.test(mobile)) return { error: 'सही 10 अंक का मोबाइल नंबर डालें' }
  const key = setupKey()
  if (key === 'missing') return { error: 'सर्वर पर SETUP_KEY सेट नहीं है' }
  if (key === 'needed') {
    if (limited('owner-setup', 10, LOCK_MINUTES * 60_000)) return { error: `बहुत बार कोशिश हुई। ${LOCK_MINUTES} मिनट बाद करें।` }
    const h = (v: string) => createHash('sha256').update(v).digest()
    if (!timingSafeEqual(h(String(form.get('key') ?? '').trim()), h(process.env.SETUP_KEY!))) return { error: 'सेटअप कोड गलत है' }
  }
  const pwErr = validatePassword(password)
  if (pwErr) return { error: pwErr }
  if (password !== String(form.get('confirm') ?? '')) return { error: 'दोनों पासवर्ड एक जैसे नहीं हैं' }

  const hash = await hashPassword(password)
  const conn = await getPool().getConnection()
  let userId: number
  try {
    await conn.beginTransaction()
    // Row lock serialises concurrent first-run attempts so only one owner can ever be created here.
    await conn.execute('SELECT id FROM organizations WHERE id = ? FOR UPDATE', [ORG_ID])
    const [owners] = await conn.execute<RowDataPacket[]>(
      `SELECT 1 FROM role_assignments ra JOIN roles r ON r.id = ra.role_id WHERE r.code = 'owner' AND ra.shop_id = ? LIMIT 1`,
      [SHOP_ID],
    )
    if (owners.length > 0) {
      await conn.rollback()
      return { error: 'मालिक का खाता पहले से बना है। लॉगिन करें।' }
    }
    const [res] = await conn.execute<ResultSetHeader>(
      'INSERT INTO users (organization_id, name, mobile, password_hash, last_login_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())',
      [ORG_ID, name, mobile, hash],
    )
    userId = res.insertId
    await conn.execute(
      `INSERT INTO role_assignments (user_id, shop_id, role_id) SELECT ?, ?, id FROM roles WHERE code = 'owner' AND shop_id IS NULL`,
      [userId, SHOP_ID],
    )
    await conn.execute('UPDATE organizations SET owner_name = ?, mobile = ? WHERE id = ?', [name, mobile, ORG_ID])
    await audit(conn, { userId, action: 'owner_setup', entityType: 'user', entityId: userId, ip: await clientIp() })
    await conn.commit()
  } catch (e) {
    await conn.rollback()
    console.error('[auth] owner setup failed', e)
    return { error: 'खाता नहीं बन पाया, फिर से कोशिश करें' }
  } finally {
    conn.release()
  }
  await createSession(userId)
  redirect('/')
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  if (!isDbConfigured()) return { error: 'डेटाबेस जुड़ा नहीं है' }
  const mobile = mobileOf(form.get('mobile'))
  const password = String(form.get('password') ?? '')
  if (mobile.length !== 10 || !password) return { error: GENERIC }

  const pool = getPool()
  const ip = await clientIp()
  // One address trying many accounts is stopped even though no single account is locked.
  const [tries] = await pool.execute<RowDataPacket[]>(
    `SELECT COUNT(*) n FROM audit_logs WHERE action = 'login_failed' AND ip_address <=> ? AND created_at > UTC_TIMESTAMP() - INTERVAL ? MINUTE`,
    [ip, LOCK_MINUTES],
  )
  if (ip && Number(tries[0].n) >= 20) return { error: `बहुत बार गलत पासवर्ड। ${LOCK_MINUTES} मिनट बाद कोशिश करें।` }
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT id, password_hash, status, failed_login_count, locked_until > UTC_TIMESTAMP() AS locked
       FROM users WHERE organization_id = ? AND mobile = ? AND deleted_at IS NULL LIMIT 1`,
    [ORG_ID, mobile],
  )
  const u = rows[0]
  const ok = await verifyPassword(password, u?.password_hash ?? null)

  if (!u) {
    await audit(pool, { userId: null, action: 'login_failed', entityType: 'user', ip })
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
    await audit(pool, { userId: Number(u.id), action: 'login_failed', entityType: 'user', entityId: Number(u.id), ip })
    return { error: GENERIC }
  }
  if (u.status !== 'active') return { error: GENERIC }

  await pool.execute(
    'UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP() WHERE id = ?',
    [u.id],
  )
  await audit(pool, { userId: Number(u.id), action: 'login', entityType: 'user', entityId: Number(u.id), ip })
  await createSession(Number(u.id))
  redirect('/')
}

export async function logout() {
  const me = await getMe()
  await destroySession()
  if (me) await audit(getPool(), { userId: me.id, action: 'logout', entityType: 'user', entityId: me.id, ip: await clientIp() })
  redirect('/login')
}
