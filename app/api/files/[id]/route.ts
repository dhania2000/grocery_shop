import { route } from '@/lib/server/api'
import { openFile } from '@/lib/server/files'

export const GET = route(async (me, _req, ctx: { params: Promise<{ id: string }> }) => {
  const f = await openFile(me, Number((await ctx.params).id) || 0)
  return new Response(new Uint8Array(f.data), {
    headers: { 'Content-Type': f.type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': f.private ? 'private, no-store' : 'private, max-age=604800' },
  })
}, 600)
