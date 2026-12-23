'use client'

import { useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { db, MIRROR, type Ref } from './db'
import type { Library } from './library'
import type { Commands } from './server/commands'

type Status = { state: 'idle' | 'busy' | 'offline' | 'login' | 'error'; last: number | null }
let status: Status = { state: 'idle', last: null }
const listeners = new Set<() => void>()
const set = (s: Partial<Status>) => { status = { ...status, ...s }; listeners.forEach((l) => l()) }
let user = 0

export class Offline extends Error {}

async function call(url: string, init?: RequestInit) {
  let res: Response
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) }) } catch { set({ state: 'offline' }); throw new Offline('इंटरनेट नहीं है') }
  if (res.status === 401) { set({ state: 'login' }); throw new Error('दोबारा लॉगिन करें') }
  const body = await res.json().catch(() => null)
  if (!res.ok || !body) { set({ state: 'error' }); throw new Error(body?.error ?? 'सर्वर से जवाब नहीं मिला') }
  return body
}
export const getJson = (url: string) => call(url)

async function device() {
  const d = await db.meta.get('device')
  if (d) return d.value as string
  const value = crypto.randomUUID()
  await db.meta.put({ key: 'device', value })
  return value
}

const pendingMine = () => db.outbox.where('state').equals('pending').filter((o) => o.user === user)

async function pullNow() {
  const rev = (await db.meta.get('rev'))?.value as string | undefined
  const p = await call(`/api/pull${rev ? `?rev=${rev}` : ''}`)
  if (p.me.id !== user) return
  if (!p.unchanged) {
    await db.transaction('rw', db.tables, async () => {
      // Work written while the answer was on its way must not vanish from the screen; the next round brings both.
      if (await pendingMine().count()) return
      for (const t of MIRROR) { await db.table(t).clear(); await db.table(t).bulkPut(p[t] ?? []) }
      await db.meta.bulkPut([{ key: 'ref', value: p.ref }, { key: 'rev', value: p.rev }, { key: 'me', value: p.me }])
    })
  }
  await pullLibrary().catch(() => {})
  set({ state: 'idle', last: Date.now() })
}
/** The shared library is big and rarely changes, so it is fetched only when it did. */
async function pullLibrary() {
  const want = (await getRef())?.library
  if (!want || (await db.meta.get('library'))?.value && ((await db.meta.get('library'))!.value as Library).rev === want) return
  await db.meta.put({ key: 'library', value: await call('/api/query?kind=library') })
}

const locked = <T,>(run: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request('ad-sync', run) as Promise<T> : run())

/** Sends waiting work in order, then fetches the shop's current state. */
export async function sync() {
  if (!user) return
  try {
    await locked(async () => {
      for (;;) {
        const batch = await pendingMine().sortBy('seq').then((l) => l.slice(0, 20))
        if (!batch.length) break
        set({ state: 'busy' })
        const dev = await device()
        const { results } = await call('/api/command', { method: 'POST', body: JSON.stringify({ commands: batch.map(({ id, type, payload, at }) => ({ id, type, payload, at, device: dev })) }) })
        let retry = false
        for (const r of results) {
          const row = batch.find((b) => b.id === r.id)
          if (!row) continue
          if (r.ok) {
            await db.outbox.delete(row.seq!)
            if (r.data?.conflicts?.length) toast.warning(r.data.conflicts.join('; '), { duration: 10000 })
          } else if (r.retry) retry = true
          else {
            await db.outbox.update(row.seq!, { state: 'failed', error: r.error })
            await db.meta.delete('rev')
            toast.error(`सेव नहीं हुआ: ${r.error}`, { duration: 10000 })
          }
        }
        if (retry) throw new Error('retry')
      }
      await pullNow()
    })
  } catch (e) {
    if (!(e instanceof Offline) && status.state !== 'login') set({ state: 'error' })
  }
}

/** Saves on this phone at once and sends when it can. Works without internet. */
export async function send<K extends keyof Commands>(type: K, payload: Commands[K], o: { cash?: number; apply?: (id: string, at: number) => Promise<unknown> } = {}) {
  const id = crypto.randomUUID()
  const at = Date.now()
  await db.transaction('rw', db.tables, async () => {
    await o.apply?.(id, at)
    await db.outbox.add({ id, user, type, payload: JSON.parse(JSON.stringify(payload)), at, cash: o.cash ?? 0, state: 'pending' })
  })
  void sync()
  return id
}

/** For work that must be checked by the server first (returns, settings, settlement…). Needs internet. */
export async function post<K extends keyof Commands>(type: K, payload: Commands[K], id: string = crypto.randomUUID()): Promise<Record<string, any>> {
  if (await pendingMine().count()) await sync()
  if (await pendingMine().count()) throw new Error('पहले का काम भेजना बाकी है, इंटरनेट देखें')
  const { results } = await call('/api/command', { method: 'POST', body: JSON.stringify({ commands: [{ id, type, payload, at: Date.now(), device: await device() }] }) })
  if (!results[0].ok) throw new Error(results[0].error)
  await locked(pullNow).catch(() => {})
  return results[0].data
}

/** An entry written a moment ago has a number of this phone's own until it is synced. Gives the number the server knows it by. */
export async function serverUuid(table: 'ledger' | 'supplierLedger', e: { uuid: string; amountPaise: number; createdAt: number; customerUuid?: string; supplierUuid?: string; txnType?: string; kind?: string }) {
  await sync()
  const list = (await db[table].toArray()) as (typeof e)[]
  if (list.some((x) => x.uuid === e.uuid)) return e.uuid
  const same = list.filter((x) => x.customerUuid === e.customerUuid && x.supplierUuid === e.supplierUuid && x.txnType === e.txnType && x.kind === e.kind && x.amountPaise === e.amountPaise && Math.abs(x.createdAt - e.createdAt) < 1500)
  if (same.length !== 1) throw new Error('सूची अभी बदली है। एंट्री फिर से चुनें')
  return same[0].uuid
}

export async function upload(kind: string, file: Blob, extra: { job?: string; name?: string } = {}) {
  const f = new FormData()
  f.set('kind', kind)
  f.set('file', file, file instanceof File ? file.name : 'photo.jpg')
  if (extra.job) f.set('job', extra.job)
  if (extra.name) f.set('name', extra.name)
  return (await call('/api/upload', { method: 'POST', body: f })) as { id: number; url: string }
}

/** Starts background sync for the signed-in user. Another user's copy is wiped first; their unsent work is kept. */
export function startSync(id: number) {
  user = id
  void (async () => {
    if ((await db.meta.get('user'))?.value !== id) {
      await db.transaction('rw', db.tables, async () => {
        for (const t of MIRROR) await db.table(t).clear()
        await db.carts.clear()
        await db.meta.bulkDelete(['ref', 'rev', 'me', 'pin'])
        await db.meta.put({ key: 'user', value: id })
      })
    }
    await sync()
  })()
  const wake = () => { if (document.visibilityState === 'visible') void sync() }
  const timer = setInterval(wake, 30000)
  window.addEventListener('online', wake)
  document.addEventListener('visibilitychange', wake)
  return () => { clearInterval(timer); window.removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake) }
}

/** Clears the shop's data from this phone. Refuses while something is still unsent. */
export async function forgetDevice() {
  await sync()
  if (await db.outbox.count()) throw new Error('कुछ काम अभी भेजा नहीं गया। इंटरनेट चालू करके "भेजना बाकी" देखें।')
  user = 0
  await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear() })
  if ('caches' in window) await caches.delete('ad-page')
}

export async function retryFailed(seq: number) {
  await db.outbox.update(seq, { state: 'pending', error: undefined })
  await sync()
}
export async function discardFailed(seq: number) {
  await db.outbox.delete(seq)
  await db.meta.delete('rev')
  await sync()
}

export function useSync() {
  const s = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => status, () => status)
  const box = useLiveQuery(() => db.outbox.toArray(), [])
  return { ...s, pending: box?.filter((o) => o.state === 'pending').length ?? 0, failed: box?.filter((o) => o.state === 'failed').length ?? 0, box: box ?? [] }
}
let known: Ref | undefined
export const getRef = async () => (known = (await db.meta.get('ref'))?.value as Ref | undefined)
/** Starts from the last known value, so a form opened later is filled on its first paint. */
export function useShop() { return useLiveQuery(getRef, [], known) }
