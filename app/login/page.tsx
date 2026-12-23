import type { Metadata } from 'next'
import { LoginForm } from '@/components/auth/auth-forms'
import { AuthPage } from '@/components/auth/auth-page'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'लॉगिन – अपनी दुकान' }

export default function LoginPage() {
  return <AuthPage hint="अपने मोबाइल नंबर से लॉगिन करें"><LoginForm /></AuthPage>
}
