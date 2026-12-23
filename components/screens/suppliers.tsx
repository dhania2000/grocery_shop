'use client'

import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Supplier } from '@/lib/db'
import { paySupplier, saveSupplier, type Method } from '@/lib/actions'
import { rupees, timeHi, toPaise } from '@/lib/money'
import { search } from '@/lib/search'
import { Empty, METHOD, MethodPicker, Mobile, More, Page, Row, Rs, SearchBox, Text, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { BigButton, Numpad, ScreenHeader, Sheet } from '../shared'

export function SuppliersScreen({ id }: { id?: string }) {
  const { go } = useNav()
  const list = useLiveQuery(() => db.suppliers.toArray().then((l) => l.sort((a, b) => b.balancePaise - a.balancePaise)), [])
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const shown = useMemo(() => search(list ?? [], q, (s) => [s.name, s.contact, s.mobile, s.village]), [list, q])
  const one = list?.find((s) => s.uuid === id)
  if (one) return <Detail s={one} />
  return (
    <div>
      <ScreenHeader title="सप्लायर खाते" back={{ name: 'home' }} />
      <Page>
        <SearchBox value={q} onChange={setQ} placeholder="सप्लायर का नाम" />
        <p className="font-heading text-2xl font-bold">कुल देना बाकी: {rupees((list ?? []).reduce((s, x) => s + Math.max(0, x.balancePaise), 0))}</p>
        <BigButton variant="outline" onClick={() => setAdding(true)}>+ नया सप्लायर</BigButton>
        <More list={shown}>{(s) => <Row key={s.uuid} title={s.name} sub={[s.village, s.mobile].filter(Boolean).join(' · ')} right={rupees(Math.abs(s.balancePaise))} rightSub={s.balancePaise > 0 ? 'देना है' : s.balancePaise < 0 ? 'एडवांस दिया' : 'साफ'} tone={s.balancePaise > 0 ? 'bad' : 'good'} onClick={() => go({ name: 'suppliers', id: s.uuid })} />}</More>
        {list && !shown.length && <Empty>कोई सप्लायर नहीं मिला</Empty>}
      </Page>
      <Sheet open={adding} onClose={() => setAdding(false)} title="नया सप्लायर">{adding && <SupplierForm name={q} onDone={() => setAdding(false)} />}</Sheet>
    </div>
  )
}

function Detail({ s }: { s: Supplier }) {
  const { can } = useMe()
  const { go } = useNav()
  const ledger = useLiveQuery(() => db.supplierLedger.where('supplierUuid').equals(s.uuid).toArray().then((l) => l.sort((a, b) => b.createdAt - a.createdAt)), [s.uuid])
  const [view, setView] = useState<'pay' | 'edit' | null>(null)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<Method>({ method: 'cash' })
  const [note, setNote] = useState('')
  const [busy, run] = useRun()
  return (
    <div>
      <ScreenHeader title={s.name} back={{ name: 'suppliers' }} />
      <Page>
        <section className="rounded-3xl bg-card p-5 shadow-sm"><p className="text-muted-foreground">{s.balancePaise < 0 ? 'एडवांस दिया हुआ' : 'देना बाकी'}</p><p className="font-heading text-4xl font-extrabold tabular">{rupees(Math.abs(s.balancePaise))}</p><p className="text-muted-foreground">{[s.contact, s.mobile, s.village].filter(Boolean).join(' · ')}</p></section>
        <div className="grid grid-cols-2 gap-3">
          {can('supplier.pay') && <BigButton onClick={() => setView('pay')}>पैसे दें</BigButton>}
          {can('purchase.manage') && <BigButton variant="accent" onClick={() => go({ name: 'purchase' })}>माल खरीदें</BigButton>}
          <BigButton variant="outline" onClick={() => setView('edit')}>जानकारी बदलें</BigButton>
          {can('supplier.pay') && <BigButton variant="outline" onClick={() => go({ name: 'reports', key: 'supplier_statement', uuid: s.uuid })}>पूरा हिसाब</BigButton>}
        </div>
        <More list={ledger ?? []}>{(l) => <Row key={l.uuid} title={l.note ?? (l.kind === 'purchase' ? 'माल खरीदा' : 'पैसे दिए')} sub={`${timeHi(l.createdAt)}${l.method ? ` · ${METHOD[l.method] ?? l.method}` : ''}`} right={`${l.kind === 'purchase' ? '+' : '−'}${rupees(l.amountPaise)}`} rightSub={`बाकी ${rupees(l.balanceAfterPaise)}`} tone={l.kind === 'purchase' ? 'bad' : 'good'} />}</More>
      </Page>
      <Sheet open={view === 'pay'} onClose={() => setView(null)} title="पैसे दें">
        <div className="flex flex-col gap-4">
          <Numpad label="कितने दिए" value={amount} onChange={setAmount} />
          {s.balancePaise > 0 && <BigButton variant="outline" onClick={() => setAmount(String(s.balancePaise / 100))}>पूरा बाकी: {rupees(s.balancePaise)}</BigButton>}
          <MethodPicker value={method} onChange={setMethod} only={['cash', 'upi', 'bank']} />
          <Text label="नोट" value={note} onChange={setNote} />
          <BigButton disabled={busy || toPaise(amount) <= 0} onClick={async () => { if (await run(() => paySupplier(s.uuid, { ...method, paise: toPaise(amount) }, note), 'सेव हो गया')) { setView(null); setAmount('') } }}>{rupees(toPaise(amount))} दिए</BigButton>
        </div>
      </Sheet>
      <Sheet open={view === 'edit'} onClose={() => setView(null)} title="सप्लायर की जानकारी">{view === 'edit' && <SupplierForm s={s} onDone={() => setView(null)} />}</Sheet>
    </div>
  )
}

export function SupplierForm({ s, name = '', onDone }: { s?: Supplier; name?: string; onDone: (id: string) => void }) {
  const [f, setF] = useState({ name: s?.name ?? name, contact: s?.contact ?? '', mobile: s?.mobile ?? '', village: s?.village ?? '', gstin: s?.gstin ?? '', terms: s?.termsDays ? String(s.termsDays) : '' })
  const [opening, setOpening] = useState('')
  const [busy, run] = useRun()
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v })
  return (
    <div className="flex flex-col gap-4">
      <Text label="सप्लायर / दुकान का नाम" value={f.name} onChange={set('name')} mic />
      <Mobile value={f.mobile} onChange={set('mobile')} />
      <Text label="पता / शहर" value={f.village} onChange={set('village')} mic />
      <Text label="किससे बात करें" value={f.contact} onChange={set('contact')} />
      <Text label="कितने दिन में पैसे देने हैं" inputMode="numeric" value={f.terms} onChange={(v) => set('terms')(v.replace(/\D/g, '').slice(0, 3))} />
      <Text label="GSTIN (हो तो)" value={f.gstin} onChange={(v) => set('gstin')(v.toUpperCase().slice(0, 15))} />
      {!s && <Rs label="पुराना बाकी (हो तो)" value={opening} onChange={setOpening} />}
      <BigButton disabled={busy || !f.name.trim()} onClick={() => void run(async () => onDone(await saveSupplier({ uuid: s?.uuid, ...f, termsDays: Number(f.terms) || 0, openingPaise: toPaise(opening) })), 'सेव हो गया')}>सेव करें</BigButton>
    </div>
  )
}
