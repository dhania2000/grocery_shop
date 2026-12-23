import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'अपनी दुकान – Smart Shop',
    short_name: 'अपनी दुकान',
    description: 'किराना, उधार खाता, ई-मित्र और CSC का आसान हिसाब',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f5f6f1',
    theme_color: '#14705a',
    lang: 'hi',
    icons: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }],
  }
}
