'use client'

import { db } from './db'

/** A short lock for this phone only. It never replaces the password and never leaves the phone. */
export type Pin = { salt: string; hash: string; fails: number }
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b instanceof Uint8Array ? b.slice().buffer : b)].map((x) => x.toString(16).padStart(2, '0')).join('')
async function derive(pin: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 200000, salt: new TextEncoder().encode(salt) }, key, 256))
}
export const MAX_FAILS = 5
export const getPin = async () => (await db.meta.get('pin'))?.value as Pin | undefined
export async function setPin(pin: string) {
  if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN 4 से 6 अंक का रखें')
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
  await db.meta.put({ key: 'pin', value: { salt, hash: await derive(pin, salt), fails: 0 } satisfies Pin })
}
export const clearPin = () => db.meta.delete('pin')
/** Counts the try before checking it, so closing the app cannot win extra tries. */
export async function checkPin(pin: string) {
  const p = await getPin()
  if (!p) return true
  if (p.fails >= MAX_FAILS) return false
  await db.meta.put({ key: 'pin', value: { ...p, fails: p.fails + 1 } })
  if ((await derive(pin, p.salt)) !== p.hash) return false
  await db.meta.put({ key: 'pin', value: { ...p, fails: 0 } })
  return true
}
