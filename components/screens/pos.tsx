'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Calculator as CalculatorIcon, CheckCircle2, Circle, Layers, ListX, Mic, PauseCircle, PenLine, Plus, RotateCcw, Star, Trash2, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { billTotals, lineAmount } from '@/lib/core'
import { completeSale, priceFor, roundsBill, type CartLine, type Tender } from '@/lib/actions'
import { db, type Customer, type Product } from '@/lib/db'
import type { Group } from '@/lib/library'
import { setOffBill, useGroups } from '@/lib/library-store'
import { priceUnit, qtyForAmount, qtyLabel, rupees, toPaise } from '@/lib/money'
import { productFields, search } from '@/lib/search'
import { canRoute } from '@/lib/permissions'
import { useShop } from '@/lib/sync'
import { parseVoice, speak, spokenQty } from '@/lib/voice'
import { goodsOf, type GoodsItem } from '@/lib/voice-ask'
import { getLearned, learn } from '@/lib/voice-learned'
import { cn } from '@/lib/utils'
import { Check, Chips, CustomerPicker, Empty, More, Pic, Row, Rs, SearchBox, Text, useListen, useProducts, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { VariantCard } from '../library/cards'
import { AskPrice } from '../pos/ask-price'
import { Calculator } from '../pos/calculator'
import { OffBill } from '../pos/off-bill'
import { QuantitySheet } from '../pos/quantity-sheet'
import { Receipt } from '../pos/receipt'
import { BigButton, Field, ScreenHeader, Sheet, inputClass } from '../shared'

/** Either one item, or a family with several items to choose from. */
type Tile = { p: Product; g?: undefined; all?: undefined } | { p?: undefined; g: Group; all: Product[] }
type Cart = { lines: CartLine[]; customerUuid?: string; discount: string }
const EMPTY: Cart = { lines: [], discount: '' }

export function PosScreen({ say }: { say?: string }) {
  const all = useProducts()
  // What the owner took off this screen is not offered here in any way; the shop's list still has it.
  const everything = useMemo(() => all?.filter((p) => !p.offBill), [all])
  const off = useMemo(() => all?.filter((p) => p.offBill) ?? [], [all])
  // Everything the shop sells is shown. Without a price nobody can be billed for it, so the price is asked first.
  const products = useMemo(() => everything?.filter((p) => p.pricePaise > 0), [everything])
  const left = everything && products ? everything.length - products.length : 0
  const [ask, setAsk] = useState<Product | null>(null)
  const groups = useGroups()
  const shop = useShop()
  const { me, can } = useMe()
  const { go } = useNav()
  const held = useLiveQuery(() => db.carts.where('id').notEqual('now').reverse().sortBy('at'), [])
  const [cart, setCartState] = useState<Cart>(EMPTY)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('सब')
  const [picked, setPicked] = useState<Product | null>(null)
  const [choices, setChoices] = useState<{ title?: string; list: Product[]; then: (p: Product) => void } | null>(null)
  const [open, setOpen] = useState<'calc' | 'cart' | 'pay' | 'misc' | 'held' | 'off' | null>(null)
  /** Items ticked to be taken off this screen; null while selling. */
  const [ticked, setTicked] = useState<Set<string> | null>(null)
  const learned = useLiveQuery(getLearned, [])
  const [busy, run] = useRun()
  const [editing, setEditing] = useState<CartLine | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const customer = useLiveQuery(async () => (cart.customerUuid ? db.customers.get(cart.customerUuid) : undefined), [cart.customerUuid])

  // The open bill survives an app restart or a dead battery.
  // Several things spoken at once are added one after the other, each on top of the last.
  const latest = useRef<Cart>(EMPTY)
  const setCart = (c: Cart) => { latest.current = c; setCartState(c); void (c.lines.length ? db.carts.put({ id: 'now', label: '', at: Date.now(), data: c }) : db.carts.delete('now')) }
  useEffect(() => { void db.carts.get('now').then((c) => { if (c && !latest.current.lines.length) { latest.current = c.data as Cart; setCartState(latest.current) } }) }, [])

  const t = billTotals(cart.lines, toPaise(cart.discount), roundsBill(shop?.settings))
  const categories = useMemo(() => ['सब', 'पसंद', ...(shop?.categories ?? []).filter((c) => everything?.some((p) => p.category === c))], [everything, shop])
  const visible = useMemo(() => search((everything ?? []).filter((p) => query || category === 'सब' || (category === 'पसंद' ? p.favorite : p.category === category)).sort((a, b) => Number(b.pricePaise > 0) - Number(a.pricePaise > 0) || Number(b.favorite) - Number(a.favorite) || b.soldCount - a.soldCount), query, productFields), [everything, query, category])

  /** One picture per family: with a single item it is that item, with more it opens the choice. Pinned items also stand alone at the top. */
  const tiles = useMemo(() => {
    if (ticked || query || category === 'पसंद' || !groups) return visible.map((p) => ({ p }) as Tile)
    const size = new Map<string, Product[]>()
    for (const p of visible) if (p.parentUuid) size.set(p.parentUuid, [...(size.get(p.parentUuid) ?? []), p])
    const done = new Set<string>()
    return visible.flatMap((p): Tile[] => {
      const all = p.parentUuid ? size.get(p.parentUuid)! : [p]
      const g = p.parentUuid ? groups.get(p.parentUuid) : undefined
      if (!g || all.length === 1) return [{ p }]
      const out: Tile[] = p.favorite ? [{ p }] : []
      if (!done.has(g.uuid) && all.some((x) => !x.favorite) && !p.favorite) { done.add(g.uuid); out.push({ g, all }) }
      return out
    })
  }, [visible, query, category, groups, ticked])
  const offFound = useMemo(() => (query ? search(off, query, productFields) : off), [off, query])
  const tick = (id: string) => setTicked((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n })

  const pick = (p: Product) => (priceFor(p, customer) > 0 ? setPicked(p) : setAsk(p))
  const add = (p: Product, qtyBase: number, byAmount = false, quiet = false) => {
    const cart = latest.current
    const same = cart.lines.find((l) => l.productUuid === p.uuid && !l.byAmount && !byAmount && !l.discountPaise && !l.free && l.unitPricePaise === priceFor(p, customer))
    const q = qtyBase + (same?.qtyBase ?? 0)
    const line: CartLine = { key: same?.key ?? crypto.randomUUID(), productUuid: p.uuid, name: p.nameHi, mode: p.mode, qtyBase: q, qtyLabel: qtyLabel(p, q), byAmount, unitPricePaise: priceFor(p, customer), discountPaise: 0, free: false }
    setCart({ ...cart, lines: same ? cart.lines.map((l) => (l === same ? line : l)) : [...cart.lines, line] })
    setPicked(null)
    setQuery('')
    if (!quiet) toast.success(`${p.nameHi} जुड़ गया`, { duration: 1200 })
  }
  /** From the calculator: this item's quantity becomes `qtyBase`; nothing left takes it off the bill. */
  const setQty = (p: Product, qtyBase: number) => {
    const old = cart.lines.find((l) => l.productUuid === p.uuid)
    if (!old) return add(p, qtyBase, false, true)
    setCart({ ...cart, lines: qtyBase <= 0 ? cart.lines.filter((l) => l !== old) : cart.lines.map((l) => (l === old ? { ...l, qtyBase, qtyLabel: qtyLabel(p, qtyBase), byAmount: false } : l)) })
  }
  /** Puts one spoken item on the bill, or opens what is still missing (false). */
  const put = (p: Product, i: GoodsItem) => {
    if (priceFor(p, customer) <= 0) { setAsk(p); return false }
    const q = i.amountPaise ? qtyForAmount(i.amountPaise, priceFor(p, customer), p.mode, Number(shop?.settings.weighing_precision_g ?? 5)) : spokenQty(i.spoken, p)
    if (!q) { setPicked(p); return false }
    add(p, q, !!i.amountPaise)
    return true
  }
  /** Those that are clear go on the bill first; the others are asked one by one. */
  const putAll = (list: GoodsItem[]) => {
    const clear = (i: GoodsItem) => i.matches.length === 1 && priceFor(i.matches[0], customer) > 0 && (!!i.amountPaise || !!spokenQty(i.spoken, i.matches[0]))
    const now = list.filter(clear)
    now.forEach((i) => put(i.matches[0], i))
    if (now.length) speak(`${now.map((i) => i.matches[0].nameHi).join(', ')} जुड़ गया`)
    const next = ([i, ...rest]: GoodsItem[]) => {
      if (!i) return
      if (!i.matches.length) { toast.error(`"${i.name || i.spoken}" नहीं मिला`); return next(rest) }
      const go = (p: Product) => {
        setChoices(null)
        if (i.matches.length > 1) void learn('p', i.name, p.uuid)
        if (put(p, i)) next(rest)
        else if (rest.length) toast.info(`ये अभी नहीं जुड़े, फिर से बोलें: ${rest.map((x) => x.spoken).join(', ')}`)
      }
      if (i.matches.length === 1) return go(i.matches[0])
      setChoices({ title: `${i.name || i.spoken}: कौन सा?`, list: i.matches, then: go })
    }
    next(list.filter((i) => !clear(i)))
  }
  const hear = (first: string, all: string[] = [first]) => {
    const list = everything ?? []
    const text = all.find((x) => parseVoice(x, list).kind !== 'unknown') ?? first
    const several = goodsOf(text, list, learned)
    if (/हटा|निकाल|hata/.test(text)) {
      const gone = new Set(several.flatMap((i) => i.matches.map((p) => p.uuid)))
      const keep = latest.current.lines.filter((l) => !l.productUuid || !gone.has(l.productUuid))
      if (keep.length < latest.current.lines.length) { setCart({ ...latest.current, lines: keep }); return speak('बिल से हटा दिया') }
    }
    if (several.length > 1 && several.some((i) => i.matches.length)) return putAll(several)
    const v = parseVoice(text, list)
    if (v.kind === 'unknown' && several[0]?.matches.length) return putAll(several)
    if (v.kind === 'total') return speak(`कुल बिल ${t.total / 100} रुपये`)
    if (v.kind === 'unknown') { setQuery(text.replace(/[।.]/g, '')); return toast.error(`"${text}" नहीं मिला`) }
    const then = (p: Product) => {
      setChoices(null)
      if (priceFor(p, customer) <= 0) return setAsk(p)
      const q = v.amountPaise ? qtyForAmount(v.amountPaise, priceFor(p, customer), p.mode, Number(shop?.settings.weighing_precision_g ?? 5)) : spokenQty(text, p)
      if (!q) return setPicked(p)
      add(p, q, !!v.amountPaise)
      speak(`${p.nameHi} ${qtyLabel(p, q)} जुड़ गया`)
    }
    if (v.matches.length > 1) { setChoices({ list: v.matches, then }); speak(`कौन सा? ${v.matches.slice(0, 5).map((p) => p.nameHi).join('. ')}`) }
    else then(v.matches[0])
  }
  const [listening, listen, part] = useListen(hear)
  const said = useRef(false)
  useEffect(() => { if (say && everything?.length && !said.current) { said.current = true; hear(say) } })

  const setCustomer = (c?: Customer) => setCart({ ...cart, customerUuid: c?.uuid, lines: cart.lines.map((l) => { const p = all?.find((x) => x.uuid === l.productUuid); return p && l.unitPricePaise === priceFor(p, customer) ? { ...l, unitPricePaise: priceFor(p, c) } : l }) })
  const hold = async () => {
    await db.carts.put({ id: crypto.randomUUID(), label: customer?.name ?? `${cart.lines[0].name}${cart.lines.length > 1 ? ` + ${cart.lines.length - 1}` : ''}`, at: Date.now(), data: cart })
    setCart(EMPTY)
    setOpen(null)
    toast.success('बिल रोक लिया, अगला ग्राहक देखें')
  }

  return (
    <div className="flex flex-col pb-24">
      <ScreenHeader title="सामान बेचें" back={{ name: 'home' }} action={
        <button type="button" onClick={() => setOpen('held')} className="flex min-h-12 items-center gap-2 rounded-full bg-card px-4 font-semibold shadow-sm"><PauseCircle className="size-6" aria-hidden="true" />{held?.length ? `${held.length} रुके` : 'रुके बिल'}</button>} />
      <div className="flex flex-col gap-3 px-4 pt-4">
        <SearchBox value={query} onChange={setQuery} placeholder="सामान खोजें" />
        <Chips label="श्रेणी" options={categories.map((c) => [c, c] as const)} value={category} onChange={setCategory} />
        {ticked ? (
          <section aria-label="यहाँ से हटाएँ" className="flex flex-col gap-3 rounded-3xl border-2 border-primary bg-card p-4">
            <p className="text-lg"><strong>जो सामान यहाँ नहीं चाहिए उसे दबाकर चुनें।</strong> यह सिर्फ बेचने वाली स्क्रीन से हटेगा। दुकान की सूची, माल और हिसाब वैसे ही रहेंगे।</p>
            <div className="grid grid-cols-2 gap-3"><BigButton variant="outline" disabled={!visible.length} onClick={() => setTicked(new Set([...ticked, ...visible.map((p) => p.uuid)]))}>सब चुनें ({visible.length})</BigButton><BigButton variant="outline" disabled={!ticked.size} onClick={() => setTicked(new Set())}>कोई नहीं</BigButton></div>
          </section>
        ) : <>
        <div className="grid grid-cols-2 gap-3">
          <BigButton variant={listening ? 'danger' : 'accent'} onClick={listen}><Mic className="size-6" aria-hidden="true" />{listening ? part || 'सुन रहे हैं…' : 'बोलकर जोड़ें'}</BigButton>
          <BigButton variant="outline" onClick={() => setOpen('misc')}><PenLine className="size-6" aria-hidden="true" />बिना सूची का</BigButton>
        </div>
        <div className={cn('grid gap-3', can('product.manage') && !!everything?.length && 'grid-cols-2')}>
          <BigButton variant="outline" onClick={() => setOpen('calc')}><CalculatorIcon className="size-6" aria-hidden="true" />कैलकुलेटर</BigButton>
          {can('product.manage') && !!everything?.length && <BigButton variant="outline" onClick={() => setTicked(new Set())}><ListX className="size-6" aria-hidden="true" />यहाँ से हटाएँ</BigButton>}
        </div>
        {left > 0 && can('product.manage') && <button type="button" onClick={() => go({ name: 'library', setup: 'fill' })} className="min-h-14 rounded-2xl border-2 border-dashed border-primary px-4 py-3 text-left text-lg font-semibold text-primary">{left} सामान के भाव बाकी हैं। एक साथ भरें</button>}
        </>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <More list={tiles} step={40}>{({ p, g, all }) => g ? (
            <button key={g.uuid} type="button" onClick={() => setChoices({ title: g.nameHi, list: all, then: (x) => { setChoices(null); pick(x) } })} className="relative flex flex-col gap-2 rounded-3xl border-2 border-primary/30 bg-card p-3 text-left shadow-sm active:scale-[0.98]">
              <Pic src={g.image ?? all.find((x) => x.image)?.image} alt={g.nameHi} className="h-24 w-full" />
              <span className="font-heading text-lg font-bold leading-tight">{g.nameHi}</span>
              <span className="flex items-center gap-1 text-base font-semibold text-primary"><Layers className="size-5" aria-hidden="true" />{all.length} तरह का</span>
              <span className={cn('text-sm', all.some((x) => x.stock > 0) ? 'text-muted-foreground' : 'font-semibold text-destructive')}>{all.some((x) => x.stock > 0) ? 'दबाकर चुनें' : 'माल खत्म'}</span>
            </button>
          ) : (
            <button key={p.uuid} type="button" onClick={() => (ticked ? tick(p.uuid) : pick(p))} aria-pressed={ticked ? ticked.has(p.uuid) : undefined} className={cn('relative flex flex-col gap-2 rounded-3xl bg-card p-3 text-left shadow-sm active:scale-[0.98]', ticked?.has(p.uuid) && 'ring-4 ring-primary')}>
              {ticked && <span aria-hidden="true" className="absolute left-3 top-3 rounded-full bg-card text-primary shadow">{ticked.has(p.uuid) ? <CheckCircle2 className="size-9 fill-primary text-primary-foreground" /> : <Circle className="size-9" />}</span>}
              <Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="h-24 w-full" />
              {p.favorite && <Star className="absolute right-4 top-4 size-5 fill-accent text-accent" aria-hidden="true" />}
              <span className="font-heading text-lg font-bold leading-tight">{p.nameHi}</span>
              {priceFor(p, customer) > 0 ? <span className="text-base"><strong className="tabular">{rupees(priceFor(p, customer))}</strong> / {priceUnit(p)}</span> : <strong className="text-base text-destructive">भाव लिखें</strong>}
              <span className={cn('text-sm', p.stock <= p.minStock ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{p.stock <= 0 ? 'माल खत्म' : `${qtyLabel(p, p.stock)} बचा`}</span>
            </button>)}</More>
        </div>
        {products && !visible.length && <Empty>{offFound.length && can('product.manage') ? 'यह सामान इस स्क्रीन से हटाया हुआ है' : all?.length ? 'यह सामान नहीं मिला' : 'अभी कोई सामान नहीं जोड़ा'}{can('product.manage') && !offFound.length && <button type="button" onClick={() => go({ name: 'library', add: 'product', q: query || undefined })} className="mx-auto mt-3 flex min-h-12 items-center gap-2 font-bold text-primary"><Plus className="size-6" aria-hidden="true" />नया सामान जोड़ें</button>}</Empty>}
        {!ticked && offFound.length > 0 && can('product.manage') && <BigButton variant="outline" onClick={() => setOpen('off')}><RotateCcw className="size-6" aria-hidden="true" />हटाया हुआ वापस लाएँ ({offFound.length})</BigButton>}
        {!ticked && !!visible.length && !query && can('product.manage') && <BigButton variant="outline" onClick={() => go({ name: 'library', setup: 'start' })}><Plus className="size-6" aria-hidden="true" />और सामान दुकान में जोड़ें</BigButton>}
      </div>

      {ticked && (
        <div className="fixed inset-x-0 bottom-20 z-20 mx-auto grid max-w-3xl grid-cols-[auto_1fr] gap-2 p-3 md:bottom-0 md:left-56">
          <BigButton variant="outline" className="shadow-xl" onClick={() => setTicked(null)}>रहने दें</BigButton>
          <BigButton className="shadow-xl" disabled={busy || !ticked.size} onClick={async () => { if (await run(() => setOffBill([...ticked], true), `${ticked.size} सामान यहाँ से हट गए`)) { setTicked(null); setQuery('') } }}>{ticked.size} सामान हटाएँ</BigButton>
        </div>
      )}
      {!ticked && cart.lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-20 z-20 mx-auto max-w-3xl p-3 md:bottom-0 md:left-56">
          <BigButton className="w-full justify-between shadow-xl" onClick={() => setOpen('cart')}><span>{cart.lines.length} सामान</span><span className="text-2xl tabular">{rupees(t.total)}</span><span>बिल देखें</span></BigButton>
        </div>
      )}

      {ask && <AskPrice p={ask} onClose={() => setAsk(null)} onDone={(p) => { setAsk(null); setPicked(p) }} />}
      <QuantitySheet product={picked} pricePaise={picked ? priceFor(picked, customer) : 0} precision={Number(shop?.settings.weighing_precision_g ?? 5)} onClose={() => setPicked(null)} onAdd={add} />
      <Sheet open={!!choices} onClose={() => setChoices(null)} title={choices?.title ?? 'कौन सा?'}><div className="grid grid-cols-2 gap-3">{choices?.list.slice(0, 30).map((p) => <VariantCard key={p.uuid} p={p.pricePaise === priceFor(p, customer) ? p : { ...p, pricePaise: priceFor(p, customer) }} photo={p.familyPhoto} onClick={() => choices.then(p)} />)}</div></Sheet>
      <Sheet open={open === 'misc'} onClose={() => setOpen(null)} title="बिना सूची का सामान"><Misc onAdd={(l) => { setCart({ ...cart, lines: [...cart.lines, l] }); setOpen(null) }} /></Sheet>
      <Sheet open={open === 'held'} onClose={() => setOpen(null)} title="रुके हुए बिल">
        <div className="flex flex-col gap-2">
          {held?.map((h) => <div key={h.id} className="flex gap-2"><div className="flex-1"><Row title={h.label} sub={`${(h.data as Cart).lines.length} सामान`} right={rupees(billTotals((h.data as Cart).lines, toPaise((h.data as Cart).discount)).total)} onClick={async () => { if (cart.lines.length) await hold(); await db.carts.delete(h.id); setCart(h.data as Cart); setOpen('cart') }} /></div>
            <button type="button" aria-label={`${h.label} हटाएँ`} onClick={() => void db.carts.delete(h.id)} className="flex size-14 items-center justify-center self-center rounded-2xl bg-muted"><Trash2 className="size-6" aria-hidden="true" /></button></div>)}
          {!held?.length && <Empty>कोई बिल रुका नहीं है</Empty>}
        </div>
      </Sheet>

      <Sheet open={open === 'off'} onClose={() => setOpen(null)} title="यहाँ से हटाए हुए सामान">{open === 'off' && <OffBill products={off} start={query} />}</Sheet>
      <Sheet open={open === 'calc'} onClose={() => setOpen(null)} title="कैलकुलेटर">
        <Calculator products={products ?? []} lines={cart.lines} total={t.total} priceFor={(p) => priceFor(p, customer)} onQty={setQty} onStock={me && canRoute(me, { name: 'stock' }) ? () => go({ name: 'stock' }) : undefined} onEdit={setEditing} onClear={() => setCart(EMPTY)} onBill={() => setOpen('cart')} onPay={() => setOpen('pay')}
          onOther={(paise) => setCart({ ...cart, lines: [...cart.lines, { key: crypto.randomUUID(), name: 'अन्य सामान', mode: 'packed', qtyBase: 1, qtyLabel: '1 पीस', unitPricePaise: paise, discountPaise: 0, free: false, costPaise: null }] })} />
      </Sheet>
      <Sheet open={open === 'cart'} onClose={() => setOpen(null)} title="बिल">
        <div className="flex flex-col gap-3">
          {cart.lines.map((l) => (
            <div key={l.key} className="flex items-center gap-2 rounded-2xl border-2 p-2">
              <button type="button" onClick={() => setEditing(l)} className="min-h-14 flex-1 text-left"><span className="block font-heading text-lg font-bold">{l.name}{l.free && ' (मुफ्त)'}</span><span className="text-muted-foreground">{l.qtyLabel} × {rupees(l.unitPricePaise)}{l.discountPaise > 0 && ` − ${rupees(l.discountPaise)}`}</span></button>
              <span className="font-heading text-xl font-bold tabular">{rupees(lineAmount(l))}</span>
              <button type="button" aria-label={`${l.name} हटाएँ`} onClick={() => setCart({ ...cart, lines: cart.lines.filter((x) => x.key !== l.key) })} className="flex size-12 items-center justify-center rounded-xl bg-muted"><Trash2 className="size-5" aria-hidden="true" /></button>
            </div>
          ))}
          {can('sale.discount') && <Rs label="पूरे बिल पर छूट" value={cart.discount} onChange={(discount) => setCart({ ...cart, discount })} />}
          <p className="flex justify-between font-heading text-3xl font-bold"><span>कुल</span><span className="tabular">{rupees(t.total)}</span></p>
          <BigButton disabled={!cart.lines.length} onClick={() => setOpen('pay')}>पैसे लें</BigButton>
          <div className="grid grid-cols-2 gap-3"><BigButton variant="outline" disabled={!cart.lines.length} onClick={() => void hold()}>बिल रोकें</BigButton><BigButton variant="outline" onClick={() => { setCart(EMPTY); setOpen(null) }}>बिल हटाएँ</BigButton></div>
        </div>
      </Sheet>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing?.name ?? ''}>{editing && <EditLine line={editing} onSave={(l) => { setCart({ ...cart, lines: cart.lines.map((x) => (x.key === l.key ? l : x)) }); setEditing(null) }} />}</Sheet>
      <Sheet open={open === 'pay'} onClose={() => setOpen('cart')} title="पैसे लें"><Checkout total={t.total} customer={customer} onCustomer={setCustomer} onPay={async (p) => { const id = await completeSale({ lines: cart.lines, billDiscountPaise: toPaise(cart.discount), customerUuid: cart.customerUuid, ...p }); setCart(EMPTY); setOpen(null); setDone(id) }} /></Sheet>
      <Sheet open={!!done} onClose={() => setDone(null)} title="बिल बन गया">{done && <div className="flex flex-col gap-3"><Receipt id={done} /><BigButton onClick={() => setDone(null)}>अगला ग्राहक</BigButton></div>}</Sheet>
    </div>
  )
}

function Misc({ onAdd }: { onAdd: (l: CartLine) => void }) {
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [qty, setQty] = useState('1')
  const [cost, setCost] = useState('')
  const n = Math.round(Number(qty)) || 0
  return (
    <div className="flex flex-col gap-4">
      <Text label="क्या बेचा" value={name} onChange={setName} mic />
      <Rs label="एक का भाव" value={price} onChange={setPrice} />
      <Text label="कितने" inputMode="numeric" value={qty} onChange={(v) => setQty(v.replace(/\D/g, '').slice(0, 4))} />
      <Rs label="एक की खरीद (पता हो तो)" value={cost} onChange={setCost} placeholder="पता नहीं" />
      <BigButton disabled={!name.trim() || toPaise(price) <= 0 || n < 1} onClick={() => onAdd({ key: crypto.randomUUID(), name: name.trim(), mode: 'packed', qtyBase: n, qtyLabel: `${n} पीस`, unitPricePaise: toPaise(price), discountPaise: 0, free: false, costPaise: cost === '' ? null : toPaise(cost) })}>बिल में जोड़ें · {rupees(toPaise(price) * n)}</BigButton>
    </div>
  )
}

function EditLine({ line, onSave }: { line: CartLine; onSave: (l: CartLine) => void }) {
  const { can } = useMe()
  const [qty, setQty] = useState(String(line.qtyBase))
  const [price, setPrice] = useState(String(line.unitPricePaise / 100))
  const [off, setOff] = useState(line.discountPaise ? String(line.discountPaise / 100) : '')
  const [free, setFree] = useState(line.free)
  const q = Number(qty) || 0
  const next = { ...line, qtyBase: q, qtyLabel: qtyLabel(line, q), byAmount: line.byAmount && q === line.qtyBase, unitPricePaise: toPaise(price), discountPaise: toPaise(off), free }
  return (
    <div className="flex flex-col gap-4">
      <Text label={line.mode === 'weight' ? 'मात्रा (ग्राम)' : line.mode === 'volume' ? 'मात्रा (मिली)' : 'कितने पीस'} inputMode="decimal" value={qty} onChange={(v) => setQty(v.replace(/[^\d.]/g, ''))} />
      {can('sale.price_override') && <Rs label={`इस बिल का भाव / ${priceUnit(line)}`} value={price} onChange={setPrice} />}
      {can('sale.discount') && <><Rs label="इस सामान पर छूट" value={off} onChange={setOff} /><Check label="मुफ्त दिया" checked={free} onChange={setFree} /></>}
      <BigButton disabled={q <= 0 || (!free && toPaise(price) <= 0)} onClick={() => onSave(next)}>ठीक है · {rupees(lineAmount(next))}</BigButton>
    </div>
  )
}

function Checkout({ total, customer, onCustomer, onPay }: { total: number; customer?: Customer; onCustomer: (c?: Customer) => void; onPay: (p: { payments: Tender[]; cashReceivedPaise?: number; dueDate?: string | null; note?: string }) => Promise<void> }) {
  const { can } = useMe()
  const [mode, setMode] = useState<'cash' | 'upi' | 'credit' | 'mix'>('cash')
  const [given, setGiven] = useState('')
  const [cash, setCash] = useState('')
  const [upi, setUpi] = useState('')
  const [due, setDue] = useState('')
  const [note, setNote] = useState('')
  const [picking, setPicking] = useState(false)
  const [busy, run] = useRun()
  const payments: Tender[] = mode === 'cash' ? [{ method: 'cash', paise: total }] : mode === 'upi' ? [{ method: 'upi', paise: total }] : mode === 'credit' ? [] : [{ method: 'cash', paise: toPaise(cash) }, { method: 'upi', paise: toPaise(upi) }]
  const credit = total - payments.reduce((s, p) => s + p.paise, 0)
  const over = credit > 0 && customer && customer.balancePaise + credit > customer.creditLimitPaise
  const change = toPaise(given) - total
  if (picking) return <div className="flex flex-col gap-3"><CustomerPicker allowNew={can('customer.manage')} onPick={(c) => { onCustomer(c); setPicking(false) }} /><BigButton variant="outline" onClick={() => setPicking(false)}>वापस</BigButton></div>
  return (
    <div className="flex flex-col gap-4">
      <p className="text-center font-heading text-5xl font-extrabold tabular">{rupees(total)}</p>
      <div className="grid grid-cols-2 gap-3">
        {([['cash', 'नकद'], ['upi', 'UPI'], ...(can('credit.create') ? [['credit', 'उधार']] : []), ['mix', 'थोड़ा-थोड़ा']] as ['cash' | 'upi' | 'credit' | 'mix', string][]).map(([k, l]) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={cn('flex min-h-16 items-center gap-3 rounded-2xl border-2 p-2 font-heading text-xl font-bold', mode === k ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}><img src={`/illus/${{ cash: 'pay-cash', upi: 'pay-upi', credit: 'khata', mix: 'pay-mixed' }[k]}.webp`} alt="" aria-hidden="true" width={56} height={56} className="size-14 shrink-0 rounded-xl" />{l}</button>)}
      </div>
      {mode === 'cash' && <><div className="grid grid-cols-4 gap-2">{[100, 200, 500, 2000].filter((n) => n * 100 >= total).slice(0, 4).map((n) => <button key={n} type="button" onClick={() => setGiven(String(n))} className="min-h-12 rounded-xl border-2 bg-card font-bold">₹{n}</button>)}</div><Rs label="ग्राहक ने कितने दिए" value={given} onChange={setGiven} placeholder={String(total / 100)} />{given && <p className={cn('text-center font-heading text-2xl font-bold', change < 0 && 'text-destructive')}>{change < 0 ? `${rupees(-change)} कम हैं` : `वापस दें: ${rupees(change)}`}</p>}</>}
      {mode === 'mix' && <div className="grid grid-cols-2 gap-3"><Rs label="नकद" value={cash} onChange={setCash} /><Rs label="UPI" value={upi} onChange={setUpi} /></div>}
      {mode === 'mix' && credit < 0 && <p className="font-semibold text-destructive">पैसे बिल से {rupees(-credit)} ज़्यादा हैं</p>}
      {credit > 0 && <p className="text-center text-xl font-bold text-destructive">उधार में जाएगा: {rupees(credit)}</p>}
      <button type="button" onClick={() => setPicking(true)} className="flex min-h-16 items-center gap-3 rounded-2xl border-2 bg-card px-4 text-left text-lg"><UserRound className="size-7 text-primary" aria-hidden="true" /><span className="flex-1">{customer ? <><strong>{customer.name}</strong>{customer.balancePaise > 0 && ` · पहले से ${rupees(customer.balancePaise)} बाकी`}</> : credit > 0 ? 'ग्राहक चुनें (ज़रूरी)' : 'ग्राहक चुनें (ज़रूरी नहीं)'}</span></button>
      {over && <p className="rounded-xl bg-destructive/10 p-3 font-semibold text-destructive">उधार की सीमा {rupees(customer.creditLimitPaise)} पार हो रही है</p>}
      {credit > 0 && <Field label="कब तक देंगे (ज़रूरी नहीं)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} /></Field>}
      <Text label="नोट (ज़रूरी नहीं)" value={note} onChange={setNote} />
      <BigButton disabled={busy || credit < 0 || (credit > 0 && (!customer || !can('credit.create'))) || (mode === 'cash' && !!given && change < 0)} onClick={() => void run(() => onPay({ payments, cashReceivedPaise: mode === 'cash' && given ? toPaise(given) : undefined, dueDate: due || null, note }))}>{credit > 0 ? 'बिल और उधार सेव करें' : 'पैसे मिल गए'}</BigButton>
    </div>
  )
}
