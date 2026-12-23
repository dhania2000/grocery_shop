import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { InstallLink } from '@/components/install'
import { getMe } from '@/lib/server/auth'
import { dbProblem, getPool, isDbConfigured } from '@/lib/server/mysql'

/** The frame of the login and sign-up pages. Someone already signed in goes straight to the shop. */
export async function AuthPage({ hint, children }: { hint: string; children: ReactNode }) {
  const configured = isDbConfigured()
  let problem = ''
  if (configured) {
    try {
      await getPool().query('SELECT 1 FROM shops LIMIT 1')
      if (await getMe()) redirect('/')
    } catch (e) {
      if (e && typeof e === 'object' && 'digest' in e) throw e
      console.error('[auth] database unreachable', e)
      problem = dbProblem(e)
    }
  }
  const ready = configured && !problem
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <header className="flex flex-col items-center gap-1 text-center">
        <p className="font-heading text-4xl font-extrabold text-primary">अपनी दुकान</p>
        <h1 className="text-lg text-muted-foreground">{ready ? hint : 'डेटाबेस जोड़ें'}</h1>
      </header>
      <section className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-sm">{ready ? children : <DbSetupHelp problem={problem} />}</section>
      {ready && <InstallLink />}
    </main>
  )
}

function DbSetupHelp({ problem }: { problem: string }) {
  return (
    <div className="flex flex-col gap-4 text-base leading-relaxed">
      <p className="font-heading text-2xl font-bold">
        {problem ? 'डेटाबेस से जुड़ नहीं पा रहे' : 'MySQL डेटाबेस अभी जुड़ा नहीं है'}
      </p>
      {problem && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-lg font-semibold text-destructive">{problem}</p>}
      <p className="text-muted-foreground">
        लॉगिन और कर्मचारी खाते आपके अपने MySQL डेटाबेस में सुरक्षित रहते हैं। इसे जोड़ने के लिए:
      </p>
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          सर्वर पर ये पाँच नाम सेट करें:
          <code className="mt-1 block whitespace-pre-line rounded-xl bg-muted p-2 font-mono text-sm">
            {'DB_HOST\nDB_PORT\nDB_USERNAME\nDB_PASSWORD\nDB_NAME'}
          </code>
        </li>
        <li>
          सर्वर पर <code className="font-mono text-sm">pnpm db:migrate</code> चलाएँ, इससे सारी टेबल बन जाएँगी।
        </li>
        <li>ऐप दोबारा चालू करें।</li>
      </ol>
    </div>
  )
}
