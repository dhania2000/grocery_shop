'use client'

import { useSyncExternalStore } from 'react'

type Ask = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let ask: Ask | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())
export function watchInstall() {
  const on = (e: Event) => { e.preventDefault(); ask = e as Ask; tell() }
  const done = () => { ask = null; tell() }
  window.addEventListener('beforeinstallprompt', on)
  window.addEventListener('appinstalled', done)
  return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', done) }
}
export const useInstall = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => ask, () => null)
export async function install() { await ask?.prompt(); ask = null; tell() }
