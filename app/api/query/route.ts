import { json, route } from '@/lib/server/api'
import { AuthError, UserError } from '@/lib/server/errors'
import { checkIntegrity } from '@/lib/server/integrity'
import { masterLibrary, reviews } from '@/lib/server/library'
import { getPool } from '@/lib/server/mysql'
import type { Me, Permission } from '@/lib/permissions'

type Q = { perm?: Permission; run: (me: Me, q: URLSearchParams) => Promise<unknown> }
const all = async (sql: string, args: unknown[] = []) => (await getPool().query(sql, args))[0] as Record<string, any>[]

const QUERIES: Record<string, Q> = {
  integrity: { perm: 'accounting.manage', run: (me) => checkIntegrity(getPool(), me.shopId) },
  accounts: { perm: 'accounting.manage', run: (me) => all('SELECT id, code, name_hi name, account_type type FROM financial_accounts WHERE shop_id=? ORDER BY code', [me.shopId]) },
  periods: { perm: 'accounting.manage', run: (me) => all('SELECT period_start start, status FROM accounting_periods WHERE shop_id=? ORDER BY period_start DESC LIMIT 24', [me.shopId]) },
  roles: {
    perm: 'user.manage',
    run: async (me) => ({
      // A built-in role that this shop has changed is replaced by its own copy.
      roles: await all(`SELECT r.code, r.name_hi name, r.is_system fixed, GROUP_CONCAT(p.code) permissions FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id LEFT JOIN permissions p ON p.id=rp.permission_id WHERE r.shop_id=? OR (r.shop_id IS NULL AND r.code NOT IN (SELECT code FROM roles WHERE shop_id=?)) GROUP BY r.id ORDER BY r.is_system DESC, r.id`, [me.shopId, me.shopId]),
      permissions: await all('SELECT code, name_hi name, module, is_sensitive AS "sensitive" FROM permissions ORDER BY id'),
    }),
  },
  job: {
    perm: 'service.manage',
    run: async (me, q) => {
      const [j] = await all('SELECT id, created_by, assigned_to FROM service_requests WHERE uuid=? AND shop_id=?', [q.get('uuid'), me.shopId])
      if (!j) throw new UserError('काम नहीं मिला')
      if (!me.permissions.includes('service.view_all') && j.created_by !== me.id && j.assigned_to !== me.id) throw new AuthError('यह काम आपका नहीं है')
      return all('SELECT h.to_status status, h.note, h.changed_at at, u.name who FROM service_status_history h LEFT JOIN users u ON u.id=h.changed_by WHERE h.service_request_id=? ORDER BY h.id', [j.id])
    },
  },
  /** The shared master library: names, types and sizes only. No shop's prices or stock are in it. */
  library: { run: () => masterLibrary() },
  'library-reviews': { perm: 'product.manage', run: (me) => reviews(me) },
  backups: { perm: 'backup.manage', run: () => all('SELECT id, backup_type type, size_bytes size, is_encrypted encrypted, status, started_at at FROM backup_metadata ORDER BY id DESC LIMIT 20') },
  devices: { run: (me) => all(`SELECT id, user_agent agent, ip_address ip, created_at at FROM user_sessions WHERE user_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() ORDER BY id DESC LIMIT 20`, [me.id]) },
}

export const GET = route(async (me, req) => {
  const q = new URL(req.url).searchParams
  const kind = q.get('kind') ?? ''
  const d = Object.hasOwn(QUERIES, kind) ? QUERIES[kind] : undefined
  if (!d) throw new UserError('गलत अनुरोध')
  if (d.perm && !me.permissions.includes(d.perm)) throw new AuthError('यह देखने की अनुमति नहीं है')
  return json(await d.run(me, q))
})
