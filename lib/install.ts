'use client'

import { useSyncExternalStore } from 'react'

type Ask = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
const DONE = 'ad-installed'
const LATER = 'ad-install-later'
let ask: Ask | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())
const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
// Private windows may refuse storage; the button then simply shows again next time.
const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* see above */ } }

// Listens as soon as this file loads: the browser may offer before the page has finished starting.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    ask = e as Ask
    write(DONE, null) // it only offers when the app is not on this device, so an old "installed" note is out of date
    tell()
  })
  window.addEventListener('appinstalled', () => { ask = null; write(DONE, '1'); tell() })
}

const opened = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
/** "on": already on this device. "later": the person closed the reminder. "off": offer it. Null until the page is ready. */
export const useInstall = () => useSyncExternalStore(listen, () => (opened() || read(DONE) ? 'on' : read(LATER) ? 'later' : 'off'), () => null)
export const installLater = () => { write(LATER, '1'); tell() }

/** Shows the browser's own box. False when this browser has none, and the steps must be shown instead. */
export async function install() {
  if (!ask) return false
  const a = ask
  ask = null // one offer can be used only once
  await a.prompt()
  return true
}

export type Device = 'ios' | 'android' | 'computer'
export const device = (): Device =>
  // An iPad calls itself a Mac, but a Mac has no touch screen.
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'computer'
