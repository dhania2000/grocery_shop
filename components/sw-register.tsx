'use client'

import { useEffect } from 'react'
import { toast } from 'sonner'
import '@/lib/install' // on every page, so the browser's offer to install is never missed

/** Called by the app itself after login, so the phone keeps the page and every file it is made of. */
export async function keepForOffline() {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.ready
  const urls = [...new Set([...performance.getEntriesByType('resource').map((r) => r.name), ...[...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src],link[href]')].map((x) => ('src' in x ? x.src : x.href))])].filter((u) => u.startsWith(location.origin))
  reg.active?.postMessage({ type: 'files', urls })
  // Ask the browser not to throw the shop's data away when the phone is short of space.
  void navigator.storage?.persist?.()
}

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {})
    let asked = Date.now()
    const look = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - asked < 10 * 60000) return
      asked = Date.now()
      const h = await fetch('/api/health').then((r) => r.json()).catch(() => null)
      if (h?.build && h.build !== process.env.NEXT_PUBLIC_BUILD) toast.info('ऐप का नया रूप आया है', { id: 'update', duration: Infinity, action: { label: 'अभी लगाएँ', onClick: () => location.reload() } })
    }
    document.addEventListener('visibilitychange', look)
    const timer = setInterval(look, 60 * 60000)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look) }
  }, [])
  return null
}
