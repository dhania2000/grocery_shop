'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { istDate } from '@/lib/core'
import { db } from '@/lib/db'
import { dateHi, rupees, toPaise } from '@/lib/money'
import { useTodaySummary } from '@/lib/use-today'
import { post, sync, useShop } from '@/lib/sync'
import { Card, Confirm, Empty, Note, Page, Row, Rs, Text, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { BigButton, ScreenHeader } from '../shared'

const NOTES = [500, 200, 100, 50, 20, 10, 5, 2, 1]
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
      {!Object.keys(denominations).length && <Rs label="या सीधे कुल रकम" value={typed} onChange={setTyped} />}
      <p className="flex justify-between font-heading text-2xl font-bold"><span>गिने</span><span className="tabular">{rupees(counted)}</span></p>
    </>
  )
  if (!s || !all) return <ScreenHeader title="गल्ले का हिसाब" back={{ name: 'home' }} />
  return (
    <div>
      <ScreenHeader title="गल्ले का हिसाब" back={{ name: 'home' }} />
      <Page>
        <section className="rounded-3xl bg-primary p-5 text-primary-foreground"><p className="opacity-90">गल्ले में अभी होने चाहिए</p><p className="font-heading text-5xl font-extrabold tabular">{rupees(expected)}</p></section>
        {s.unsent > 0 && <Note>{s.unsent} काम भेजना बाकी है। गल्ला बंद करने से पहले इंटरनेट चालू करें। <button type="button" className="underline" onClick={() => void sync()}>अभी भेजें</button></Note>}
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
        {session?.closedAt && <Note>आज का गल्ला बंद हो चुका है।</Note>}
        {can('cash.approve') && shop && shop.reviews.length > 0 && <Card title="फर्क, जिसे मालिक को देखना है">{shop.reviews.map((r) => <Row key={r.id} title={`${rupees(Math.abs(r.paise))} ${r.paise < 0 ? 'कम' : 'ज़्यादा'}`} sub={`${dateHi(r.day)} · ${r.note ?? ''}`} right={<span className="text-base">देखें</span>} tone="bad" onClick={() => setReview(r.id)} />)}</Card>}
        {can('account.manage') && <BigButton variant="outline" onClick={() => go({ name: 'accounts' })}>बैंक, वॉलेट, पैसे इधर-उधर</BigButton>}
        <h2 className="font-heading text-xl font-bold">पिछले दिन</h2>
        {all.filter((x) => x.closedAt).map((x) => <Row key={x.uuid} title={dateHi(x.day)} sub={x.note} right={rupees(x.countedPaise ?? 0)} rightSub={x.differencePaise ? `${rupees(Math.abs(x.differencePaise))} ${x.differencePaise < 0 ? 'कम' : 'ज़्यादा'}` : 'बराबर'} tone={x.differencePaise ? 'bad' : undefined} onClick={can('cash.approve') && x === all.find((y) => y.closedAt) ? () => setReopen(x.uuid) : undefined} />)}
        {!all.some((x) => x.closedAt) && <Empty>अभी कोई दिन बंद नहीं हुआ</Empty>}
      </Page>
      <Confirm open={review !== null} onClose={() => setReview(null)} title="फर्क मान लें?" yes="हाँ, हिसाब में डालें" onYes={() => post('cash.approve', { id: review! })}><p className="text-lg">कम पैसे दुकान का नुकसान और ज़्यादा पैसे दूसरी आमदनी में लिखे जाएँगे।</p></Confirm>
      <Confirm open={!!reopen} onClose={() => setReopen(null)} title="गल्ला दोबारा खोलें?" reason yes="हाँ, खोलें" onYes={(reason) => post('cash.reopen', { sessionUuid: reopen!, reason })}><p className="text-lg">गिनती गलत हो गई हो तो ही खोलें। यह लिखा रहेगा कि किसने खोला।</p></Confirm>
    </div>
  )
}
