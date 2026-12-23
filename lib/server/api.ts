import { getMe } from './auth'
import { AuthError, LostFileError, UserError } from './errors'
import type { Me } from '@/lib/permissions'

const HEADERS = { 'Cache-Control': 'private, no-store' }
export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: HEADERS })

const hits = new Map<string, { n: number; until: number }>()
/** Per-process limiter; enough to stop a runaway or hostile client on a single-server shop. */
export function limited(key: string, max: number, ms = 60_000) {
  const now = Date.now()
  if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k)
  const h = hits.get(key)
  if (!h || h.until < now) { hits.set(key, { n: 1, until: now + ms }); return false }
  return ++h.n > max
}

/** A browser always sends Origin on a cross-site POST, so a mismatch is another site using our cookie. */
function sameOrigin(req: Request) {
  const origin = req.headers.get('origin')
  if (!origin) return req.headers.get('sec-fetch-site') !== 'cross-site'
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  try { return new URL(origin).host === host } catch { return false }
}

export function route<A extends unknown[]>(run: (me: Me, req: Request, ...rest: A) => Promise<Response>, max = 240) {
  return async (req: Request, ...rest: A) => {
    try {
      if (req.method !== 'GET' && !sameOrigin(req)) return json({ error: 'गलत अनुरोध' }, 403)
      const me = await getMe()
      if (!me) return json({ error: 'पहले लॉगिन करें' }, 401)
      if (limited(`${me.id}:${new URL(req.url).pathname}`, max)) return json({ error: 'थोड़ा रुककर कोशिश करें' }, 429)
      return await run(me, req, ...rest)
    } catch (e) {
      if (e instanceof AuthError) return json({ error: e.message }, 403)
      if (e instanceof LostFileError) return json({ error: e.message }, 410)
      if (e instanceof UserError) return json({ error: e.message }, 400)
      console.error('[api]', new URL(req.url).pathname, e)
      return json({ error: 'सर्वर में दिक्कत आई, फिर से कोशिश करें' }, 500)
    }
  }
}
