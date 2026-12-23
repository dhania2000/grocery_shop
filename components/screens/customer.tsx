'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { MessageCircle, Phone, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { istDate } from '@/lib/core'
import { db, type Customer, type LedgerEntry } from '@/lib/db'
import { addCredit, receivePayment, saveCustomer, type Method } from '@/lib/actions'
import { dateHi, fromPaise, priceUnit, rupees, timeHi, toPaise } from '@/lib/money'
import { post, serverUuid, useShop } from '@/lib/sync'
import { Card, Check, Chips, Confirm, CustomerPicker, Empty, METHOD, MethodPicker, Mobile, More, Note, Page, PhotoButton, Pic, ProductPicker, Row, Rs, Text, useRun } from '../kit'
import { useMe } from '../me'
import { dueMessage } from '@/lib/due-message'
import { useNav } from '../nav'
import { RemoveButton } from '../remove'
import { openWhatsApp } from '../pos/receipt'
import { BigButton, Field, Numpad, ScreenHeader, Sheet, inputClass } from '../shared'
import { SaleDetail } from './sales'

const TYPE: Record<string, string> = { opening: 'पुराना बाकी', credit_sale: 'सामान लिया', quick_credit: 'उधार', service_credit: 'ऑनलाइन काम', payment: 'पैसे मिले', advance: 'जमा', sale_return: 'माल वापस', adjustment: 'सुधार', write_off: 'माफ किया', reversal: 'रद्द', transfer: 'खाता बदला' }
type View = 'credit' | 'payment' | 'edit' | 'more' | 'adjust' | 'merge' | 'price' | 'monthly' | 'due' | null

export function CustomerScreen({ id, intent }: { id: string; intent?: 'credit' | 'payment' }) {
  const c = useLiveQuery(async () => (await db.customers.get(id)) ?? null, [id])
  const ledger = useLiveQuery(() => db.ledger.where('customerUuid').equals(id).toArray().then((l) => l.sort((a, b) => b.createdAt - a.createdAt)), [id])
  const { can } = useMe()
  const { go } = useNav()
  const shop = useShop()
  const [view, setView] = useState<View>(intent ?? null)
  const [sale, setSale] = useState<string | null>(null)
  const [entry, setEntry] = useState<LedgerEntry | null>(null)
  if (c === undefined) return null
  if (c === null) return <div><ScreenHeader title="ग्राहक" back={{ name: 'khata' }} /><Page><Empty>यह ग्राहक नहीं मिला</Empty></Page></div>

  const remind = () => {
    if (!c.mobile) return toast.error('इस ग्राहक का मोबाइल नंबर नहीं है')
    if (!c.consent) return toast.error('पहले "बदलें" में जाकर WhatsApp की अनुमति चालू करें')
    openWhatsApp(dueMessage({ name: c.name, shop: shop?.shop.nameHi || shop?.shop.name || 'अपनी दुकान', due: c.balancePaise, upi: shop?.settings.upi_id }), c.mobile, { customerUuid: c.uuid, template: 'due_reminder' })
  }
  return (
    <div>
      <ScreenHeader title={c.name} back={{ name: 'khata' }} />
      <Page>
        <section className="flex items-center gap-4 rounded-3xl bg-card p-4 shadow-sm">
          <Pic src={c.photo} alt={c.name} className="size-20" />
          <div className="flex-1">
            <p className="text-muted-foreground">{c.balancePaise < 0 ? 'ग्राहक का जमा पैसा' : 'कुल बाकी'}</p>
            <p className={`font-heading text-4xl font-extrabold tabular ${c.balancePaise > 0 ? 'text-destructive' : 'text-primary'}`}>{rupees(Math.abs(c.balancePaise))}</p>
            {(c.tempPaise !== 0 && c.monthlyPaise !== 0) && <p>छोटा उधार {rupees(c.tempPaise)} · महीने का {rupees(c.monthlyPaise)}</p>}
            <p className="text-sm text-muted-foreground">{[c.type === 'monthly' ? 'महीने का खाता' : 'छोटा उधार', c.village, c.mobile].filter(Boolean).join(' · ')}</p>
          </div>
        </section>
        <div className="grid grid-cols-2 gap-3">
          {can('credit.create') && <BigButton variant="danger" onClick={() => setView('credit')}>उधार लिखें</BigButton>}
          {can('credit.collect') && <BigButton onClick={() => setView('payment')}>पैसे मिले</BigButton>}
          {c.mobile && <a href={`tel:+91${c.mobile}`} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 bg-card font-heading text-lg font-bold"><Phone className="size-5" aria-hidden="true" />फ़ोन</a>}
          {c.balancePaise > 0 && <BigButton variant="outline" onClick={remind}><MessageCircle className="size-5" aria-hidden="true" />याद दिलाएँ</BigButton>}
        </div>
        {can('customer.manage') && <BigButton variant="outline" onClick={() => setView('more')}>खाते के दूसरे काम</BigButton>}
        <h2 className="font-heading text-xl font-bold">लेन-देन</h2>
        <More list={ledger ?? []}>{(l) => <Row key={l.uuid} title={<>{TYPE[l.txnType] ?? l.txnType}{l.undone && ' (रद्द)'}</>} sub={<>{timeHi(l.createdAt)}{l.note && ` · ${l.note}`}{l.method && ` · ${METHOD[l.method] ?? l.method}`}{l.dueDate && l.openPaise > 0 && ` · ${dateHi(l.dueDate)} तक`}{l.khata !== (c.type === 'monthly' ? 'monthly' : 'temporary') && ` · ${l.khata === 'monthly' ? 'महीने का' : 'छोटा उधार'}`}</>} right={`${l.kind === 'credit' ? '+' : '−'}${rupees(l.amountPaise)}`} rightSub={`बाकी ${rupees(l.balanceAfterPaise)}`} tone={l.kind === 'credit' ? 'bad' : 'good'} onClick={l.saleUuid ? () => setSale(l.saleUuid!) : can('credit.write_off') && !l.undone && (l.txnType === 'quick_credit' || l.txnType === 'payment') ? () => setEntry(l) : undefined} />}</More>
        {ledger && !ledger.length && <Empty>अभी कोई लेन-देन नहीं</Empty>}
      </Page>

      <Sheet open={view === 'credit'} onClose={() => setView(null)} title="उधार लिखें">{view === 'credit' && <Credit c={c} onDone={() => setView(null)} />}</Sheet>
      <Sheet open={view === 'payment'} onClose={() => setView(null)} title="पैसे मिले">{view === 'payment' && <Payment c={c} ledger={ledger ?? []} onDone={() => setView(null)} />}</Sheet>
      <Sheet open={view === 'edit'} onClose={() => setView(null)} title="ग्राहक की जानकारी">{view === 'edit' && <CustomerForm customer={c} onDone={() => setView(null)} />}</Sheet>
      <Sheet open={view === 'more'} onClose={() => setView(null)} title="खाते के दूसरे काम">
        <div className="flex flex-col gap-3">
          <BigButton variant="outline" onClick={() => setView('edit')}>जानकारी बदलें</BigButton>
          <BigButton variant="outline" onClick={() => go({ name: 'reports', key: 'customer_statement', uuid: c.uuid })}>पूरा हिसाब (स्टेटमेंट)</BigButton>
          {can('credit.create') && c.tempPaise !== 0 && <BigButton variant="outline" onClick={() => setView('monthly')}>उधार महीने के खाते में डालें</BigButton>}
          {can('sale.price_override') && <BigButton variant="outline" onClick={() => setView('price')}>इस ग्राहक का खास भाव</BigButton>}
          {can('credit.write_off') && <><BigButton variant="outline" onClick={() => setView('adjust')}>उधार माफ या सुधार</BigButton><BigButton variant="outline" onClick={() => setView('merge')}>दो खाते मिलाएँ</BigButton></>}
          {c.balancePaise || c.tempPaise || c.monthlyPaise ? <BigButton variant="outline" className="text-destructive" onClick={() => setView('due')}><Trash2 className="size-6" aria-hidden="true" />ग्राहक हटाएँ</BigButton>
            : <RemoveButton label="ग्राहक हटाएँ" title={`${c.name} को हटाएँ?`} onYes={() => post('customer.delete', { uuid: c.uuid })} onDone={() => go({ name: 'khata' })}><p className="text-lg">ग्राहक खाते की सूची से हट जाएगा। पुराने बिल और हिसाब वैसे ही रहेंगे। बाद में सेटिंग की "हटाई हुई चीज़ें" से वापस ला सकते हैं।</p></RemoveButton>}
        </div>
      </Sheet>
      <Sheet open={view === 'due'} onClose={() => setView(null)} title="पहले हिसाब शून्य करें">
        <div className="flex flex-col gap-3">
          <Note bad>{c.balancePaise > 0 ? `${c.name} से ${rupees(c.balancePaise)} लेना बाकी है।` : c.balancePaise < 0 ? `${c.name} का ${rupees(-c.balancePaise)} आपके पास जमा है।` : 'दोनों खातों का हिसाब बराबर नहीं है।'} इसलिए अभी नहीं हटा सकते।</Note>
          {c.balancePaise > 0 && can('credit.collect') && <BigButton onClick={() => setView('payment')}>पैसे मिल गए</BigButton>}
          {can('credit.write_off') && <BigButton variant="outline" onClick={() => setView('adjust')}>उधार माफ या सुधार</BigButton>}
        </div>
      </Sheet>
      <Confirm open={!!entry} onClose={() => setEntry(null)} title="यह एंट्री हटाएँ?" danger reason yes="हाँ, हटाएँ" onYes={async (reason) => post('credit.reverse', { entryUuid: await serverUuid('ledger', entry!), reason })}><p className="text-lg">{entry && `${TYPE[entry.txnType] ?? entry.txnType} · ${rupees(entry.amountPaise)} · ${timeHi(entry.createdAt)}`}</p><p className="text-lg">बाकी और गल्ले से इसका असर हट जाएगा। एंट्री "रद्द" लिखकर दिखती रहेगी।</p></Confirm>
      <Confirm open={view === 'monthly'} onClose={() => setView(null)} title="महीने के खाते में डालें?" yes="हाँ, डालें" onYes={() => post('credit.to_monthly', { customerUuid: c.uuid })}><p className="text-lg">{rupees(c.tempPaise)} छोटे उधार से महीने के खाते में चला जाएगा। कुल बाकी वही रहेगा।</p></Confirm>
      <Sheet open={view === 'adjust'} onClose={() => setView(null)} title="उधार माफ या सुधार">{view === 'adjust' && <Adjust c={c} onDone={() => setView(null)} />}</Sheet>
      <Sheet open={view === 'merge'} onClose={() => setView(null)} title="किस खाते में मिलाएँ?">{view === 'merge' && <Merge c={c} onDone={(to) => { setView(null); go({ name: 'customer', id: to }) }} />}</Sheet>
      <Sheet open={view === 'price'} onClose={() => setView(null)} title="खास भाव">{view === 'price' && <Prices c={c} />}</Sheet>
      <Sheet open={!!sale} onClose={() => setSale(null)} title="बिल">{sale && <SaleDetail id={sale} />}</Sheet>
    </div>
  )
}

function Credit({ c, onDone }: { c: Customer; onDone: () => void }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [due, setDue] = useState('')
  const [busy, run] = useRun()
  const p = toPaise(amount)
  return (
    <div className="flex flex-col gap-4">
      <Numpad label={`${c.name} को कितना उधार?`} value={amount} onChange={setAmount} />
      {c.balancePaise + p > c.creditLimitPaise && p > 0 && <p className="rounded-xl bg-destructive/10 p-3 font-semibold text-destructive">उधार की सीमा {rupees(c.creditLimitPaise)} पार हो रही है</p>}
      <Text label="क्या लिया (ज़रूरी नहीं)" value={note} onChange={setNote} mic />
      <Field label="कब तक देंगे (ज़रूरी नहीं)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} /></Field>
      <p className="text-sm text-muted-foreground">इससे दुकान का स्टॉक नहीं घटता। स्टॉक घटाने के लिए "सामान बेचें" से उधार बिल बनाएँ।</p>
      <BigButton variant="danger" disabled={busy || p <= 0} onClick={async () => { if (await run(() => addCredit(c.uuid, p, note, due), `${c.name}: ${rupees(p)} उधार लिखा`)) onDone() }}>{rupees(p)} उधार लिखें</BigButton>
    </div>
  )
}

function Payment({ c, ledger, onDone }: { c: Customer; ledger: LedgerEntry[]; onDone: () => void }) {
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<Method>({ method: 'cash' })
  const [khata, setKhata] = useState<'auto' | 'temporary' | 'monthly'>('auto')
  const [choose, setChoose] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [busy, run] = useRun()
  const open = ledger.filter((l) => l.openPaise > 0).sort((a, b) => a.createdAt - b.createdAt)
  const p = toPaise(amount)
  return (
    <div className="flex flex-col gap-4">
      <Numpad label={`${c.name} ने कितने दिए?`} value={amount} onChange={setAmount} />
      {c.balancePaise > 0 && <BigButton variant="outline" onClick={() => setAmount(String(c.balancePaise / 100))}>पूरा बाकी: {rupees(c.balancePaise)}</BigButton>}
      <MethodPicker value={method} onChange={setMethod} only={['cash', 'upi', 'bank']} />
      {c.tempPaise > 0 && c.monthlyPaise > 0 && <Chips label="किस खाते में" options={[['auto', 'पुराना पहले'], ['temporary', 'छोटा उधार'], ['monthly', 'महीने का']]} value={khata} onChange={setKhata} />}
      {open.length > 1 && <Check label="कौन से बिल के पैसे हैं, चुनें" checked={choose} onChange={(v) => { setChoose(v); setPicked([]) }} />}
      {choose && open.map((l) => <Check key={l.uuid} label={`${timeHi(l.createdAt)} · ${rupees(l.openPaise)} ${l.note ?? ''}`} checked={picked.includes(l.uuid)} onChange={(v) => setPicked(v ? [...picked, l.uuid] : picked.filter((x) => x !== l.uuid))} />)}
      {p > Math.max(0, c.balancePaise) && p > 0 && <p className="rounded-xl bg-accent/25 p-3 font-semibold">{rupees(p - Math.max(0, c.balancePaise))} ग्राहक के नाम जमा रहेगा</p>}
      <BigButton disabled={busy || p <= 0} onClick={async () => { if (await run(() => receivePayment(c.uuid, { ...method, paise: p }, { ...(khata === 'auto' ? {} : { khata }), entryUuids: picked }), `${c.name} से ${rupees(p)} मिले`)) onDone() }}>{rupees(p)} मिले</BigButton>
    </div>
  )
}

export function CustomerForm({ customer, name = '', onDone }: { customer?: Customer; name?: string; onDone: (id: string) => void }) {
  const [f, setF] = useState({ name: customer?.name ?? name, nickname: customer?.nickname ?? '', mobile: customer?.mobile ?? '', village: customer?.village ?? '', address: customer?.address ?? '', notes: customer?.notes ?? '', type: customer?.type ?? ('udhar' as const) as Customer['type'], photo: customer?.photo, reminder: customer?.reminder ?? true, consent: customer?.consent ?? false })
  const [limit, setLimit] = useState(customer ? fromPaise(customer.creditLimitPaise) : '')
  const [opening, setOpening] = useState('')
  const [day, setDay] = useState(customer?.billingDay ? String(customer.billingDay) : '')
  const [busy, run] = useRun()
  const set = (k: keyof typeof f) => (v: any) => setF((x) => ({ ...x, [k]: v }))
  return (
    <div className="flex flex-col gap-4">
      <Text label="नाम" value={f.name} onChange={set('name')} mic />
      <Mobile value={f.mobile} onChange={set('mobile')} />
      <Chips label="खाता कैसा" options={[['udhar', 'छोटा उधार'], ['monthly', 'महीने का खाता']]} value={f.type} onChange={set('type')} />
      {f.type === 'monthly' && <Text label="महीने की किस तारीख को हिसाब (1–31)" inputMode="numeric" value={day} onChange={(v) => setDay(v.replace(/\D/g, '').slice(0, 2))} />}
      {!customer && <Rs label="पुराना बाकी (हो तो)" value={opening} onChange={setOpening} />}
      <details className="rounded-2xl border-2 p-3">
        <summary className="min-h-10 cursor-pointer text-lg font-semibold">और जानकारी</summary>
        <div className="mt-3 flex flex-col gap-4">
          <Text label="घर का नाम / पहचान" value={f.nickname} onChange={set('nickname')} mic />
          <Text label="गाँव / मोहल्ला" value={f.village} onChange={set('village')} mic />
          <Text label="पता" value={f.address} onChange={set('address')} />
          <Rs label="उधार की सीमा" value={limit} onChange={setLimit} placeholder="2000" />
          <div className="flex items-center gap-3"><Pic key={f.photo} src={f.photo} alt={f.name || '?'} className="size-16" /><PhotoButton kind="customer" label={f.photo ? 'फोटो बदलें' : 'फोटो लगाएँ'} onDone={(x) => set('photo')(x.url)} /></div>
          <Text label="नोट" value={f.notes} onChange={set('notes')} area />
          <Check label="बाकी की याद दिलाएँ" checked={f.reminder} onChange={set('reminder')} />
          <Check label="WhatsApp भेजने की अनुमति ली है" checked={f.consent} onChange={set('consent')} />
        </div>
      </details>
      <BigButton disabled={busy || !f.name.trim()} onClick={() => void run(async () => { const id = await saveCustomer({ ...f, uuid: customer?.uuid, billingDay: Math.min(31, Number(day)) || null, creditLimitPaise: limit === '' ? undefined : toPaise(limit), openingPaise: toPaise(opening) }); onDone(id) }, 'सेव हो गया')}>सेव करें</BigButton>
    </div>
  )
}

function Adjust({ c, onDone }: { c: Customer; onDone: () => void }) {
  const [kind, setKind] = useState<'write_off' | 'increase' | 'decrease'>('write_off')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [busy, run] = useRun()
  return (
    <div className="flex flex-col gap-4">
      <Chips label="क्या करना है" options={[['write_off', 'माफ करें'], ['decrease', 'बाकी घटाएँ'], ['increase', 'बाकी बढ़ाएँ']]} value={kind} onChange={setKind} />
      <Rs label="रकम" value={amount} onChange={setAmount} />
      <Text label="कारण (ज़रूरी)" value={reason} onChange={setReason} mic />
      <BigButton variant="danger" disabled={busy || toPaise(amount) <= 0 || reason.trim().length < 3} onClick={async () => { if (await run(() => post('credit.adjust', { customerUuid: c.uuid, kind, paise: toPaise(amount), reason }), 'सेव हो गया')) onDone() }}>सेव करें</BigButton>
    </div>
  )
}
function Merge({ c, onDone }: { c: Customer; onDone: (id: string) => void }) {
  const [to, setTo] = useState<Customer | null>(null)
  return <><CustomerPicker allowNew={false} onPick={(x) => (x.uuid === c.uuid ? toast.error('यह वही खाता है') : setTo(x))} /><Confirm open={!!to} onClose={() => setTo(null)} title="खाते मिलाएँ?" danger reason yes="हाँ, मिलाएँ" onYes={async (reason) => { await post('customer.merge', { fromUuid: c.uuid, intoUuid: to!.uuid, reason }); onDone(to!.uuid) }}><p className="text-lg"><strong>{c.name}</strong> का सारा हिसाब <strong>{to?.name}</strong> में चला जाएगा। यह वापस नहीं हो सकता।</p></Confirm></>
}
function Prices({ c }: { c: Customer }) {
  const products = useLiveQuery(() => db.products.toArray(), [])
  const [pick, setPick] = useState<string | null>(null)
  const [price, setPrice] = useState('')
  const [busy, run] = useRun()
  const p = products?.find((x) => x.uuid === pick)
  if (!p) return <div className="flex flex-col gap-4">{Object.entries(c.prices).map(([u, v]) => { const x = products?.find((y) => y.uuid === u); return x && <Row key={u} title={x.nameHi} sub={`सबके लिए ${rupees(x.pricePaise)}`} right={rupees(v)} onClick={() => { setPick(u); setPrice(fromPaise(v)) }} /> })}<ProductPicker onPick={(x) => { setPick(x.uuid); setPrice(fromPaise(c.prices[x.uuid] ?? x.pricePaise)) }} /></div>
  const save = (v: number | null) => run(async () => { await post('customer.price', { customerUuid: c.uuid, productUuid: p.uuid, pricePaise: v }); setPick(null) }, 'सेव हो गया')
  return <Card title={p.nameHi}><Rs label={`${c.name} के लिए भाव / ${priceUnit(p)}`} value={price} onChange={setPrice} /><BigButton disabled={busy || toPaise(price) <= 0} onClick={() => void save(toPaise(price))}>सेव करें</BigButton>{c.prices[p.uuid] && <BigButton variant="outline" disabled={busy} onClick={() => void save(null)}>खास भाव हटाएँ</BigButton>}<BigButton variant="outline" onClick={() => setPick(null)}>वापस</BigButton></Card>
}
export const todayStr = () => istDate(Date.now())
