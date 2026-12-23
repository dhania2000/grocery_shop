import type { MetadataRoute } from 'next'

/** Shown when the app's icon is held down. `go` is read in components/app-shell.tsx. */
const shortcut = (go: string, name: string) => ({ name, url: `/?go=${go}`, icons: [{ src: `/shortcuts/${go}.png`, sizes: '192x192', type: 'image/png' }] })

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'अपनी दुकान – Smart Shop',
    short_name: 'अपनी दुकान',
    description: 'किराना, उधार खाता, ई-मित्र और CSC का आसान हिसाब',
    start_url: '/',
    display: 'standalone',
    background_color: '#f3f4fa',
    theme_color: '#232a6b',
    lang: 'hi',
    id: '/',
    scope: '/',
    shortcuts: [shortcut('bill', 'बिल बनाएँ'), shortcut('credit', 'उधार लिखें'), shortcut('payment', 'पैसे वापस लें'), shortcut('today', 'आज का हिसाब')],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
