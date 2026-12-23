import type { Metadata, Viewport } from 'next'
import { Anek_Devanagari, Manrope } from 'next/font/google'
import localFont from 'next/font/local'
import { Toaster } from '@/components/ui/sonner'
import { HindiKeyboard } from '@/components/hindi-keyboard'
import { ServiceWorkerRegister } from '@/components/sw-register'
import './globals.css'

const anek = Anek_Devanagari({
  subsets: ['devanagari', 'latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-anek',
})
const manrope = Manrope({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-manrope',
})
const satoshi = localFont({
  src: [
    { path: './fonts/satoshi-500.woff2', weight: '500' },
    { path: './fonts/satoshi-700.woff2', weight: '700' },
    { path: './fonts/satoshi-900.woff2', weight: '900' },
  ],
  variable: '--font-satoshi',
})

export const metadata: Metadata = {
  title: 'अपनी दुकान – Apni Dukaan',
  description: 'किराना दुकान, उधार खाता, ई-मित्र और CSC काम का आसान हिसाब',
  applicationName: 'Apni Dukaan',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'अपनी दुकान', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/icon-basket-32.png', sizes: '32x32' }, { url: '/icon-basket-192.png', sizes: '192x192' }], apple: '/apple-icon-basket.png' },
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  themeColor: '#232a6b',
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'light',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="hi" className={`${anek.variable} ${manrope.variable} ${satoshi.variable} bg-background`}>
      <body className="antialiased">
        {children}
        <HindiKeyboard />
        <Toaster position="top-center" richColors />
        <ServiceWorkerRegister />
      </body>
    </html>
  )
}
