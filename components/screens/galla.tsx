'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { closeCashSession, openCashSession } from '@/lib/finance'
import { rupees, timeHi, toPaise } from '@/lib/money'
import { useTodaySummary } from '@/lib/use-today'
import { cn } from '@/lib/utils'
import { BigButton, Field, Numpad, ScreenHeader, inputClass } from '../shared'

const NOTES = [500, 200, 100, 50, 20, 10] as const

export function GallaScreen() {
  const s = useTodaySummary()
  const [opening, setOpening] = useState('')
  const [counts, setCounts] = useState<Record<number, string>>({})
  const [coins, setCoins] = useState('')
  const [note, setNote] = useState('')

  if (!s) return <ScreenHeader title="गल्ले का हिसाब" back={{ name: 'home' }} />
  const session = s.session

  if (!session) {
    return (
      <div className="flex flex-col">
        <ScreenHeader title="गल्ला खोलें" back={{ name: 'home' }} />
        <div className="flex flex-col gap-4 px-4 pt-4">
          <p className="text-lg leading-relaxed">सुबह दुकान खोलते समय गल्ले में कितने रुपये हैं? गिनकर डालें।</p>
          <Numpad label="गल्ले में अभी" value={opening} onChange={setOpening} />
          <BigButton
            onClick={async () => {
              try {
                await openCashSession(toPaise(opening))
                toast.success('आज का गल्ला खुल गया')
              } catch (e) {
                toast.error(e instanceof Error ? e.message : 'सेव नहीं हुआ')
              }
            }}
          >
            {`${rupees(toPaise(opening))} से गल्ला खोलें`}
          </BigButton>
        </div>
      </div>
    )
  }

  const expected = s.expectedCashPaise ?? 0
  const counted =
    NOTES.reduce((sum, n) => sum + n * 100 * (Number.parseInt(counts[n] || '0', 10) || 0), 0) + toPaise(coins)
  const diff = counted - expected

  const flows: { label: string; value: number; sign: 1 | -1 }[] = [
    { label: 'सुबह गल्ले में', value: session.openingPaise, sign: 1 },
    { label: 'नकद बिक्री', value: s.cashIn.sales, sign: 1 },
    { label: 'उधार वापस (नकद)', value: s.cashIn.collections, sign: 1 },
    { label: 'ऑनलाइन काम (नकद)', value: s.cashIn.services, sign: 1 },
    { label: 'बैंक सेवा में मिले', value: s.cashIn.bank, sign: 1 },
    { label: 'AEPS में दिए', value: s.cashOut.bank, sign: -1 },
    { label: 'माल खरीद (नकद)', value: s.cashOut.purchases, sign: -1 },
    { label: 'सप्लायर को दिए', value: s.cashOut.suppliers, sign: -1 },
    { label: 'खर्च (नकद)', value: s.cashOut.expenses, sign: -1 },
  ]

  return (
    <div className="flex flex-col">
      <ScreenHeader title="गल्ले का हिसाब" back={{ name: 'home' }} />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <section className="rounded-3xl bg-primary p-5 text-primary-foreground">
          <p>गल्ले में अभी होने चाहिए</p>
          <p className="font-heading text-5xl font-extrabold tabular">{rupees(expected)}</p>
          <p className="mt-1 text-sm opacity-90">खुला: {timeHi(session.openedAt)}</p>
        </section>

        <dl className="flex flex-col divide-y rounded-2xl bg-card">
          {flows
            .filter((f, i) => i === 0 || f.value !== 0)
            .map((f) => (
              <div key={f.label} className="flex items-center justify-between p-4">
                <dt className="text-lg">{f.label}</dt>
                <dd
                  className={cn('font-heading text-xl font-bold tabular', f.sign < 0 ? 'text-destructive' : 'text-primary')}
                >
                  {f.sign < 0 ? '−' : '+'}
                  {rupees(f.value)}
                </dd>
              </div>
            ))}
        </dl>

        {session.closedAt ? (
          <section className="flex flex-col gap-2 rounded-3xl border-2 p-5">
            <p className="font-heading text-2xl font-bold">आज का गल्ला बंद हो गया</p>
            <p className="text-lg">गिने: {rupees(session.countedPaise ?? 0)}</p>
            <p className="text-lg">होने चाहिए थे: {rupees(session.expectedPaise ?? 0)}</p>
            <ClosedDiff diff={(session.countedPaise ?? 0) - (session.expectedPaise ?? 0)} />
            {session.note && <p className="text-muted-foreground">कारण: {session.note}</p>}
            <p className="text-sm text-muted-foreground">बंद: {timeHi(session.closedAt)}</p>
          </section>
        ) : (
          <section aria-labelledby="count" className="flex flex-col gap-3">
            <h2 id="count" className="font-heading text-2xl font-bold">
              शाम को नोट गिनें
            </h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {NOTES.map((n) => (
                <label key={n} className="flex items-center gap-2 rounded-2xl bg-card p-3 shadow-sm">
                  <span className="w-16 font-heading text-xl font-bold">₹{n}</span>
                  <span aria-hidden="true">×</span>
                  <input
                    aria-label={`₹${n} के कितने नोट`}
                    className="min-h-12 w-full rounded-xl border-2 px-3 text-lg outline-none focus:border-primary"
                    inputMode="numeric"
                    value={counts[n] ?? ''}
                    onChange={(e) => setCounts((c) => ({ ...c, [n]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                  />
                </label>
              ))}
            </div>
            <Field label="सिक्के और बाकी (₹)">
              <input
                className={inputClass}
                inputMode="decimal"
                value={coins}
                onChange={(e) => setCoins(e.target.value.replace(/[^\d.]/g, ''))}
              />
            </Field>
            <div className="rounded-2xl bg-muted p-4">
              <p className="text-muted-foreground">गिने हुए</p>
              <p className="font-heading text-4xl font-extrabold tabular">{rupees(counted)}</p>
              <ClosedDiff diff={diff} />
            </div>
            {diff !== 0 && (
              <Field label="फर्क क्यों है? (ज़रूरी)">
                <textarea
                  className={cn(inputClass, 'min-h-24 py-3')}
                  value={note}
                  maxLength={300}
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>
            )}
            <BigButton
              variant={diff === 0 ? 'primary' : 'danger'}
              disabled={diff !== 0 && note.trim().length < 3}
              onClick={async () => {
                try {
                  await closeCashSession(session.id!, expected, counted, note)
                  toast.success('आज का गल्ला बंद हो गया')
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : 'सेव नहीं हुआ')
                }
              }}
            >
              गल्ला बंद करें
            </BigButton>
          </section>
        )}
      </div>
    </div>
  )
}

function ClosedDiff({ diff }: { diff: number }) {
  if (diff === 0) return <p className="text-lg font-bold text-primary">हिसाब बराबर है</p>
  return (
    <p className="text-lg font-bold text-destructive">
      {diff < 0 ? `${rupees(-diff)} कम हैं` : `${rupees(diff)} ज़्यादा हैं`}
    </p>
  )
}
