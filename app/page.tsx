import { redirect } from 'next/navigation'
import { AppShell } from '@/components/app-shell'
import { getMe } from '@/lib/server/auth'

export default async function Page() {
  const me = await getMe()
  if (!me) redirect('/login')
  return <AppShell me={me} />
}
