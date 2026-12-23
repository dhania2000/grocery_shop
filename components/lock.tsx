'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Delete, Lock } from 'lucide-react'
import { endSession } from '@/app/actions/account'
import { checkPin, clearPin, getPin, MAX_FAILS } from '@/lib/pin'
import { useRun } from './kit'
import { BigButton } from './shared'

const IDLE = 3 * 60000
/** Covers the app with a PIN page when it opens and after it has been away for a while. */
export function PinLock({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'check' | 'open' | 'locked' | 'out'>('check')
  useEffect(() => {
    const look = async () => { const p = await getPin().catch(() => undefined); setState(!p ? 'open' : p.fails >= MAX_FAILS ? 'out' : 'locked') }
    void look()
    let left = 0
    const on = () => { if (document.visibilityState === 'hidden') left = Date.now(); else if (left && Date.now() - left > IDLE) void look() }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  if (state === 'check') return null
  return <>{state === 'open' ? children : <Pad out={state === 'out'} onOpen={() => setState('open')} onOut={() => setState('out')} />}</>
}

function Pad({ out, onOpen, onOut }: { out: boolean; onOpen: () => void; onOut: () => void }) {
  const [pin, setPin] = useState('')
  const [bad, setBad] = useState(false)
  const [busy, run] = useRun()
  const go = () => run(async () => {
    if (await checkPin(pin)) return onOpen()
    setPin('')
    setBad(true)
    if ((await getPin())!.fails >= MAX_FAILS) onOut()
  })
  const relogin = () => run(async () => {
    const r = await endSession().catch(() => { throw new Error('इसके लिए इंटरनेट चाहिए') })
    if (!r.ok) throw new Error(r.error)
    if ('caches' in window) await caches.delete('ad-page')
    await clearPin()
    window.location.href = '/login'
  })
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-5 p-5">
      <Lock className="size-12 text-primary" aria-hidden="true" />
      <h1 className="font-heading text-3xl font-bold">{out ? 'ऐप बंद है' : 'PIN डालें'}</h1>
      {out ? <p className="text-center text-lg">5 बार गलत PIN डाला गया। पासवर्ड से दोबारा लॉगिन करें।</p> : (
        <>
          <output aria-label={`${pin.length} अंक डाले`} className="flex h-8 gap-3">{Array.from({ length: Math.max(4, pin.length) }, (_, i) => <span key={i} className={`size-5 rounded-full border-2 border-primary ${i < pin.length ? 'bg-primary' : ''}`} />)}</output>
          {bad && <p role="alert" className="font-semibold text-destructive">PIN गलत है</p>}
          <div className="grid w-full grid-cols-3 gap-3">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].map((k) => <button key={k} type="button" disabled={busy || (k === 'ok' && pin.length < 4)} aria-label={k === 'del' ? 'मिटाएँ' : k === 'ok' ? 'खोलें' : k} onClick={() => { setBad(false); if (k === 'ok') void go(); else setPin(k === 'del' ? pin.slice(0, -1) : (pin + k).slice(0, 6)) }} className={`flex min-h-16 items-center justify-center rounded-2xl font-heading text-3xl font-bold disabled:opacity-40 ${k === 'ok' ? 'bg-primary text-xl text-primary-foreground' : 'bg-card shadow-sm'}`}>{k === 'del' ? <Delete className="size-7" aria-hidden="true" /> : k === 'ok' ? 'खोलें' : k}</button>)}
          </div>
        </>
      )}
      <BigButton variant="outline" disabled={busy} onClick={relogin}>{out ? 'दोबारा लॉगिन करें' : 'PIN भूल गए'}</BigButton>
    </main>
  )
}
