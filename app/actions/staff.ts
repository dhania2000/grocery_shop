'use server'

import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { EMAIL_WRONG, emailOf } from '@/lib/email'
import type { Me } from '@/lib/permissions'
import { AuthError, clientIp, requirePermission } from '@/lib/server/auth'
import { audit, getPool } from '@/lib/server/mysql'
import { emailTaken, noMobile } from '@/lib/server/new-shop'
import { hashPassword, validatePassword } from '@/lib/server/password'

export type StaffRow = {
  id: number
  name: string
  /** Email, or the mobile number of an older account that has no email yet. */
  login: string
  status: 'active' | 'inactive' | 'locked'
  role: string
  roleHi: string
  lastLoginAt: string | null
  isSelf: boolean
}
export type RoleOption = { code: string; nameHi: string; permissionsHi: string[] }
export type ActionResult = { ok: true } | { ok: false; error: string }

const fail = (e: unknown): ActionResult => {
  if (e instanceof AuthError) return { ok: false, error: e.message }
  console.error('[staff] action failed', e)
  return { ok: false, error: 'सेव नहीं हुआ, फिर से कोशिश करें' }
}

export async function listStaff(): Promise<StaffRow[]> {
  const me = await requirePermission('user.manage')
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT u.id, u.name, COALESCE(u.email, u.mobile) login, u.status, u.last_login_at, r.code, r.name_hi
       FROM users u
       JOIN role_assignments ra ON ra.user_id = u.id AND ra.shop_id = ?
       JOIN roles r ON r.id = ra.role_id
      WHERE u.deleted_at IS NULL
      ORDER BY r.id, u.name`,
    [me.shopId],
  )
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    login: String(r.login),
    status: r.status,
    role: String(r.code),
    roleHi: String(r.name_hi),
    lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
    isSelf: Number(r.id) === me.id,
  }))
}

export async function listStaffRoles(): Promise<RoleOption[]> {
  const me = await requirePermission('user.manage')
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT r.code, r.name_hi, p.name_hi AS perm
       FROM roles r
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
      WHERE r.code <> 'owner' AND (r.shop_id = ? OR (r.shop_id IS NULL AND r.code NOT IN (SELECT code FROM roles WHERE shop_id = ?)))
      ORDER BY r.id, p.id`,
    [me.shopId, me.shopId],
  )
  const map = new Map<string, RoleOption>()
  for (const r of rows) {
    const opt = map.get(r.code) ?? { code: String(r.code), nameHi: String(r.name_hi), permissionsHi: [] }
    if (r.perm) opt.permissionsHi.push(String(r.perm))
    map.set(r.code, opt)
  }
  return [...map.values()]
}

export async function createStaff(input: { name: string; email: string; password: string; role: string }): Promise<ActionResult> {
  try {
    const me = await requirePermission('user.manage')
    const name = String(input.name ?? '').trim().slice(0, 150)
    const email = emailOf(input.email)
    const role = String(input.role ?? '')
    if (!name) return { ok: false, error: 'कर्मचारी का नाम डालें' }
    if (!email) return { ok: false, error: EMAIL_WRONG }
    const pwErr = validatePassword(String(input.password ?? ''))
    if (pwErr) return { ok: false, error: pwErr }
    if (role === 'owner') return { ok: false, error: 'दूसरा मालिक नहीं बनाया जा सकता' }

    const pool = getPool()
    const [roleRows] = await pool.execute<RowDataPacket[]>(
      `SELECT id FROM roles WHERE code = ? AND code <> 'owner' AND (shop_id IS NULL OR shop_id = ?) ORDER BY shop_id DESC LIMIT 1`,
      [role, me.shopId],
    )
    if (!roleRows[0]) return { ok: false, error: 'काम (रोल) चुनें' }

    const hash = await hashPassword(input.password)
    const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
      if (await emailTaken(conn, email)) {
        await conn.rollback()
        return { ok: false, error: 'इस ईमेल से पहले ही खाता है' }
      }
      const [res] = await conn.execute<ResultSetHeader>(
        'INSERT INTO users (organization_id, name, email, mobile, password_hash) SELECT organization_id, ?, ?, ?, ? FROM shops WHERE id = ?',
        [name, email, noMobile(), hash, me.shopId],
      )
      await conn.execute('INSERT INTO role_assignments (user_id, shop_id, role_id, assigned_by) VALUES (?, ?, ?, ?)', [
        res.insertId,
        me.shopId,
        roleRows[0].id,
        me.id,
      ])
      await audit(conn, { shopId: me.shopId, userId: me.id, action: 'staff_create', entityType: 'user', entityId: res.insertId, reason: role, ip: await clientIp() })
      await conn.commit()
    } catch (e) {
      await conn.rollback()
      throw e
    } finally {
      conn.release()
    }
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

async function loadManagedStaff(id: number, me: Me) {
  if (!Number.isInteger(id) || id <= 0) throw new AuthError('कर्मचारी नहीं मिला')
  if (id === me.id) throw new AuthError('अपना खाता यहाँ से नहीं बदल सकते')
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT u.id, r.code FROM users u
       JOIN role_assignments ra ON ra.user_id = u.id AND ra.shop_id = ?
       JOIN roles r ON r.id = ra.role_id
      WHERE u.id = ? AND u.deleted_at IS NULL LIMIT 1`,
    [me.shopId, id],
  )
  if (!rows[0]) throw new AuthError('कर्मचारी नहीं मिला')
  if (rows[0].code === 'owner') throw new AuthError('मालिक का खाता नहीं बदला जा सकता')
}

export async function setStaffActive(id: number, active: boolean): Promise<ActionResult> {
  try {
    const me = await requirePermission('user.manage')
    await loadManagedStaff(id, me)
    const pool = getPool()
    await pool.execute(
      `UPDATE users SET status = ?, failed_login_count = 0, locked_until = NULL WHERE id = ?`,
      [active ? 'active' : 'inactive', id],
    )
    if (!active) {
      await pool.execute('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [id])
    }
    await audit(pool, { shopId: me.shopId, userId: me.id, action: active ? 'staff_activate' : 'staff_deactivate', entityType: 'user', entityId: id, ip: await clientIp() })
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

/** The person leaves the shop: signed out everywhere, off the list, and the email is free again. Bills they made keep their name. */
export async function deleteStaff(id: number): Promise<ActionResult> {
  try {
    const me = await requirePermission('user.manage')
    await loadManagedStaff(id, me)
    const pool = getPool()
    await pool.execute(`UPDATE users SET status = 'inactive', email = NULL, deleted_at = UTC_TIMESTAMP() WHERE id = ?`, [id])
    await pool.execute('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [id])
    await audit(pool, { shopId: me.shopId, userId: me.id, action: 'staff_delete', entityType: 'user', entityId: id, ip: await clientIp() })
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function resetStaffPassword(id: number, password: string): Promise<ActionResult> {
  try {
    const me = await requirePermission('user.manage')
    await loadManagedStaff(id, me)
    const pwErr = validatePassword(String(password ?? ''))
    if (pwErr) return { ok: false, error: pwErr }
    const pool = getPool()
    await pool.execute('UPDATE users SET password_hash = ?, failed_login_count = 0, locked_until = NULL WHERE id = ?', [
      await hashPassword(password),
      id,
    ])
    await pool.execute('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [id])
    await audit(pool, { shopId: me.shopId, userId: me.id, action: 'staff_password_reset', entityType: 'user', entityId: id, ip: await clientIp() })
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}
