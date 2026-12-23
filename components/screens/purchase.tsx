'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Trash2 } from 'lucide-react'
import { unitsPer } from '@/lib/core'
import { db, type Product, type Purchase } from '@/lib/db'
import { fillProducts, recordPurchase, type Method, type PurchaseInput, type Tender } from '@/lib/actions'
import { dateHi, priceUnit, qtyLabel, rupees, timeHi, toPaise } from '@/lib/money'
import { post, useShop } from '@/lib/sync'
import { Card, Chips, Confirm, Empty, METHOD, MethodPicker, More, Note, Page, PhotoButton, Row, Rs, Select, TenderEditor, Text, useProducts, useRun } from '../kit'
import { AnyProductPicker } from '../library/picker'
import { useMe } from '../me'
import { useNav } from '../nav'
import { BigButton, Field, ScreenHeader, Sheet, inputClass } from '../shared'
import { SupplierForm } from './suppliers'

export function PurchaseScreen() {
  const [tab, setTab] = useState<'new' | 'old' | 'order'>('new')
  const [order, setOrder] = useState<Order | undefined>()
  return (
    <div>
      <ScreenHeader title="माल खरीदें" back={{ name: 'home' }} />
      <Page>
        <Chips label="खरीद" options={[['new', 'नई पर्ची'], ['old', 'पुरानी खरीद'], ['order', 'ऑर्डर']]} value={tab} onChange={(t) => { setTab(t); setOrder(undefined) }} />
        {tab === 'new' && <New key={order?.uuid ?? 'new'} order={order} onDone={() => setTab('old')} />}
        {tab === 'old' && <Old />}
        {tab === 'order' && <Orders onReceive={(o) => { setOrder(o); setTab('new') }} />}
      </Page>
    </div>
  )
}
type Order = NonNullable<ReturnType<typeof useShop>>['orders'][number]
const useSuppliers = () => useLiveQuery(() => db.suppliers.toArray().then((l) => l.sort((a, b) => a.name.localeCompare(b.name, 'hi'))), [])

function New({ order, onDone }: { order?: Order; onDone: () => void }) {
  const suppliers = useSuppliers()
  const products = useProducts(true)
  const { go } = useNav()
  const [supplier, setSupplier] = useState(order?.supplierUuid ?? '')
  const [lines, setLines] = useState<PurchaseInput[]>([])
  const [item, setItem] = useState<Product | null>(null)
  const [open, setOpen] = useState<'pick' | 'supplier' | null>(null)
  const [freight, setFreight] = useState('')
  const [discount, setDiscount] = useState('')
  const [invoice, setInvoice] = useState('')
  const [due, setDue] = useState('')
  const [bill, setBill] = useState<{ id: number; url: string } | null>(null)
  const [pay, setPay] = useState<Tender[]>([])
  const [busy, run] = useRun()
  const goods = lines.reduce((s, l) => s + l.linePaise, 0)
  const total = goods + toPaise(freight) - toPaise(discount)
  const left = total - pay.reduce((s, p) => s + p.paise, 0)
  const waiting = order?.items.filter((i) => !lines.some((l) => l.productUuid === i.productUuid)) ?? []
  return (
    <>
      <div className="flex items-end gap-2"><div className="flex-1"><Select label="किससे खरीदा" value={supplier} onChange={setSupplier}><option value="">बाज़ार से (पूरा नकद/UPI)</option>{suppliers?.map((s) => <option key={s.uuid} value={s.uuid}>{s.name}</option>)}</Select></div><BigButton variant="outline" onClick={() => setOpen('supplier')}>+ नया</BigButton></div>
      {waiting.length > 0 && <Card title="ऑर्डर में मंगाया था">{waiting.map((i) => <Row key={i.productUuid} title={i.name} sub="आया तो दबाएँ" right={qtyLabel({ mode: i.mode as Product['mode'] }, i.qtyBase)} onClick={() => setItem(products?.find((p) => p.uuid === i.productUuid) ?? null)} />)}</Card>}
      {lines.map((l, n) => <div key={n} className="flex items-center gap-2"><div className="flex-1"><Row title={l.name} sub={`${l.qtyLabel}${l.freeQtyBase ? ' + मुफ्त' : ''}${l.expiryDate ? ` · ${dateHi(l.expiryDate)} तक` : ''}`} right={rupees(l.linePaise)} /></div><button type="button" aria-label={`${l.name} हटाएँ`} onClick={() => setLines(lines.filter((_, i) => i !== n))} className="flex size-14 items-center justify-center rounded-2xl bg-muted"><Trash2 className="size-6" aria-hidden="true" /></button></div>)}
      <BigButton variant="accent" onClick={() => setOpen('pick')}>+ सामान जोड़ें</BigButton>
      {lines.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3"><Rs label="गाड़ी भाड़ा" value={freight} onChange={setFreight} /><Rs label="छूट मिली" value={discount} onChange={setDiscount} /></div>
          <p className="flex justify-between font-heading text-3xl font-bold"><span>कुल</span><span className="tabular">{rupees(total)}</span></p>
          <Card title="अभी कितने दिए"><TenderEditor value={pay} onChange={setPay} total={total} />{left > 0 && <p className="font-semibold text-destructive">{rupees(left)} बाकी रहेगा</p>}</Card>
          {left > 0 && supplier && <Field label="बाकी कब तक देना है"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} /></Field>}
          <Text lang="en" label="सप्लायर का बिल नंबर" value={invoice} onChange={setInvoice} />
          <div className="flex items-center gap-3"><PhotoButton kind="bill" pdf onDone={setBill} label={bill ? 'बिल जुड़ गया' : 'बिल की फोटो'} /></div>
          <BigButton disabled={busy || left < 0 || (left > 0 && !supplier)} onClick={async () => { if (await run(() => recordPurchase({ supplierUuid: supplier || undefined, lines, discountPaise: toPaise(discount), freightPaise: toPaise(freight), payments: pay, invoiceNo: invoice, dueDate: due, attachmentId: bill?.id, orderUuid: order?.uuid }), 'माल चढ़ गया')) onDone() }}>माल चढ़ाएँ</BigButton>
          {left > 0 && !supplier && <Note bad>बाकी रखना है तो सप्लायर चुनें</Note>}
        </>
      )}
      <Sheet open={open === 'pick'} onClose={() => setOpen(null)} title="कौन सा सामान आया"><AnyProductPicker onPick={(p) => { setItem(p); setOpen(null) }} /><BigButton className="mt-3 w-full" variant="outline" onClick={() => go({ name: 'product' })}>सूची में नहीं है? नया जोड़ें</BigButton></Sheet>
      <Sheet open={open === 'supplier'} onClose={() => setOpen(null)} title="नया सप्लायर">{open === 'supplier' && <SupplierForm onDone={(id) => { setSupplier(id); setOpen(null) }} />}</Sheet>
      <Sheet open={!!item} onClose={() => setItem(null)} title={item?.nameHi ?? ''}>{item && <Line p={item} want={order?.items.find((i) => i.productUuid === item.uuid)?.qtyBase} onAdd={(l) => { setLines([...lines, l]); setItem(null) }} />}</Sheet>
    </>
  )
}

function Line({ p, want, onAdd }: { p: Product; want?: number; onAdd: (l: PurchaseInput) => void }) {
  const per = unitsPer(p.mode)
  const packs = !!(p.packQty && p.packLabel)
  const [by, setBy] = useState<'unit' | 'pack'>(packs && !want ? 'pack' : 'unit')
  const [qty, setQty] = useState(want ? String(want / per) : '')
  const [how, setHow] = useState<'total' | 'rate'>('total')
  const [money, setMoney] = useState('')
  const [free, setFree] = useState('')
  const [sell, setSell] = useState('')
  const { can } = useMe()
  const [busy, run] = useRun()
  const [batch, setBatch] = useState('')
  const [expiry, setExpiry] = useState('')
  const size = by === 'pack' ? p.packQty! : per
  const q = Math.round((Number(qty) || 0) * size * 1000) / 1000
  const line = how === 'total' ? toPaise(money) : Math.round(toPaise(money) * (Number(qty) || 0))
  const f = Math.round((Number(free) || 0) * size)
  const each = q + f > 0 ? Math.round((line * per) / (q + f)) : 0
  const num = (set: (s: string) => void) => (v: string) => set(v.replace(/[^\d.]/g, ''))
  const unit = by === 'pack' ? p.packLabel! : priceUnit(p)
  return (
    <div className="flex flex-col gap-4">
      {packs && <Chips label="कैसे गिनें" options={[['pack', `${p.packLabel} (${qtyLabel(p, p.packQty!)})`], ['unit', priceUnit(p)]]} value={by} onChange={setBy} />}
      <div className="grid grid-cols-2 gap-3"><Text label={`कितना आया (${unit})`} inputMode="decimal" value={qty} onChange={num(setQty)} /><Text label={`मुफ्त मिला (${unit})`} inputMode="decimal" value={free} onChange={num(setFree)} /></div>
      <Chips label="रकम" options={[['total', 'कुल रकम'], ['rate', `एक ${unit} का भाव`]]} value={how} onChange={setHow} />
      <Rs label={how === 'total' ? 'कुल कितने का' : `एक ${unit} का भाव`} value={money} onChange={setMoney} />
      {(p.trackExpiry || expiry) && <div className="grid grid-cols-2 gap-3"><Field label="आखिरी तारीख"><input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} className={inputClass} /></Field><Text lang="en" label="बैच नंबर" value={batch} onChange={setBatch} /></div>}
      {!p.trackExpiry && !expiry && <button type="button" onClick={() => setExpiry(new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10))} className="min-h-12 text-left font-semibold text-primary underline">आखिरी तारीख लिखें</button>}
      {each > 0 && <p className="text-lg">एक {priceUnit(p)} पड़ा: <strong>{rupees(each)}</strong>{p.pricePaise > 0 && `, बेचने का भाव ${rupees(p.pricePaise)}`}</p>}
      {p.pricePaise <= 0 && can('product.manage') && <Rs label={`बेचने का भाव (1 ${priceUnit(p)}), बाद में भी लिख सकते हैं`} value={sell} onChange={setSell} />}
      {each >= (p.pricePaise || toPaise(sell)) && each > 0 && (p.pricePaise > 0 || toPaise(sell) > 0) && <Note bad>खरीद बेचने के भाव के बराबर या ज़्यादा है, भाव बदलना पड़ेगा</Note>}
      <BigButton disabled={busy || q <= 0 || line <= 0} onClick={async () => { if (p.pricePaise <= 0 && toPaise(sell) > 0 && !(await run(() => fillProducts([{ uuid: p.uuid, pricePaise: toPaise(sell), stock: 0 }])))) return; onAdd({ productUuid: p.uuid, name: p.nameHi, qtyBase: q, qtyLabel: by === 'pack' ? `${qty} ${p.packLabel}` : qtyLabel(p, q), linePaise: line, freeQtyBase: f, batchNo: batch, expiryDate: expiry }) }}>जोड़ें · {rupees(line)}</BigButton>
    </div>
  )
}

function Old() {
  const list = useLiveQuery(() => db.purchases.orderBy('createdAt').reverse().toArray(), [])
  const names = new Map(useSuppliers()?.map((s) => [s.uuid, s.name]))
  const [open, setOpen] = useState<Purchase | null>(null)
  return (
    <>
      <More list={list ?? []}>{(p) => <Row key={p.uuid} title={names.get(p.supplierUuid ?? '') ?? 'बाज़ार से'} sub={`${p.purchaseNo ?? 'भेजना बाकी'} · ${timeHi(p.createdAt)} · ${p.items.length} सामान`} right={rupees(p.totalPaise)} rightSub={p.paidPaise < p.totalPaise ? `${rupees(p.totalPaise - p.paidPaise)} बाकी` : undefined} onClick={() => setOpen(p)} />}</More>
      {list && !list.length && <Empty>अभी कोई खरीद नहीं</Empty>}
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.purchaseNo ?? 'खरीद'}>{open && <Detail p={open} onDone={() => setOpen(null)} />}</Sheet>
    </>
  )
}
function Detail({ p, onDone }: { p: Purchase; onDone: () => void }) {
  const products = useProducts(true)
  const [ret, setRet] = useState<Purchase['items'][number] | null>(null)
  const [qty, setQty] = useState('')
  const [money, setMoney] = useState('')
  const [refund, setRefund] = useState<Method | { method: 'khata' }>(p.supplierUuid ? { method: 'khata' } : { method: 'cash' })
  const [reason, setReason] = useState('')
  const [busy, run] = useRun()
  const prod = products?.find((x) => x.uuid === ret?.productUuid)
  if (ret && prod) {
    const q = Math.round((Number(qty) || 0) * unitsPer(prod.mode))
    return (
      <div className="flex flex-col gap-4">
        <p className="font-heading text-xl font-bold">{ret.name} वापस करें</p>
        <Text label={`कितना (${priceUnit(prod)})`} inputMode="decimal" value={qty} onChange={(v) => { const c = v.replace(/[^\d.]/g, ''); setQty(c); setMoney(String(Math.round((ret.linePaise * (Number(c) || 0) * unitsPer(prod.mode)) / ret.qtyBase) / 100)) }} />
        <Rs label="कितने पैसे वापस" value={money} onChange={setMoney} />
        {p.supplierUuid && <BigButton variant={refund.method === 'khata' ? 'primary' : 'outline'} onClick={() => setRefund({ method: 'khata' })}>{METHOD.khata} घटाएँ</BigButton>}
        <MethodPicker only={['cash', 'upi', 'bank']} value={refund.method === 'khata' ? { method: 'bank', accountId: -1 } : refund} onChange={setRefund} />
        <Text label="कारण" value={reason} onChange={setReason} mic />
        <BigButton disabled={busy || q <= 0} onClick={async () => { if (await run(() => post('purchase.return', { purchaseUuid: p.uuid, productUuid: ret.productUuid, qtyBase: q, amountPaise: toPaise(money), refund, reason: reason || null }), 'वापसी सेव हो गई')) onDone() }}>वापसी सेव करें</BigButton>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground">{timeHi(p.createdAt)}{p.invoiceNo && ` · बिल ${p.invoiceNo}`}{p.dueDate && ` · ${dateHi(p.dueDate)} तक देना है`}</p>
      {p.items.map((i, n) => <Row key={n} title={i.name} sub={p.purchaseNo ? 'वापस करने के लिए दबाएँ' : undefined} right={rupees(i.linePaise)} rightSub={i.qtyLabel} onClick={p.purchaseNo ? () => setRet(i) : undefined} />)}
      {p.freightPaise > 0 && <p className="text-lg">भाड़ा {rupees(p.freightPaise)}</p>}
      <p className="font-heading text-2xl font-bold">कुल {rupees(p.totalPaise)}</p>
      {p.attachmentId && <a href={`/api/files/${p.attachmentId}`} target="_blank" rel="noreferrer" className="flex min-h-14 items-center justify-center rounded-2xl border-2 text-lg font-semibold">बिल की फोटो देखें</a>}
    </div>
  )
}

const ORDER: Record<string, string> = { draft: 'बाकी', sent: 'भेजा हुआ', partial: 'कुछ आया', received: 'आ गया', cancelled: 'रद्द' }
function Orders({ onReceive }: { onReceive: (o: Order) => void }) {
  const shop = useShop()
  const suppliers = useSuppliers()
  const products = useProducts()
  const [making, setMaking] = useState(false)
  const [supplier, setSupplier] = useState('')
  const [items, setItems] = useState<Record<string, string>>({})
  const [picking, setPicking] = useState(false)
  const [open, setOpen] = useState<Order | null>(null)
  const [cancel, setCancel] = useState(false)
  const [busy, run] = useRun()
  const suggest = () => setItems(Object.fromEntries((products ?? []).filter((p) => p.minStock > 0 && p.stock <= p.minStock).map((p) => [p.uuid, String(Math.max(p.reorderQty, p.minStock * 2 - p.stock) / unitsPer(p.mode))])))
  const list = Object.entries(items).flatMap(([u, v]) => { const p = products?.find((x) => x.uuid === u); return p ? [{ p, v }] : [] })
  if (making) return (
    <>
      <Select label="किसको ऑर्डर" value={supplier} onChange={setSupplier}><option value="">चुनें</option>{suppliers?.map((s) => <option key={s.uuid} value={s.uuid}>{s.name}</option>)}</Select>
      <BigButton variant="outline" onClick={suggest}>जो माल कम है, सब भरें</BigButton>
      {list.map(({ p, v }) => <Text key={p.uuid} label={`${p.nameHi} (${priceUnit(p)})`} inputMode="decimal" value={v} onChange={(x) => setItems({ ...items, [p.uuid]: x.replace(/[^\d.]/g, '') })} />)}
      <BigButton variant="accent" onClick={() => setPicking(true)}>+ सामान</BigButton>
      <BigButton disabled={busy || !supplier || !list.some((l) => Number(l.v) > 0)} onClick={async () => { if (await run(() => post('order.create', { supplierUuid: supplier, items: list.filter((l) => Number(l.v) > 0).map(({ p, v }) => ({ productUuid: p.uuid, qtyBase: Math.round(Number(v) * unitsPer(p.mode)) })) }), 'ऑर्डर बन गया')) { setMaking(false); setItems({}) } }}>ऑर्डर बनाएँ</BigButton>
      <BigButton variant="outline" onClick={() => setMaking(false)}>रहने दें</BigButton>
      <Sheet open={picking} onClose={() => setPicking(false)} title="सामान चुनें"><AnyProductPicker onPick={(p) => { setItems({ ...items, [p.uuid]: items[p.uuid] ?? '1' }); setPicking(false) }} /></Sheet>
    </>
  )
  const live = open && !['received', 'cancelled'].includes(open.status)
  return (
    <>
      <BigButton onClick={() => setMaking(true)}>+ नया ऑर्डर</BigButton>
      {shop?.orders.map((o) => <Row key={o.uuid} title={o.supplier} sub={`${o.no} · ${dateHi(o.createdAt)} · ${o.items.length} सामान`} right={ORDER[o.status] ?? o.status} onClick={() => setOpen(o)} />)}
      {shop && !shop.orders.length && <Empty>कोई ऑर्डर नहीं</Empty>}
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.no ?? ''}>{open && <div className="flex flex-col gap-3">{open.items.map((i) => <Row key={i.productUuid} title={i.name} right={qtyLabel({ mode: i.mode as Product['mode'] }, i.qtyBase)} />)}
        <BigButton variant="outline" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`${shop?.shop.nameHi || shop?.shop.name} का ऑर्डर ${open.no}\n${open.items.map((i) => `${i.name}: ${qtyLabel({ mode: i.mode as Product['mode'] }, i.qtyBase)}`).join('\n')}`)}`, '_blank', 'noopener')}>WhatsApp पर भेजें</BigButton>
        {live && <><BigButton onClick={() => onReceive(open)}>माल आ गया</BigButton><BigButton variant="danger" onClick={() => setCancel(true)}>ऑर्डर रद्द करें</BigButton></>}</div>}</Sheet>
      <Confirm open={cancel} onClose={() => setCancel(false)} title="ऑर्डर रद्द करें?" danger yes="हाँ, रद्द करें" onYes={async () => { await post('order.cancel', { orderUuid: open!.uuid }); setOpen(null) }} />
    </>
  )
}
