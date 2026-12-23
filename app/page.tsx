import { redirect } from 'next/navigation'
import { AppShell } from '@/components/app-shell'
import { getMe } from '@/lib/server/auth'

// Decided per visitor; a build made without a database must not freeze the answer.
export const dynamic = 'force-dynamic'

export default async function Page() {
  const me = await getMe()
  if (!me) redirect('/login')
  return <AppShell me={me} />
}
