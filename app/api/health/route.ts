import { getPool, isDbConfigured } from '@/lib/server/mysql'

export const dynamic = 'force-dynamic'
export async function GET() {
  try {
    if (!isDbConfigured()) throw new Error('no database')
    await getPool().query('SELECT 1 FROM shops LIMIT 1')
    return Response.json({ ok: true, build: process.env.NEXT_PUBLIC_BUILD }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json({ ok: false }, { status: 503 })
  }
}
