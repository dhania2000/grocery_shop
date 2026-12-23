import { readFileSync } from 'node:fs'

const dev = process.env.NODE_ENV !== 'production'
// Next.js puts small inline scripts in every page, so 'unsafe-inline' stays; nothing may load from another site.
const csp = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", `connect-src 'self'${dev ? ' ws:' : ''}`,
  "worker-src 'self'", "manifest-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ')

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  images: { unoptimized: true },
  serverExternalPackages: ['mysql2', 'exceljs'],
  // The app adds the library's tables by itself; only server code reads LIBRARY_SQL.
  env: { LIBRARY_SQL: readFileSync(new URL('./database/migrations/003_product_library.sql', import.meta.url), 'utf8'), NEXT_PUBLIC_BUILD: Date.now().toString(36) },
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()' },
        ...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]),
      ],
    },
    { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
  ],
}

export default nextConfig
