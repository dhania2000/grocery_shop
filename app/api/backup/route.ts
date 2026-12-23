import { json, route } from '@/lib/server/api'
import { makeBackup, readBackup } from '@/lib/server/daily'
import { AuthError } from '@/lib/server/errors'
import { getPool } from '@/lib/server/mysql'
import type { Me } from '@/lib/permissions'

const allow = async (me: Me, action: string) => {
  if (!me.permissions.includes('backup.manage')) throw new AuthError('बैकअप की अनुमति नहीं है')
  await getPool().query('INSERT INTO audit_logs SET ?', [{ shop_id: me.shopId, user_id: me.id, action, entity_type: 'backup' }])
}
export const POST = route(async (me) => { await allow(me, 'backup_create'); return json(await makeBackup()) }, 5)
export const GET = route(async (me, req) => {
  await allow(me, 'backup_download')
  const b = await readBackup(Number(new URL(req.url).searchParams.get('id')))
  return new Response(new Uint8Array(b.data), { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${b.name}"`, 'Cache-Control': 'private, no-store' } })
}, 10)
