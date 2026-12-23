'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { MessageCircle, Phone } from 'lucide-react'
import { fillProducts, paySupplier, priceFor, recordPurchase, saveCustomer } from '@/lib/actions'
import { istDate, unitsPer } from '@/lib/core'
import { db, type Customer, type Product, type Supplier } from '@/lib/db'
import { dateHi, fromPaise, priceUnit, qtyForAmount, qtyLabel, rupees, toPaise } from '@/lib/money'
import { useShop } from '@/lib/sync'
import { useTodaySummary } from '@/lib/use-today'
import { speak, spokenQty } from '@/lib/voice'
import type { Ask, GoodsItem, Period } from '@/lib/voice-ask'
import { learn } from '@/lib/voice-learned'
import { Chips, METHOD, Mobile, More, Note, ProductPicker, Row, Rs, Select, Text, useProducts, useRun } from './kit'
import { useMe } from './me'
import type { Route } from './nav'
import { remindDue } from './pos/receipt'
import { BigButton } from './shared'
import { YesButton } from './voice-yes'

type Of<K extends Ask['kind']> = Extract<Ask, { kind: K }>
const whole = (paise: number) => `${Math.round(Math.abs(paise) / 100)} रुपये`
/** Speaks the answer once, as soon as it is known. */
function useSay(text: string | undefined) {
  const said = useRef(false)
  useEffect(() => { if (text && !said.current) { said.current = true; speak(text) } }, [text])
}

/* ---------------- answers ---------------- */

const PERIOD: Record<Period, string> = { today: 'आज', yesterday: 'कल', daybefore: 'परसों', week: 'पिछले 7 दिन', month: 'इस महीने' }
const WHAT = { sales: 'बिक्री', credit: 'उधार दिया', received: 'पैसे आए', expense: 'खर्च', profit: 'असली कमाई' }
function span(p: Period): [number, number] {
  const day = 86400000
  const today = Date.parse(`${istDate(Date.now())}T00:00:00+05:30`)
  if (p === 'yesterday') return [today - day, today]
  if (p === 'daybefore') return [today - 2 * day, today - day]
  if (p === 'week') return [today - 6 * day, today + day]
  if (p === 'month') return [Date.parse(`${istDate(Date.now()).slice(0, 8)}01T00:00:00+05:30`), today + day]
  return [today, today + day]
}
export function PeriodAnswer({ period, what, leave }: Omit<Of<'period'>, 'kind'> & { leave: (r: Route) => void }) {
  const s = useTodaySummary()
  const found = useLiveQuery(async () => {
    const [from, to] = span(period)
    const within = { sales: await db.sales.where('createdAt').between(from, to, true, false).toArray(), ledger: await db.ledger.where('createdAt').between(from, to, true, false).toArray(), expenses: await db.expenses.where('createdAt').between(from, to, true, false).toArray() }
    const sales = within.sales.filter((x) => x.status !== 'voided')
    const sum = <T,>(l: T[], f: (x: T) => number) => l.reduce((n, x) => n + f(x), 0)
    const paid = within.ledger.filter((l) => l.txnType === 'payment' && !l.undone)
    return {
      bills: sales.length, sales: sum(sales, (x) => x.totalPaise), cash: sum(sales, (x) => x.cashPaise), upi: sum(sales, (x) => x.upiPaise), back: sum(paid, (l) => l.amountPaise),
      credit: sum(sales, (x) => x.creditPaise) + sum(within.ledger.filter((l) => l.txnType === 'quick_credit' && !l.undone), (l) => l.amountPaise), expense: sum(within.expenses.filter((e) => e.kind === 'business'), (e) => e.amountPaise),
    }
  }, [period])
  const profit = what === 'profit' && period === 'today' ? s?.profit?.netPaise : undefined
  const total = !found ? undefined : what === 'profit' ? profit : what === 'received' ? found.cash + found.upi + found.back : found[what]
  useSay(total === undefined ? (what === 'profit' && found && s ? 'यह रिपोर्ट में देखें' : undefined) : `${PERIOD[period]} ${what === 'sales' ? `की बिक्री ${whole(total)}, ${found!.bills} बिल` : what === 'profit' ? (total < 0 ? `${whole(total)} का घाटा` : `की असली कमाई ${whole(total)}`) : what === 'credit' ? `${whole(total)} उधार दिया` : what === 'received' ? `${whole(total)} आए` : `${whole(total)} खर्च हुए`}`)
  if (!found) return null
  if (what === 'profit' && profit === undefined) return <><Note>{PERIOD[period]} की असली कमाई रिपोर्ट में दिखेगी।</Note><BigButton onClick={() => leave({ name: 'reports' })}>रिपोर्ट खोलें</BigButton></>
  return (
    <>
      <Row title={`${PERIOD[period]}: ${WHAT[what]}`} sub={what === 'sales' ? `${found.bills} बिल` : undefined} right={rupees(total!)} tone={what === 'credit' || what === 'expense' || total! < 0 ? 'bad' : 'good'} onClick={() => leave(period === 'today' ? { name: 'today' } : { name: 'reports' })} />
      {what === 'sales' && <p className="text-center text-lg text-muted-foreground">नकद {rupees(found.cash)} · UPI {rupees(found.upi)} · उधार {rupees(found.sales - found.cash - found.upi)}</p>}
      {what === 'received' && <p className="text-center text-lg text-muted-foreground">बिक्री से {rupees(found.cash + found.upi)} · पुराने उधार के {rupees(found.back)}</p>}
    </>
  )
}

const TXN: Record<string, string> = { credit_sale: 'सामान लिया', quick_credit: 'उधार', payment: 'पैसे दिए', opening: 'पुराना बाकी' }
/** The last things that happened on one customer's account, with what was bought. */
export function History({ c, leave }: { c: Customer; leave: (r: Route) => void }) {
  const list = useLiveQuery(async () => {
    const l = (await db.ledger.where('customerUuid').equals(c.uuid).toArray()).filter((x) => !x.undone).sort((a, b) => b.createdAt - a.createdAt)
    const top = l.slice(0, 6)
    const bills = await db.sales.bulkGet(top.map((x) => x.saleUuid ?? ''))
    return { paid: l.find((x) => x.kind === 'payment'), top: top.map((x, i) => ({ ...x, goods: bills[i]?.items.map((g) => `${g.name} ${g.qtyLabel}`).join(', ') })) }
  }, [c.uuid])
  const goods = list?.top.find((x) => x.goods)
  useSay(list && (list.top.length ? [`${c.name}`, goods && `आखिरी बार ${goods.goods} लिया`, list.paid ? `${dateHi(list.paid.createdAt)} को ${whole(list.paid.amountPaise)} दिए` : 'अभी तक पैसे नहीं दिए', c.balancePaise > 0 && `${whole(c.balancePaise)} बाकी है`].filter(Boolean).join(', ') : `${c.name} के खाते में अभी कुछ नहीं है`))
  if (!list) return null
  return (
    <>
      <Row title={c.name} sub={c.village} right={rupees(Math.abs(c.balancePaise))} rightSub={c.balancePaise < 0 ? 'जमा' : 'बाकी'} tone={c.balancePaise > 0 ? 'bad' : 'good'} onClick={() => leave({ name: 'customer', id: c.uuid })} />
      {list.top.map((x) => <Row key={x.uuid} title={x.goods || TXN[x.txnType] || x.note || (x.kind === 'credit' ? 'उधार' : 'जमा')} sub={dateHi(x.createdAt)} right={rupees(x.amountPaise)} rightSub={x.kind === 'credit' ? 'उधार' : 'मिले'} tone={x.kind === 'credit' ? 'bad' : 'good'} />)}
      {!list.top.length && <Note>इस खाते में अभी कुछ नहीं है</Note>}
    </>
  )
}

export function TopDues({ leave }: { leave: (r: Route) => void }) {
  const list = useLiveQuery(async () => (await db.customers.toArray()).filter((c) => c.balancePaise > 0).sort((a, b) => b.balancePaise - a.balancePaise), [])
  useSay(list && (list[0] ? `सबसे ज़्यादा ${list[0].name} से ${whole(list[0].balancePaise)} लेना है। कुल ${list.length} लोगों से लेना है` : 'किसी से कुछ लेना नहीं है'))
  if (list && !list.length) return <Note>किसी से कुछ लेना नहीं है</Note>
  return <More list={list ?? []} step={8}>{(c) => <Row key={c.uuid} title={c.name} sub={c.village} right={rupees(c.balancePaise)} rightSub="बाकी" tone="bad" onClick={() => leave({ name: 'customer', id: c.uuid })} />}</More>
}

export function BestSellers() {
  const list = useProducts()?.filter((p) => p.soldCount > 0).sort((a, b) => b.soldCount - a.soldCount).slice(0, 8)
  useSay(list && (list.length ? `सबसे ज़्यादा बिकता है ${list.slice(0, 3).map((p) => p.nameHi).join(', ')}` : 'अभी बिक्री कम है'))
  if (!list) return null
  return list.length ? <>{list.map((p) => <Row key={p.uuid} title={p.nameHi} sub={`${qtyLabel(p, p.stock)} बचा`} right={`${p.soldCount} बार`} rightSub="पिछले 60 दिन" />)}</> : <Note>अभी इतनी बिक्री नहीं हुई</Note>
}

export function LowStock({ leave }: { leave: (r: Route) => void }) {
  const list = useProducts()?.filter((p) => p.minStock > 0 && p.stock <= p.minStock).sort((a, b) => a.stock / a.minStock - b.stock / b.minStock)
  useSay(list && (list.length ? `${list.length} सामान कम है। ${list.slice(0, 4).map((p) => p.nameHi).join(', ')}` : 'सब माल ठीक है'))
  if (!list) return null
  return list.length ? <><More list={list} step={8}>{(p) => <Row key={p.uuid} title={p.nameHi} right={p.stock > 0 ? qtyLabel(p, p.stock) : 'खत्म'} rightSub={`कम से कम ${qtyLabel(p, p.minStock)}`} tone="bad" />}</More><BigButton variant="outline" onClick={() => leave({ name: 'stock' })}>माल खोलें</BigButton></> : <Note>सब माल ठीक है। "कम से कम" मात्रा जिस सामान में लिखी हो, वही यहाँ आता है।</Note>
}

export function StockAnswer({ products }: { products: Product[] }) {
  const p = products[0]
  useSay(products.length > 1 ? undefined : `${p.nameHi} ${p.stock > 0 ? `${qtyLabel(p, p.stock)} बचा है` : 'खत्म है'}${p.pricePaise > 0 ? `, भाव ${p.pricePaise / 100} रुपये` : ''}`)
  return <>{products.slice(0, 8).map((x) => <Row key={x.uuid} title={x.nameHi} sub={x.pricePaise > 0 ? `${rupees(priceFor(x))} / ${priceUnit(x)}` : 'भाव नहीं लिखा'} right={x.stock > 0 ? qtyLabel(x, x.stock) : 'खत्म'} />)}</>
}

/** "5 किलो चीनी कितने की", and the other way round: "50 रुपये की कितनी चीनी". */
export function Quote({ items, onBill }: { items: GoodsItem[]; onBill?: () => void }) {
  const shop = useShop()
  const rows = items.flatMap((i) => i.matches.slice(0, items.length > 1 ? 1 : 5).map((p) => {
    const rate = priceFor(p)
    const qty = i.amountPaise && rate > 0 ? qtyForAmount(i.amountPaise, rate, p.mode, Number(shop?.settings.weighing_precision_g ?? 5)) : spokenQty(i.spoken, p) ?? 0
    return { p, rate, qty, by: !!i.amountPaise, paise: i.amountPaise ?? Math.round((qty * rate) / unitsPer(p.mode)) }
  }))
  const total = rows.reduce((s, r) => s + (r.rate > 0 ? r.paise : 0), 0)
  const one = rows[0]
  useSay(!one ? undefined : rows.length === 1 ? (one.rate <= 0 ? `${one.p.nameHi} का भाव नहीं लिखा है` : one.by ? `${whole(one.paise)} की ${one.p.nameHi} ${qtyLabel(one.p, one.qty)}` : `${one.p.nameHi} ${qtyLabel(one.p, one.qty)}, ${whole(one.paise)}`) : items.length > 1 ? `कुल ${whole(total)}` : undefined)
  return (
    <>
      {rows.map((r) => <Row key={r.p.uuid} title={r.p.nameHi} sub={r.rate > 0 ? `${qtyLabel(r.p, r.qty)} × ${rupees(r.rate)} / ${priceUnit(r.p)}` : 'भाव नहीं लिखा'} right={r.rate > 0 ? (r.by ? qtyLabel(r.p, r.qty) : rupees(r.paise)) : '—'} />)}
      {items.length > 1 && <p className="flex justify-between text-xl font-bold"><span>कुल</span><span className="tabular">{rupees(total)}</span></p>}
      {onBill && <BigButton onClick={onBill}>बिल में डालें</BigButton>}
    </>
  )
}

export function Contact({ kind, c }: { kind: 'call' | 'remind'; c: Customer }) {
  const shop = useShop()
  useSay(!c.mobile ? `${c.name} का मोबाइल नंबर नहीं लिखा है` : undefined)
  if (!c.mobile) return <Note bad>{c.name} का मोबाइल नंबर नहीं लिखा है</Note>
  if (kind === 'call') return <a href={`tel:+91${c.mobile}`} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-primary font-heading text-xl font-bold text-primary-foreground"><Phone className="size-6" aria-hidden="true" />{c.name} को फ़ोन लगाएँ</a>
  if (c.balancePaise <= 0) return <Note>{c.name} से कुछ लेना नहीं है</Note>
  return <><Row title={c.name} sub={c.mobile} right={rupees(c.balancePaise)} rightSub="बाकी" tone="bad" /><YesButton onClick={() => remindDue(c, shop)}><MessageCircle className="size-6" aria-hidden="true" />WhatsApp पर याद दिलाएँ</YesButton></>
}

/* ---------------- things to save, each after a yes ---------------- */

type Save = (fn: () => Promise<unknown>, done: string, say?: string) => () => Promise<void>

export function NewCustomer({ ask, busy, save, onAdded }: { ask: Of<'newcustomer'>; busy: boolean; save: Save; onAdded: (name: string) => void }) {
  const [f, setF] = useState({ name: ask.name, mobile: ask.mobile, village: ask.village })
  const same = useLiveQuery(async () => (await db.customers.toArray()).find((c) => (f.mobile.length === 10 && c.mobile === f.mobile) || c.name.trim() === f.name.trim()), [f.name, f.mobile])
  return (
    <>
      <Text label="ग्राहक का नाम" value={f.name} onChange={(name) => setF({ ...f, name })} mic />
      <Mobile label="मोबाइल (ज़रूरी नहीं)" value={f.mobile} onChange={(mobile) => setF({ ...f, mobile })} />
      <Text label="गाँव / मोहल्ला" value={f.village} onChange={(village) => setF({ ...f, village })} mic />
      {same && <Note bad>इस नाम या नंबर का ग्राहक पहले से है: {[same.name, same.village, same.mobile].filter(Boolean).join(' · ')}</Note>}
      <YesButton disabled={busy || !f.name.trim()} onClick={save(async () => { await saveCustomer({ ...f, type: 'udhar' }); onAdded(f.name.trim()) }, 'ग्राहक जुड़ गया', `${f.name} का खाता खुल गया`)}>हाँ, नया ग्राहक जोड़ें</YesButton>
    </>
  )
}

/** One item out of several that fit the name. */
function Which({ list, onPick }: { list: Product[]; onPick: (p: Product) => void }) {
  const [all, setAll] = useState(!list.length)
  if (all) return <ProductPicker onPick={onPick} />
  return <><p className="text-lg font-semibold">कौन सा सामान?</p><More list={list} step={8}>{(p) => <Row key={p.uuid} title={p.nameHi} sub={p.pricePaise > 0 ? `${rupees(p.pricePaise)} / ${priceUnit(p)}` : 'भाव नहीं लिखा'} onClick={() => onPick(p)} />}</More><BigButton variant="outline" onClick={() => setAll(true)}>कोई और सामान</BigButton></>
}

export function SetPrice({ products, paise, busy, save }: { products: Product[]; paise: number; busy: boolean; save: Save }) {
  const { can } = useMe()
  const [p, setP] = useState<Product | null>(products.length === 1 ? products[0] : null)
  if (!p) return <Which list={products} onPick={setP} />
  return (
    <>
      <Row title={p.nameHi} sub={p.pricePaise > 0 ? `अभी ${rupees(p.pricePaise)} / ${priceUnit(p)}` : 'अभी भाव नहीं लिखा'} right={rupees(paise)} rightSub={`नया भाव / ${priceUnit(p)}`} onClick={products.length > 1 ? () => setP(null) : undefined} />
      {can('product.view_cost') && p.costPaise > paise && <Note bad>यह भाव खरीद से कम है। खरीद: {rupees(p.costPaise)} / {priceUnit(p)}</Note>}
      {priceFor(p) !== p.pricePaise && <Note>इस पर अभी ऑफर चल रहा है ({rupees(priceFor(p))})। ऑफर खत्म होने तक वही लगेगा।</Note>}
      <YesButton disabled={busy} onClick={save(() => fillProducts([{ uuid: p.uuid, pricePaise: paise, stock: 0 }]), 'भाव बदल गया', `${p.nameHi} का भाव ${paise / 100} रुपये कर दिया`)}>हाँ, भाव {rupees(paise)} करें</YesButton>
    </>
  )
}

/** Goods that came in, written as a purchase: stock and cost go up, and the money leaves the drawer or is owed to the supplier. */
export function StockIn({ ask, busy, save }: { ask: Of<'instock'>; busy: boolean; save: Save }) {
  const { can } = useMe()
  const suppliers = useLiveQuery(async () => (await db.suppliers.toArray()).sort((a, b) => a.name.localeCompare(b.name, 'hi')), [])
  const start = (p: Product | undefined, spoken: string) => {
    const qty = p ? spokenQty(spoken, p) ?? 0 : 0
    const each = p ? (ask.ratePaise ?? (can('product.view_cost') ? p.costPaise : 0)) : 0
    return fromPaise(ask.paise && ask.items.length === 1 ? ask.paise : p ? Math.round((qty * each) / unitsPer(p.mode)) : 0)
  }
  const [rows, setRows] = useState(() => ask.items.map((i) => { const p = i.matches.length === 1 ? i.matches[0] : undefined; return { i, p, cost: start(p, i.spoken) } }))
  const [pay, setPay] = useState<'' | 'cash' | 'upi' | 'credit'>('')
  const [from, setFrom] = useState('')
  const open = rows.findIndex((r) => !r.p)
  const put = (n: number, x: Partial<(typeof rows)[number]>) => setRows(rows.map((r, k) => (k === n ? { ...r, ...x } : r)))
  if (open >= 0) return <><Note>"{rows[open].i.spoken}"</Note><Which key={open} list={rows[open].i.matches} onPick={(p) => { void learn('p', rows[open].i.name, p.uuid); put(open, { p, cost: start(p, rows[open].i.spoken) }) }} /></>
  const lines = rows.map(({ i, p, cost }) => { const qty = spokenQty(i.spoken, p!) ?? 0; return { productUuid: p!.uuid, name: p!.nameHi, qtyBase: qty, qtyLabel: qtyLabel(p!, qty), linePaise: toPaise(cost) } })
  const total = lines.reduce((s, l) => s + l.linePaise, 0)
  const ready = lines.every((l) => l.qtyBase > 0 && l.linePaise > 0) && (pay === 'cash' || pay === 'upi' || (pay === 'credit' && !!from))
  return (
    <>
      {rows.map((r, n) => (
        <div key={n} className="flex flex-col gap-2 rounded-2xl border-2 p-3">
          <Row title={r.p!.nameHi} sub={r.p!.stock < 0 ? `${qtyLabel(r.p!, -r.p!.stock)} पहले बिक चुका है, इसमें से घटेगा` : `अभी ${qtyLabel(r.p!, r.p!.stock)} है`} right={lines[n].qtyBase > 0 ? `+ ${lines[n].qtyLabel}` : 'कितना?'} tone="good" onClick={() => put(n, { p: undefined })} />
          <Rs label={`${lines[n].qtyLabel} कुल कितने का आया`} value={r.cost} onChange={(cost) => put(n, { cost })} />
        </div>
      ))}
      <Chips label="पैसे कैसे दिए" options={[['cash', 'नकद दिए'], ['upi', 'UPI से दिए'], ['credit', 'उधार आया']] as const} value={pay as 'cash'} onChange={setPay} />
      <Select label={pay === 'credit' ? 'किससे आया' : 'किससे आया (ज़रूरी नहीं)'} value={from} onChange={setFrom}><option value="">चुनें</option>{suppliers?.map((s) => <option key={s.uuid} value={s.uuid}>{s.name}</option>)}</Select>
      <YesButton disabled={busy || !ready} onClick={save(() => recordPurchase({ supplierUuid: from || undefined, lines, discountPaise: 0, freightPaise: 0, payments: pay === 'cash' || pay === 'upi' ? [{ method: pay, paise: total }] : [] }), 'माल चढ़ गया', `${lines.map((l) => `${l.name} ${l.qtyLabel}`).join(', ')} चढ़ गया`)}>हाँ, {rupees(total)} का माल चढ़ाएँ</YesButton>
    </>
  )
}

export function PaySupplier({ ask, busy, save }: { ask: Of<'paysupplier'>; busy: boolean; save: Save }) {
  const [s, setS] = useState<Supplier | null>(ask.suppliers.length === 1 ? ask.suppliers[0] : null)
  if (!s) return <><p className="text-lg font-semibold">कौन से सप्लायर?</p>{ask.suppliers.slice(0, 8).map((x) => <Row key={x.uuid} title={x.name} sub={x.village} onClick={() => setS(x)} />)}</>
  return <><Row title={s.name} sub={s.balancePaise > 0 ? `देना बाकी ${rupees(s.balancePaise)}` : 'कुछ बाकी नहीं'} right={rupees(ask.paise)} rightSub={`दिए, ${METHOD[ask.method]}`} /><YesButton disabled={busy} onClick={save(() => paySupplier(s.uuid, { method: ask.method, paise: ask.paise }), 'लिख दिया')}>हाँ, {rupees(ask.paise)} दिए</YesButton></>
}

/* ---------------- what can be said ---------------- */

const SAY: [string, string[]][] = [
  ['उधार और पैसे', ['रमेश के खाते में 200 उधार लिखो', 'महिपाल के खाते में 5 किलो चीनी और 2 किलो चावल जोड़ो', 'महिपाल ने 5 किलो चीनी ली, 100 रुपये दिए', 'सीता ने 500 रुपये दिए', 'नया ग्राहक जोड़ो सुनील, गाँव रामपुर']],
  ['बेचना और भाव', ['2 किलो चीनी और 1 किलो चावल बेचो', '5 किलो चीनी कितने की है', '50 रुपये की कितनी चीनी आएगी', 'चीनी का भाव 48 रुपये कर दो']],
  ['माल', ['चीनी कितनी बची है', 'कौन सा माल कम है', '50 किलो चीनी आई 2000 रुपये में', 'सबसे ज़्यादा क्या बिकता है']],
  ['हिसाब पूछें', ['रमेश का कितना बाकी है', 'रमेश ने क्या-क्या लिया', 'सबसे ज़्यादा उधार किसका है', 'कल की बिक्री कितनी हुई', 'आज कितने पैसे आए', 'गल्ले में कितना पैसा है']],
  ['दूसरे काम', ['महिपाल का पैन कार्ड का काम जोड़ो', 'आधार से 2000 रुपये निकालने हैं', 'बिजली का 1200 रुपये खर्च', 'महिपाल को याद दिलाओ', 'महिपाल को फोन लगाओ', 'सरसों का तेल दिखाओ']],
]
const Lines = ({ list }: { list: string[] }): ReactNode => <ul className="flex flex-col gap-1 text-center text-lg text-muted-foreground">{list.map((x) => <li key={x}>"{x}"</li>)}</ul>
export function Examples({ all }: { all?: boolean }) {
  const full = <div className="flex flex-col gap-4 pt-3">{SAY.map(([t, list]) => <section key={t} className="flex flex-col gap-1"><h3 className="text-center font-heading text-lg font-bold">{t}</h3><Lines list={list} /></section>)}<p className="text-center text-lg">उसी ग्राहक के लिए आगे "उसने 200 दिए" या "उसके खाते में 1 किलो आटा जोड़ो" भी बोल सकते हैं। सेव करने के लिए माइक दबाकर "हाँ" बोलें या बटन दबाएँ।</p></div>
  if (all) return full
  return <><Lines list={SAY.map(([, l]) => l[1])} /><details><summary className="min-h-12 cursor-pointer text-center text-lg font-semibold">और क्या-क्या बोल सकते हैं</summary>{full}</details></>
}
