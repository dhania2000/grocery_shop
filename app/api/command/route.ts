import { json, route } from '@/lib/server/api'
import { execute } from '@/lib/server/commands'
import type { Command } from '@/lib/server/engine'

export const POST = route(async (me, req) => {
  const text = await req.text()
  if (text.length > 6_000_000) return json({ error: 'डेटा बहुत बड़ा है' }, 413)
  let list: Command[]
  try { list = JSON.parse(text).commands } catch { return json({ error: 'गलत अनुरोध' }, 400) }
  if (!Array.isArray(list) || list.length === 0 || list.length > 50) return json({ error: 'गलत अनुरोध' }, 400)
  const results = []
  // In order: a bill may depend on the customer that was added just before it.
  for (const c of list) results.push(await execute(me, c))
  return json({ results })
})
