'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Trash2 } from 'lucide-react'
import { completeSale, priceFor, roundsBill, type CartLine } from '@/lib/actions'
import { billTotals, lineAmount } from '@/lib/core'
import { db, type Customer, type Product } from '@/lib/db'
import { fromPaise, priceUnit, qtyForAmount, qtyLabel, rupees, toPaise } from '@/lib/money'
import { productFields, search } from '@/lib/search'
import { shortText } from '@/lib/short'
import { useShop } from '@/lib/sync'
import { spokenQty } from '@/lib/voice'
import type { GoodsItem } from '@/lib/voice-ask'
import { learn } from '@/lib/voice-learned'
import { Chips, CustomerPicker, More, Note, Pic, Row, Rs, SearchBox, useProducts, useRun } from './kit'
import { useMe } from './me'
import { AskPrice } from './pos/ask-price'
import { QuantitySheet } from './pos/quantity-sheet'
import { BigButton, Sheet } from './shared'
import { YesButton } from './voice-yes'

export type MoreGoods = { n: number; add?: GoodsItem[]; drop?: string[]; qty?: string }
type Item = GoodsItem & { key: number; pick?: string; qty?: number; byAmount?: boolean }

/** What was heard, as a bill on this customer's account. Saved only after a tap, like any other bill: stock goes down, the due goes up. */
export function GoodsOnCredit({ customers, items, heard, paidPaise, method = 'cash', more, onSaved }: {
  customers: Customer[]; items: GoodsItem[]; /** The name as it was spoken, when nobody was found. */ heard?: string; paidPaise?: number; method?: 'cash' | 'upi'
  /** Said while this is open: more items, items to take off, or a new quantity for the last one. */
  more?: MoreGoods; onSaved: (c: Customer, balancePaise: number) => void
}) {
  const { can } = useMe()
  const shop = useShop()
  const products = useProducts()
  const [id, setId] = useState(customers.length === 1 ? customers[0].uuid : '')
  const c = useLiveQuery(async () => (id ? db.customers.get(id) : undefined), [id])
  const [picking, setPicking] = useState(!customers.length)
  const [list, setList] = useState<Item[]>(() => items.map((x, key) => ({ ...x, key, pick: x.matches.length === 1 ? x.matches[0].uuid : undefined })))
  const [choose, setChoose] = useState<number | null>(null)
  const [edit, setEdit] = useState<number | null>(null)
  const [price, setPrice] = useState<Product | null>(null)
  const [busy, run] = useRun()
  const precision = Number(shop?.settings.weighing_precision_g ?? 5)
  const [seen, setSeen] = useState(more?.n ?? 0)
  if (more && more.n !== seen) {
    setSeen(more.n)
    const free = Math.max(-1, ...list.map((x) => x.key)) + 1
    const kept = list.filter((x) => !more.drop?.includes(x.pick ?? ''))
    setList([...kept.map((x, i) => (more.qty && i === kept.length - 1 ? { ...x, spoken: `${more.qty} ${x.name}`, qty: undefined, amountPaise: undefined, byAmount: undefined } : x)), ...(more.add ?? []).map((x, i) => ({ ...x, key: free + i, pick: x.matches.length === 1 ? x.matches[0].uuid : undefined }))])
  }
  const [paid, setPaid] = useState(fromPaise(paidPaise))
  const [way, setWay] = useState(method)
  const paidNow = paidPaise ? toPaise(paid) : 0
  const pickCustomer = (x: Customer) => { setId(x.uuid); setPicking(false); if (heard) void learn('c', heard, x.uuid) }
  const change = (key: number, x: Partial<Item>) => setList((l) => l.map((o) => (o.key === key ? { ...o, ...x } : o)))

  const rows = list.map((x) => {
    const p = x.pick ? products?.find((o) => o.uuid === x.pick) : undefined
    const rate = p ? priceFor(p, c) : 0
    const said = x.qty === undefined && !!x.amountPaise
    const qty = !p ? 0 : x.qty ?? (x.amountPaise ? (rate > 0 ? qtyForAmount(x.amountPaise, rate, p.mode, precision) : 0) : spokenQty(x.spoken, p) ?? 0)
    const line: CartLine | null = p && rate > 0 && qty > 0 ? { key: String(x.key), productUuid: p.uuid, name: p.nameHi, mode: p.mode, qtyBase: qty, qtyLabel: qtyLabel(p, qty), byAmount: x.byAmount ?? said, unitPricePaise: rate, discountPaise: 0, free: false } : null
    return { x, p, rate, qty, line }
  })
  const lines = rows.flatMap((r) => (r.line ? [r.line] : []))
  const total = billTotals(lines, 0, roundsBill(shop?.settings)).total
  const short = rows.filter(({ p }, i) => p && rows.findIndex((r) => r.p === p) === i && rows.reduce((s, r) => s + (r.p === p ? r.qty : 0), 0) > p.stock)
  const over = paidNow > total
  const ready = !!c && !over && rows.length > 0 && lines.length === rows.length
  const editing = rows.find((r) => r.x.key === edit)
  const choosing = list.find((x) => x.key === choose)

  if (picking) return <div className="flex flex-col gap-3">{!customers.length && <Note>{heard ? `"${heard}" नाम का ग्राहक नहीं मिला` : 'यह ग्राहक नहीं मिला'}। सूची से चुनें।</Note>}<CustomerPicker allowNew={can('customer.manage')} heard={customers.length ? undefined : heard} onPick={pickCustomer} /></div>
  if (!id) return <div className="flex flex-col gap-2"><p className="text-lg font-semibold">कौन से ग्राहक?</p>{customers.slice(0, 6).map((x) => <Row key={x.uuid} title={x.name} sub={[x.village, x.mobile].filter(Boolean).join(' · ')} onClick={() => pickCustomer(x)} />)}<BigButton variant="outline" onClick={() => setPicking(true)}>कोई और ग्राहक</BigButton></div>
  return (
    <div className="flex flex-col gap-3">
      {c && <Row title={c.name} sub={[c.village, 'ग्राहक बदलें'].filter(Boolean).join(' · ')} right={rupees(Math.abs(c.balancePaise))} rightSub={c.balancePaise < 0 ? 'जमा' : 'पहले से बाकी'} onClick={() => setPicking(true)} />}
      {rows.map(({ x, p, rate, qty, line }) => (
        <div key={x.key} className="flex items-center gap-2 rounded-2xl border-2 p-2">
          {p && <Pic key={p.uuid} src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-14 shrink-0" />}
          <button type="button" onClick={() => (!p ? setChoose(x.key) : rate <= 0 ? setPrice(p) : setEdit(x.key))} className="min-h-14 min-w-0 flex-1 text-left">
            <span className="block font-heading text-lg font-bold">{p ? p.nameHi : `"${x.spoken}"`}</span>
            {!p ? <strong className="text-destructive">{x.matches.length ? 'कौन सा? दबाकर चुनें' : 'नहीं मिला, दबाकर चुनें'}</strong> : rate <= 0 ? <strong className="text-destructive">भाव लिखें</strong> : qty <= 0 ? <strong className="text-destructive">कितना? दबाकर लिखें</strong> : <span className="text-muted-foreground">{qtyLabel(p, qty)} × {rupees(rate)} / {priceUnit(p)}</span>}
          </button>
          {line && <span className="font-heading text-xl font-bold tabular">{rupees(lineAmount(line))}</span>}
          <button type="button" aria-label={`${p?.nameHi ?? x.spoken} हटाएँ`} onClick={() => setList(list.filter((o) => o.key !== x.key))} className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted"><Trash2 className="size-5" aria-hidden="true" /></button>
        </div>
      ))}
      {short.map(({ p }) => <Note key={p!.uuid}>{shortText(p!)}</Note>)}
      {!!paidPaise && <><Rs label="अभी मिले" value={paid} onChange={setPaid} /><Chips label="कैसे मिले" options={[['cash', 'नकद'], ['upi', 'UPI']] as const} value={way} onChange={setWay} />{over && total > 0 && <Note bad>मिले पैसे बिल से ज़्यादा हैं। पुराने उधार के पैसे अलग से लिखें।</Note>}</>}
      {c && total > 0 && c.balancePaise + total - paidNow > c.creditLimitPaise && <Note bad>उधार की सीमा {rupees(c.creditLimitPaise)} पार हो रही है</Note>}
      {c && lines.length > 0 && <p className="flex justify-between text-lg"><span>इसके बाद कुल बाकी</span><strong className="tabular">{rupees(c.balancePaise + total - paidNow)}</strong></p>}
      <YesButton variant="danger" disabled={busy || !ready} onClick={async () => { const due = c!.balancePaise + total - paidNow; if (await run(() => completeSale({ lines, billDiscountPaise: 0, payments: paidNow ? [{ method: way, paise: paidNow }] : [], customerUuid: id }), `${c!.name} के खाते में ${rupees(total - paidNow)} लिख दिए`)) onSaved(c!, due) }}>{total === paidNow && total > 0 ? `हाँ, ${rupees(total)} का बिल बनाएँ` : `हाँ, ${rupees(Math.max(0, total - paidNow))} उधार लिखें`}</YesButton>

      <Sheet open={!!choosing} onClose={() => setChoose(null)} title="कौन सा सामान?">{choosing && <Choose item={choosing} products={products ?? []} onPick={(p) => { change(choosing.key, { pick: p.uuid }); void learn('p', choosing.name, p.uuid); setChoose(null) }} />}</Sheet>
      <QuantitySheet product={editing?.p ?? null} pricePaise={editing?.rate ?? 0} precision={precision} onClose={() => setEdit(null)} onAdd={(_, qty, byAmount) => { change(edit!, { qty, byAmount }); setEdit(null) }} />
      {price && <AskPrice p={price} onClose={() => setPrice(null)} onDone={() => setPrice(null)} />}
    </div>
  )
}

function Choose({ item, products, onPick }: { item: Item; products: Product[]; onPick: (p: Product) => void }) {
  const [q, setQ] = useState('')
  const list = q ? search(products.filter((p) => p.active), q, productFields) : item.matches
  return (
    <div className="flex flex-col gap-3">
      <SearchBox value={q} onChange={setQ} placeholder="सामान खोजें" />
      <More list={list} step={30}>{(p) => <Row key={p.uuid} icon={<Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-14" />} title={p.nameHi} sub={p.stock > 0 ? `${qtyLabel(p, p.stock)} बचा` : 'माल खत्म'} right={p.pricePaise > 0 ? `${rupees(p.pricePaise)} / ${priceUnit(p)}` : 'भाव लिखें'} onClick={() => onPick(p)} />}</More>
    </div>
  )
}
