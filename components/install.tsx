'use client'

import { useState } from 'react'
import { Smartphone, X } from 'lucide-react'
import { type Device, device, install, installLater, useInstall } from '@/lib/install'
import { BigButton, Sheet } from './shared'

const STEPS: Record<Device, { title: string; steps: string[] }> = {
  android: { title: 'Android फ़ोन', steps: ['Chrome में ऊपर तीन बिंदु ⋮ दबाएँ', '"होम स्क्रीन पर जोड़ें" या "ऐप इंस्टॉल करें" चुनें', '"इंस्टॉल करें" दबाएँ'] },
  ios: { title: 'iPhone / iPad', steps: ['Safari में शेयर बटन (तीर वाला डिब्बा) दबाएँ', '"Add to Home Screen" चुनें', 'ऊपर "Add" दबाएँ'] },
  computer: { title: 'कंप्यूटर', steps: ['Chrome या Edge में पते की पट्टी के दाईं तरफ इंस्टॉल का निशान दबाएँ', '"Install" दबाएँ'] },
}

export function InstallSteps({ only }: { only?: Device }) {
  return (
    <div className="flex flex-col gap-5">
      {(only ? [only] : (Object.keys(STEPS) as Device[])).map((d) => (
        <section key={d} className="flex flex-col gap-3">
          <h3 className="font-heading text-xl font-bold">{STEPS[d].title}</h3>
          <ol className="flex flex-col gap-3">
            {STEPS[d].steps.map((s, i) => <li key={s} className="flex items-center gap-3 text-lg"><span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">{i + 1}</span>{s}</li>)}
          </ol>
        </section>
      ))}
      {only !== 'computer' && <p className="text-muted-foreground">WhatsApp या Facebook के अंदर खुला हो तो यह नहीं दिखेगा। पहले Chrome या Safari में खोलें।</p>}
    </div>
  )
}

/** One tap puts the app on the screen; a browser that cannot do that gets the steps for its own device. */
export function useAddShortcut() {
  const [help, setHelp] = useState<Device | null>(null)
  const add = async () => { if (!(await install().catch(() => false))) setHelp(device()) }
  return { add, sheet: <Sheet open={!!help} onClose={() => setHelp(null)} title="ऐप का शॉर्टकट लगाएँ">{help && <InstallSteps only={help} />}</Sheet> }
}

/** The reminder on the home screen, until it is done or closed. */
export function InstallCard() {
  const state = useInstall()
  const { add, sheet } = useAddShortcut()
  if (state !== 'off') return null
  return (
    <section aria-label="ऐप का शॉर्टकट" className="flex items-center gap-1 rounded-3xl border bg-card p-2">
      <button type="button" onClick={() => void add()} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 text-left">
        <img src="/icon-basket-192.png" alt="" width={48} height={48} className="size-12 shrink-0 rounded-xl border" />
        <span><span className="block font-heading text-lg font-bold text-primary">ऐप का शॉर्टकट लगाएँ</span><span className="block text-base text-muted-foreground">एक बार दबाते ही दुकान खुलेगी</span></span>
      </button>
      <button type="button" onClick={installLater} aria-label="शॉर्टकट की याद हटाएँ" className="flex size-12 shrink-0 items-center justify-center rounded-full text-muted-foreground"><X className="size-5" aria-hidden="true" /></button>
      {sheet}
    </section>
  )
}

/** Under the login and sign-up boxes. */
export function InstallLink() {
  const state = useInstall()
  const { add, sheet } = useAddShortcut()
  if (!state || state === 'on') return null
  return <><button type="button" onClick={() => void add()} className="flex min-h-14 items-center gap-2 rounded-2xl border-2 bg-card px-5 text-lg font-semibold text-primary"><Smartphone className="size-6" aria-hidden="true" />ऐप का शॉर्टकट लगाएँ</button>{sheet}</>
}

/** The page in Settings. */
export function InstallPage() {
  const state = useInstall()
  const { add, sheet } = useAddShortcut()
  return (
    <>
      {state === 'on' ? <p className="rounded-2xl bg-secondary p-4 text-lg font-semibold">ऐप इस फ़ोन या कंप्यूटर पर लगा हुआ है।</p> : <BigButton onClick={() => void add()}>अभी लगाएँ</BigButton>}
      <InstallSteps />
      <p className="text-lg">ऐप के निशान को देर तक दबाएँ (कंप्यूटर पर दायाँ बटन), तो सीधे बिल, उधार, जमा या आज का हिसाब खुल सकता है। यह Android और कंप्यूटर पर चलता है।</p>
      {sheet}
    </>
  )
}
