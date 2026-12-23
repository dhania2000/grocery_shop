import { after } from 'next/server'
import { json, route } from '@/lib/server/api'
import { stayIn } from '@/lib/server/auth'
import { runDaily } from '@/lib/server/daily'
import { pull } from '@/lib/server/pull'

export const GET = route(async (me, req) => {
  const rev = new URL(req.url).searchParams.get('rev') ?? undefined
  // Reminders and backup still happen on hosting without a scheduler: the first phone of the day starts them.
  after(() => runDaily().catch((e) => console.error('[daily]', e)))
  await stayIn()
  return json({ ...(await pull(me, rev)), me })
})
