'use client'

import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { istDate } from '@/lib/core'
import { db } from '@/lib/db'
import { dateHi, rupees, toPaise } from '@/lib/money'
import { useTodaySummary } from '@/lib/use-today'
import { getJson, post, sync, useShop } from '@/lib/sync'
import { Card, Confirm, Empty, Note, Page, Row, Rs, Text, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { BigButton, ScreenHeader, Sheet } from '../shared'

const NOTES = [500, 200, 100, 50, 20, 10, 5, 2, 1]
type Day = { day: string; before: number; now: number; rows: { kind: string; in: number; out: number }[] }
/** Several kinds of entry are one thing to the shopkeeper. */
const KINDS: [string, string[]][] = [
  ['बिक्री', ['sale', 'sales_return']], ['उधार वापस मिला', ['customer_payment', 'payment_undo', 'credit_undo']], ['ऑनलाइन काम', ['service', 'service_payment', 'service_fee', 'service_cancel', 'service_refund']],
  ['बैंकिंग', ['banking', 'banking_refund', 'banking_reversal', 'commission', 'settlement']], ['खर्चा', ['expense']], ['माल की खरीद', ['purchase', 'purchase_return']], ['सप्लायर को', ['supplier_payment', 'spayment_undo']],
  ['मालिक ने डाले या निकाले', ['owner_capital', 'owner_drawing']], ['बैंक या वॉलेट से इधर-उधर', ['transfer']], ['गिनती का फर्क', ['cash_difference', 'cash_correct', 'cash_difference_ok']], ['शुरुआती पैसे', ['cash_opening']],
]
function DayBook({ at }: { at: string }) {
  const [d, setD] = useState<Day | null>(null)
  useEffect(() => { getJson('/api/query?kind=cash-day').then(setD, () => {}) }, [at])
  if (!d || !d.rows.length) return null
  const known = KINDS.flatMap(([, k]) => k)
  const lines = [...KINDS, ['बाकी', d.rows.map((r) => r.kind).filter((k) => !known.includes(k))] as [string, string[]]].flatMap(([label, kinds]) => {
    const net = d.rows.filter((r) => kinds.includes(r.kind)).reduce((n, r) => n + r.in - r.out, 0)
    return net ? [{ label, net }] : []
  })
  return (
    <Card title={`${d.day === istDate(Date.now()) ? 'आज' : dateHi(d.day)} का नकद हिसाब`}>
      <dl className="flex flex-col gap-2 text-lg">
        {d.before !== 0 && <div className="flex justify-between gap-3"><dt>पहले से थे</dt><dd className="font-bold tabular">{rupees(d.before)}</dd></div>}
        {lines.map((l) => <div key={l.label} className="flex justify-between gap-3"><dt>{l.label}</dt><dd className={`shrink-0 font-bold tabular ${l.net < 0 ? 'text-destructive' : ''}`}>{l.net < 0 ? '−' : '+'} {rupees(Math.abs(l.net))}</dd></div>)}
        <div className="flex justify-between gap-3 border-t-2 pt-2 font-heading text-xl font-bold"><dt>अब होने चाहिए</dt><dd className="tabular">{rupees(d.now)}</dd></div>
      </dl>
    </Card>
  )
}

/** Set the drawer to what is really in it, and say what the difference was. */
function Correct({ expected, onClose }: { expected: number; onClose: () => void }) {
  const [was] = useState(expected)
  const [value, setValue] = useState('')
  const [why, setWhy] = useState<'start' | 'owner' | 'difference' | ''>('')
  const [reason, setReason] = useState('')
  const [busy, run] = useRun()
  const actual = toPaise(value)
  const diff = actual - was
  const choices = [
    ['start', 'गलती से गलत रकम लिख दी थी'] as const, ['owner', diff < 0 ? 'मैंने पैसे निकाले' : 'मैंने पैसे डाले'] as const, ['difference', diff < 0 ? 'पता नहीं, पैसे कम हैं' : 'पता नहीं, पैसे ज़्यादा हैं'] as const,
  ]
  return (
    <Sheet open onClose={onClose} title="गल्ले की रकम बदलें">
      <p className="flex justify-between text-lg"><span>अभी लिखे हैं</span><b className="tabular">{rupees(was)}</b></p>
      <Rs label="असल में कितने हैं" value={value} onChange={setValue} />
      {value !== '' && diff === 0 && <Note>पहले से इतने ही लिखे हैं।</Note>}
      {value !== '' && diff !== 0 && (
        <>
          <Note bad={diff < 0}>{rupees(Math.abs(diff))} {diff < 0 ? 'कम होंगे' : 'बढ़ेंगे'}</Note>
          <div role="group" aria-label="रकम क्यों बदल रही है" className="flex flex-col gap-2"><p className="text-lg font-semibold">रकम क्यों बदल रही है?</p>
            {choices.map(([v, l]) => <button key={v} type="button" aria-pressed={why === v} onClick={() => setWhy(v)} className={`min-h-14 rounded-2xl border-2 px-4 text-left text-lg font-semibold ${why === v ? 'border-primary bg-primary text-primary-foreground' : 'bg-card'}`}>{l}</button>)}
          </div>
          {why && <Text label={why === 'difference' ? 'क्या हुआ (ज़रूरी)' : 'कुछ लिखना हो तो'} value={reason} onChange={setReason} mic />}
          {why === 'difference' && <p className="text-base text-muted-foreground">{diff < 0 ? 'यह दुकान के नुकसान में लिखा जाएगा।' : 'यह दूसरी आमदनी में लिखा जाएगा।'}</p>}
        </>
      )}
      <BigButton disabled={busy || value === '' || diff === 0 || !why || (why === 'difference' && reason.trim().length < 3)} onClick={async () => { if (why && await run(() => post('cash.correct', { expectedPaise: was, actualPaise: actual, why, reason: reason || null }), 'गल्ले की रकम बदल गई')) onClose() }}>रकम बदलें</BigButton>
    </Sheet>
  )
}

export function GallaScreen() {
  const s = useTodaySummary()
  const shop = useShop()
  const { can } = useMe()
  const { go } = useNav()
  const all = useLiveQuery(() => db.cashSessions.orderBy('day').reverse().toArray(), [])
  const today = istDate(Date.now())
  const session = all?.find((x) => !x.closedAt) ?? all?.find((x) => x.day === today)
  const [count, setCount] = useState<Record<number, string>>({})
  const [typed, setTyped] = useState('')
  const [reason, setReason] = useState('')
  const [review, setReview] = useState<number | null>(null)
  const [correct, setCorrect] = useState(false)
  const [zero, setZero] = useState<number | null>(null)
  const [reopen, setReopen] = useState<string | null>(null)
  const [busy, run] = useRun()
  const counted = NOTES.reduce((n, d) => n + d * 100 * (Number(count[d]) || 0), 0) || toPaise(typed)
  const expected = s?.cashNowPaise ?? 0
  const diff = counted - expected
  const denominations = Object.fromEntries(Object.entries(count).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]))
  const first = all && all.length === 0
  const clear = () => { setCount({}); setTyped(''); setReason('') }
  const counter = (
    <>
      <div className="grid grid-cols-3 gap-2">{NOTES.map((d) => <label key={d} className="flex flex-col gap-1 rounded-2xl border-2 p-2 text-center"><span className="font-bold">₹{d}</span><input inputMode="numeric" aria-label={`${d} के कितने`} placeholder="0" value={count[d] ?? ''} onChange={(e) => setCount({ ...count, [d]: e.target.value.replace(/\D/g, '').slice(0, 4) })} className="min-h-12 w-full rounded-xl bg-muted text-center text-xl font-bold" /></label>)}</div>
      {!Object.keys(denominations).length && expected > 0 && typed === '' && !first && <BigButton variant="outline" onClick={() => setTyped(String(expected / 100))}>गिन लिए, पूरे {rupees(expected)} हैं</BigButton>}
      {!Object.keys(denominations).length && <Rs label="या सीधे कुल रकम" value={typed} onChange={setTyped} />}
      <p className="flex justify-between font-heading text-2xl font-bold"><span>गिने</span><span className="tabular">{rupees(counted)}</span></p>
    </>
  )
  if (!s || !all) return <ScreenHeader title="गल्ले का हिसाब" back={{ name: 'home' }} />
  return (
    <div>
      <ScreenHeader title="गल्ले का हिसाब" back={{ name: 'home' }} />
      <Page>
        <section className="rounded-3xl bg-primary p-5 text-primary-foreground"><p className="opacity-90">गल्ले में अभी होने चाहिए</p><p className="font-heading text-5xl font-extrabold tabular">{rupees(expected)}</p>{session && !session.closedAt && can('cash.approve') && <button type="button" disabled={s.unsent > 0} onClick={() => setCorrect(true)} className="mt-3 min-h-12 w-full rounded-2xl bg-primary-foreground px-4 text-lg font-bold text-primary disabled:opacity-60">गल्ले की रकम बदलें</button>}{!first && expected !== 0 && can('cash.approve') && <button type="button" disabled={s.unsent > 0} onClick={() => setZero(expected)} className="mt-3 min-h-12 w-full rounded-2xl border-2 border-primary-foreground/60 px-4 text-lg font-bold disabled:opacity-60">गल्ला शून्य करें</button>}</section>
        {s.unsent > 0 && <Note>{s.unsent} काम भेजना बाकी है। रकम बदलने या गल्ला बंद करने से पहले इंटरनेट चालू करें। <button type="button" className="underline" onClick={() => void sync()}>अभी भेजें</button></Note>}
        {!first && <DayBook at={`${expected}.${session?.uuid}.${session?.closedAt}`} />}
        {!session && can('cash.open_close') && (
          <Card title="आज का गल्ला खोलें">
            <p className="text-lg">{first ? 'पहली बार: गल्ले में अभी जितने पैसे हैं, गिनकर लिखें।' : 'सुबह के पैसे गिनें।'}</p>
            {counter}
            {!first && counted > 0 && diff !== 0 && <><Note bad>हिसाब से {rupees(Math.abs(diff))} {diff < 0 ? 'कम' : 'ज़्यादा'}</Note><Text label="कारण (ज़रूरी)" value={reason} onChange={setReason} mic /></>}
            <BigButton disabled={busy || (!first && diff !== 0 && reason.trim().length < 3)} onClick={async () => { if (await run(() => post('cash.open', { openingPaise: counted, denominations, reason: reason || null }), 'गल्ला खुल गया')) clear() }}>गल्ला खोलें</BigButton>
          </Card>
        )}
        {session && !session.closedAt && can('cash.open_close') && (
          <Card title={session.day === today ? 'शाम को गल्ला बंद करें' : `${dateHi(session.day)} का गल्ला बंद नहीं हुआ`}>
            <p className="text-lg">सुबह {rupees(session.openingPaise)} से शुरू हुआ।</p>
            {counter}
            {counted > 0 && (diff === 0 ? <p className="text-center font-heading text-2xl font-bold text-primary">हिसाब बराबर है</p> : <><Note bad>{rupees(Math.abs(diff))} {diff < 0 ? 'कम हैं' : 'ज़्यादा हैं'}</Note><Text label="फर्क क्यों है (ज़रूरी)" value={reason} onChange={setReason} mic /></>)}
            <BigButton disabled={busy || s.unsent > 0 || (diff !== 0 && reason.trim().length < 3)} onClick={async () => { if (await run(() => post('cash.close', { countedPaise: counted, denominations, reason: reason || null }), 'गल्ला बंद हो गया')) clear() }}>गल्ला बंद करें</BigButton>
          </Card>
        )}
        {session?.closedAt && (
          <Card title="आज का गल्ला बंद हो चुका है">
            <dl className="flex flex-col gap-2 text-lg">{([['सुबह थे', session.openingPaise], ['होने चाहिए थे', session.expectedPaise ?? 0], ['गिने गए', session.countedPaise ?? 0]] as const).map(([a, b]) => <div key={a} className="flex justify-between"><dt>{a}</dt><dd className="font-bold tabular">{rupees(b)}</dd></div>)}</dl>
            <Note bad={!!session.differencePaise}>{session.differencePaise ? `${rupees(Math.abs(session.differencePaise))} ${session.differencePaise < 0 ? 'कम' : 'ज़्यादा'}: ${session.note ?? ''}` : 'हिसाब बराबर रहा'}</Note>
            {can('cash.approve') && <BigButton variant="outline" onClick={() => setReopen(session.uuid)}>गिनती गलत हुई? दोबारा खोलें</BigButton>}
          </Card>
        )}
        {can('cash.approve') && shop && shop.reviews.length > 0 && <Card title="फर्क, जिसे मालिक को देखना है">{shop.reviews.map((r) => <Row key={r.id} title={`${rupees(Math.abs(r.paise))} ${r.paise < 0 ? 'कम' : 'ज़्यादा'}`} sub={`${dateHi(r.day)} · ${r.note ?? ''}`} right={<span className="text-base">देखें</span>} tone="bad" onClick={() => setReview(r.id)} />)}</Card>}
        {can('account.manage') && <BigButton variant="outline" onClick={() => go({ name: 'accounts' })}>बैंक, वॉलेट, पैसे इधर-उधर</BigButton>}
        <h2 className="font-heading text-xl font-bold">पिछले दिन</h2>
        {all.filter((x) => x.closedAt).map((x) => <Row key={x.uuid} title={dateHi(x.day)} sub={x.note} right={rupees(x.countedPaise ?? 0)} rightSub={x.differencePaise ? `${rupees(Math.abs(x.differencePaise))} ${x.differencePaise < 0 ? 'कम' : 'ज़्यादा'}` : 'बराबर'} tone={x.differencePaise ? 'bad' : undefined} onClick={can('cash.approve') && x === all.find((y) => y.closedAt) ? () => setReopen(x.uuid) : undefined} />)}
        {!all.some((x) => x.closedAt) && <Empty>अभी कोई दिन बंद नहीं हुआ</Empty>}
      </Page>
      {correct && <Correct expected={expected} onClose={() => setCorrect(false)} />}
      <Confirm open={zero !== null} onClose={() => setZero(null)} title="गल्ला शून्य करें?" danger yes="हाँ, शून्य करें" onYes={() => post('cash.correct', { expectedPaise: zero!, actualPaise: 0, why: 'start', reason: null })}>
        <p className="text-lg">गल्ले में लिखे <b className="tabular">{rupees(zero ?? 0)}</b> हट जाएँगे और ₹0 हो जाएगा।</p>
        <p className="text-lg">यह तभी करें जब रकम गलती से लिखी गई हो। बिल, उधार और खर्च वैसे ही रहेंगे।</p>
      </Confirm>
      <Confirm open={review !== null} onClose={() => setReview(null)} title="फर्क मान लें?" yes="हाँ, हिसाब में डालें" onYes={() => post('cash.approve', { id: review! })}><p className="text-lg">कम पैसे दुकान का नुकसान और ज़्यादा पैसे दूसरी आमदनी में लिखे जाएँगे।</p></Confirm>
      <Confirm open={!!reopen} onClose={() => setReopen(null)} title="गल्ला दोबारा खोलें?" reason yes="हाँ, खोलें" onYes={(reason) => post('cash.reopen', { sessionUuid: reopen!, reason })}><p className="text-lg">गिनती गलत हो गई हो तो ही खोलें। यह लिखा रहेगा कि किसने खोला।</p></Confirm>
    </div>
  )
}
