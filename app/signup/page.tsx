import type { Metadata } from 'next'
import { SignupForm } from '@/components/auth/auth-forms'
import { AuthPage } from '@/components/auth/auth-page'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'नया खाता – अपनी दुकान' }

export default function SignupPage() {
  return <AuthPage hint="अपनी दुकान का नया खाता बनाएँ"><SignupForm /></AuthPage>
}
