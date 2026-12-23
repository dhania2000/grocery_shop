'use client'

import { db } from './db'
import { soundKey } from './search'
import type { Learned } from './voice-ask'

/** Names this phone was told the right person or item for. Kept on the phone only, and gone after logging out. */
export const getLearned = async () => ((await db.meta.get('voice'))?.value as Learned | undefined) ?? {}
export async function learn(what: 'p' | 'c', spoken: string | undefined, uuid: string) {
  const sound = soundKey(spoken ?? '')
  if (sound.length < 2) return
  const all = Object.entries(await getLearned()).filter(([k]) => k !== `${what}:${sound}`)
  await db.meta.put({ key: 'voice', value: Object.fromEntries([...all.slice(-300), [`${what}:${sound}`, uuid]]) })
}
