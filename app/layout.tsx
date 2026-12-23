import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Baloo_2, Mukta } from 'next/font/google'
import { Toaster } from '@/components/ui/sonner'
import { ServiceWorkerRegister } from '@/components/sw-register'
import './globals.css'

const mukta = Mukta({
  subsets: ['devanagari', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mukta',
})
const baloo = Baloo_2({
  subsets: ['devanagari', 'latin'],
  weight: ['600', '700', '800'],
  variable: '--font-baloo',
})

export const metadata: Metadata = {
  title: 'अपनी दुकान – Apni Dukaan',
  description: 'किराना दुकान, उधार खाता, ई-मित्र और CSC काम का आसान हिसाब',
  applicationName: 'Apni Dukaan',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'अपनी दुकान', statusBarStyle: 'default' },
  icons: { icon: '/icon-512.png', apple: '/icon-512.png' },
}

export const viewport: Viewport = {
  themeColor: '#14705a',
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
    <html lang="hi" className={`${mukta.variable} ${baloo.variable} bg-background`}>
      <body className="antialiased">
        {children}
        <Toaster position="top-center" richColors />
        <ServiceWorkerRegister />
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
