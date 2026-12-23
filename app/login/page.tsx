import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { LoginForm, SetupOwnerForm } from '@/components/auth/auth-forms'
import { getMe, ownerExists, setupKey } from '@/lib/server/auth'
import { dbProblem, isDbConfigured } from '@/lib/server/mysql'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'लॉगिन – अपनी दुकान' }

export default async function LoginPage() {
  const configured = isDbConfigured()
  let hasOwner = false
  let dbError = ''
  if (configured) {
    try {
      if (await getMe()) redirect('/')
      hasOwner = await ownerExists()
    } catch (e) {
      if (e && typeof e === 'object' && 'digest' in e) throw e
      console.error('[auth] database unreachable', e)
      dbError = dbProblem(e)
    }
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <header className="flex flex-col items-center gap-1 text-center">
        <p className="font-heading text-4xl font-extrabold text-primary">अपनी दुकान</p>
        <p className="text-lg text-muted-foreground">
          {!configured || dbError ? 'डेटाबेस जोड़ें' : hasOwner ? 'अपने मोबाइल नंबर से लॉगिन करें' : 'पहली बार — मालिक का खाता बनाएँ'}
        </p>
      </header>
      <section className="w-full max-w-md rounded-3xl bg-card p-6 shadow-sm">
        {!configured || dbError ? <DbSetupHelp problem={dbError} /> : hasOwner ? <LoginForm /> : setupKey() === 'missing' ? <KeyHelp /> : <SetupOwnerForm needKey={setupKey() === 'needed'} />}
      </section>
    </main>
  )
}

function KeyHelp() {
  return (
    <div className="flex flex-col gap-3 text-base leading-relaxed">
      <p className="font-heading text-2xl font-bold">पहले सेटअप कोड रखें</p>
      <p>ताकि कोई और आपकी दुकान का मालिक न बन जाए, सर्वर पर <code className="font-mono text-sm">SETUP_KEY</code> में अपना गुप्त कोड (8 या ज़्यादा अक्षर) रखें और ऐप दोबारा चालू करें।</p>
    </div>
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
