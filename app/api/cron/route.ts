import { timingSafeEqual } from 'node:crypto'
import { sha256 } from '@/lib/server/hash'
import { runDaily } from '@/lib/server/daily'

/** Called by the server's scheduler: curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://…/api/cron */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET
  const given = req.headers.get('authorization') ?? ''
  if (!secret || secret.length < 16 || !timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(`Bearer ${secret}`)))) return Response.json({ ok: false }, { status: 401 })
  return Response.json({ ok: true, ...(await runDaily()) })
}
