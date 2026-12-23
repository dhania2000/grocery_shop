// Keeps the app's own files so billing opens without internet. Shop data is never kept here: it lives in the
// phone's database, which logging out clears. /api and documents always go straight to the server.
const PAGE = 'ad-page'
const FILES = 'ad-files'
const keep = (p) => p.startsWith('/_next/static/') || p.startsWith('/products/') || p.startsWith('/illus/') || /^\/(icon|apple-icon)[\w-]*\.(png|svg)$/.test(p)

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== PAGE && k !== FILES) await caches.delete(k)
  await self.clients.claim()
})()))

// The page tells which files it is made of; older builds are dropped then.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'files') return
  e.waitUntil((async () => {
    const c = await caches.open(FILES)
    const want = new Set(e.data.urls)
    for (const r of await c.keys()) if (new URL(r.url).pathname.startsWith('/_next/') && !want.has(r.url)) await c.delete(r)
    await Promise.all([...want].map(async (u) => { if (keep(new URL(u).pathname) && !(await c.match(u))) await c.add(u).catch(() => {}) }))
    const page = await caches.open(PAGE)
    if (await page.match('/')) return
    const r = await fetch('/').catch(() => null)
    if (!r?.ok || r.redirected) return
    const names = [...new Set((await r.clone().text()).match(/\/_next\/static\/[\w./~-]+\.(?:js|css|woff2)/g) ?? [])]
    await Promise.all(names.map(async (u) => { if (!(await c.match(u))) await c.add(u).catch(() => {}) }))
    await page.put('/', r)
  })())
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  if (req.mode === 'navigate' && url.pathname === '/') {
    e.respondWith((async () => {
      const page = await caches.open(PAGE)
      try {
        const res = await fetch(req, { signal: AbortSignal.timeout(6000) })
        if (res.ok && !res.redirected) e.waitUntil(page.put('/', res.clone()))
        // A sick server must not stop the shop from billing.
        if (res.status >= 500) return (await page.match('/')) ?? res
        return res
      } catch {
        return (await page.match('/')) ?? new Response('<!doctype html><html lang="hi"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>अपनी दुकान</title><body style="font:20px sans-serif;padding:2rem;text-align:center"><h1>इंटरनेट नहीं है</h1><p>एक बार इंटरनेट चालू करके ऐप खोलें।</p><p><a href="/">फिर से कोशिश करें</a></p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      }
    })())
  } else if (keep(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(FILES)
      const hit = await c.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok) e.waitUntil(c.put(req, res.clone()))
      return res
    })())
  }
})
