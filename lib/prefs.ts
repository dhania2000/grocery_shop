'use client'

import { useSyncExternalStore } from 'react'

/** Look and feel of this one phone. */
export type Prefs = { advanced: boolean; size: 'normal' | 'big' | 'huge'; contrast: boolean; still: boolean; talk: boolean; /** Which keyboard was used last: the app's own Hindi one or the phone's. Switched on the keyboard itself. */ hindiKeys: boolean }
const DEFAULT: Prefs = { advanced: false, size: 'normal', contrast: false, still: false, talk: false, hindiKeys: true }
const listeners = new Set<() => void>()
let now = DEFAULT
const show = () => {
  const c = document.documentElement
  c.style.fontSize = { normal: '', big: '112.5%', huge: '125%' }[now.size]
  c.classList.toggle('contrast', now.contrast)
  c.classList.toggle('still', now.still)
}
export function loadPrefs() {
  try { now = { ...DEFAULT, ...JSON.parse(localStorage.getItem('ad-prefs') ?? '{}') } } catch { now = DEFAULT }
  show()
  listeners.forEach((l) => l())
}
export function setPrefs(p: Partial<Prefs>) {
  now = { ...now, ...p }
  localStorage.setItem('ad-prefs', JSON.stringify(now))
  show()
  listeners.forEach((l) => l())
}
export const usePrefs = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => now, () => DEFAULT)
