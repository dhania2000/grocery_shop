'use client'

import { useMemo, useState } from 'react'
import { CheckCircle2, Circle, ListChecks, Mic, PackageCheck, SlidersHorizontal, Store } from 'lucide-react'
import { toast } from 'sonner'
import { fillProducts } from '@/lib/actions'
import type { Product } from '@/lib/db'
import { chooseFirst, groupFields, searchLibrary, sizeLabel, type Library, type Pack, type ParentView, type TypeView, type View } from '@/lib/library'
import { marginPrice, priceUnit, rupees, toPaise } from '@/lib/money'
import { usePrefs } from '@/lib/prefs'
import { post } from '@/lib/sync'
import { cn } from '@/lib/utils'
import { findIn, parseItem, speak, tokens } from '@/lib/voice'
import { Chips, Empty, More, Note, Page, Pic, Row, Rs, SearchBox, Text, useListen, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { BigButton, Numpad, ScreenHeader, Sheet } from '../shared'
import { Grid, Say } from './cards'

export const unpriced = (products: Product[]) => products.filter((p) => p.active && p.pricePaise <= 0)

/** Filling a new shop: a ready-made list or free choice, a look over it, and then prices. Nothing is added before the last yes. */
export function Setup({ view, lib, products, start }: { view: View; lib?: Library; products: Product[]; start?: 'fill' }) {
  const { go } = useNav()
  const [pack, setPack] = useState<Pack | 'own' | null>(null)
  const [fill, setFill] = useState(start === 'fill')
  const left = unpriced(products).length
  if (fill) return <Fill products={products} onDone={() => go({ name: 'library' })} />
  if (pack) return <Choose view={view} lib={lib} pack={pack === 'own' ? undefined : pack} onBack={() => setPack(null)} onDone={() => { setFill(true); window.scrollTo({ top: 0 }) }} />
  return (
    <div className="pb-6">
      <ScreenHeader title="दुकान जल्दी तैयार करें" back={{ name: 'library' }} />
      <Page>
        {left > 0 && <BigButton variant="accent" onClick={() => setFill(true)}><ListChecks className="size-7" aria-hidden="true" />भाव भरें ({left} बाकी)</BigButton>}
        <p className="text-lg">आपकी दुकान कैसी है? चुनने के बाद हर सामान देखकर रख या हटा सकते हैं। अभी कुछ नहीं जुड़ेगा।</p>
        {!lib?.packs && <Note>सूची अभी इस फ़ोन पर नहीं आई। इंटरनेट चालू रखें, अपने-आप आ जाएगी।</Note>}
        {lib?.packs?.map((p) => <Row key={p.code} icon={<Store className="size-9 shrink-0 text-primary" aria-hidden="true" />} title={p.hi} sub={`${p.items.length} सामान`} onClick={() => { setPack(p); window.scrollTo({ top: 0 }) }} />)}
        {lib && <BigButton variant="outline" onClick={() => setPack('own')}>खुद फोटो देखकर चुनें</BigButton>}
      </Page>
    </div>
  )
}

const free = (t: TypeView) => t.masters.filter((m) => !m.product).map((m) => m.v)

function Choose({ view, lib, pack, onBack, onDone }: { view: View; lib?: Library; pack?: Pack; onBack: () => void; onDone: () => void }) {
  const first = pack?.first ?? 'loose'
  const [on, setOn] = useState(() => {
    const s = new Set<string>()
    const want = new Set(pack?.items)
    for (const p of view.parents) for (const [n, t] of p.types.entries()) if (want.has(t.uuid) || (n === 0 && want.has(p.uuid))) { const v = t.products.length ? undefined : chooseFirst(free(t), first); if (v) s.add(v.uuid) }
    return s
  })
  const [q, setQ] = useState('')
  const [cat, setCat] = useState(pack ? 'चुने हुए' : 'सब')
  const [open, setOpen] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const [busy, run] = useRun()
  // A card stays where it is while its tick changes, so a wrong tap can be undone.
  const [kept, setKept] = useState(on)
  const idsOf = (p: ParentView) => p.types.flatMap((t) => t.masters.map((m) => m.v.uuid))
  const list = useMemo(() => {
    const base = q.trim() ? searchLibrary(view, q, undefined, findIn) : null
    const all = base ? [...new Map([...base.parents, ...base.types.map((x) => x.p)].map((p) => [p.uuid, p])).values()] : view.parents
    return all.filter((p) => p.types.some((t) => t.masters.length) && (q.trim() || cat === 'सब' || (cat === 'चुने हुए' ? p.types.some((t) => t.masters.some((m) => kept.has(m.v.uuid))) : p.category === cat)))
  }, [view, q, cat, kept])
  const cats = useMemo(() => [...(on.size || kept.size ? ['चुने हुए'] : []), 'सब', ...(lib?.cats ?? []).map((c) => c.hi).filter((c) => view.parents.some((p) => p.category === c))], [lib, view, on.size, kept.size])
  const set = (ids: string[], add: boolean) => setOn((o) => { const n = new Set(o); for (const i of ids) if (add) n.add(i); else n.delete(i); return n })
  const toggle = (p: ParentView) => {
    const mine = idsOf(p).filter((i) => on.has(i))
    if (mine.length) return set(mine, false)
    const v = p.types.map((t) => chooseFirst(free(t), first)).find(Boolean)
    if (v) set([v.uuid], true)
    else toast.info('इसके सारे साइज़ दुकान में पहले से हैं')
  }
  const sheet = view.parents.find((p) => p.uuid === open)
  const names = useMemo(() => view.parents.flatMap((p) => p.types.flatMap((t) => t.masters.filter((m) => on.has(m.v.uuid)).map((m) => ({ id: m.v.uuid, name: t.nameHi, size: sizeLabel(m.v), photo: t.photo })))), [view, on])
  const add = () => run(async () => {
    const r = await post('product.activate', { masters: [...on] })
    toast.success(`${r.added.length} सामान दुकान में आ गए${r.skipped ? `, ${r.skipped} पहले से थे` : ''}`)
    onDone()
  })
  return (
    <div className="pb-24">
      <ScreenHeader title={pack?.hi ?? 'फोटो देखकर चुनें'} action={<BigButton variant="outline" onClick={onBack}>वापस</BigButton>} />
      <Page>
        <SearchBox value={q} onChange={setQ} placeholder="सामान खोजें" />
        {!q.trim() && <Chips label="श्रेणी" options={cats.map((c) => [c, c] as const)} value={cat} onChange={(c) => { setKept(on); setCat(c) }} />}
        <Grid><More key={cat} list={list}>{(p) => {
          const n = idsOf(p).filter((i) => on.has(i)).length
          const have = p.products.filter((x) => x.active).length
          return (
            <div key={p.uuid} className="relative">
              <button type="button" aria-pressed={n > 0} aria-label={p.nameHi} onClick={() => toggle(p)} className={cn('flex h-full w-full flex-col gap-1.5 rounded-3xl border-4 bg-card p-2 pb-14 text-left shadow-sm', n ? 'border-primary' : 'border-transparent')}>
                <Pic key={p.photo} src={p.photo} alt={p.nameHi} className="aspect-square w-full" />
                <span className="break-words font-heading text-lg font-bold leading-tight">{p.nameHi}</span>
                <span className={cn('flex items-center gap-1 text-base font-semibold', n ? 'text-primary' : 'text-muted-foreground')}>{n ? <CheckCircle2 className="size-5" aria-hidden="true" /> : <Circle className="size-5" aria-hidden="true" />}{n ? (n > 1 ? `${n} चुने` : 'चुना') : have ? 'दुकान में है' : 'नहीं चुना'}</span>
              </button>
              <Say text={p.nameHi} className="absolute right-3 top-3 shadow-sm" />
              <button type="button" aria-label={`${p.nameHi}: प्रकार और साइज़`} onClick={() => setOpen(p.uuid)} className="absolute inset-x-2 bottom-2 flex min-h-11 items-center justify-center gap-2 rounded-2xl border-2 bg-card font-semibold text-primary"><SlidersHorizontal className="size-5" aria-hidden="true" />साइज़</button>
            </div>
          )
        }}</More></Grid>
        {!list.length && <Empty>यहाँ कुछ नहीं</Empty>}
      </Page>
      {on.size > 0 && <div className="fixed inset-x-0 bottom-16 z-20 mx-auto max-w-3xl p-3 md:bottom-0 md:left-56"><BigButton className="w-full shadow-lg" onClick={() => setSure(true)}><PackageCheck className="size-7" aria-hidden="true" />{on.size} सामान दुकान में जोड़ें</BigButton></div>}
      <Sheet open={!!sheet} onClose={() => setOpen(null)} title={sheet?.nameHi ?? ''}>
        <div className="flex flex-col gap-4">
          {sheet?.types.filter((t) => t.masters.length).map((t) => (
            <section key={t.uuid} className="flex flex-col gap-2">
              <div className="flex items-center gap-3"><Pic src={t.photo} alt={t.nameHi} className="size-14" /><p className="flex-1 font-heading text-lg font-bold">{t.nameHi}</p><Say text={t.nameHi} /></div>
              <div className="flex flex-wrap gap-2">{t.masters.map(({ v, product }) => <button key={v.uuid} type="button" disabled={!!product} aria-pressed={on.has(v.uuid)} onClick={() => set([v.uuid], !on.has(v.uuid))} className={cn('min-h-12 rounded-full border-2 px-4 text-base font-semibold disabled:opacity-50', on.has(v.uuid) ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}>{sizeLabel(v)}{product && ' (है)'}</button>)}</div>
            </section>
          ))}
          <BigButton onClick={() => setOpen(null)}>ठीक है</BigButton>
        </div>
      </Sheet>
      <Sheet open={sure} onClose={() => setSure(false)} title={`${on.size} सामान जोड़ें?`}>
        <div className="flex flex-col gap-3">
          <p className="text-lg">भाव और माल अपने-आप नहीं भरेगा। जोड़ने के बाद आप लिखेंगे, तभी बिल में दिखेगा।</p>
          <BigButton disabled={busy || !on.size} onClick={() => void add()}>हाँ, जोड़ें</BigButton>
          <More list={names} step={40}>{(x) => <div key={x.id} className="flex items-center gap-3"><Pic src={x.photo} alt={x.name} className="size-12 shrink-0" /><p className="flex-1 text-lg">{x.name} <strong>{x.size}</strong></p><button type="button" aria-label={`${x.name} ${x.size} हटाएँ`} onClick={() => set([x.id], false)} className="min-h-11 rounded-xl px-3 font-semibold text-destructive">हटाएँ</button></div>}</More>
        </div>
      </Sheet>
    </div>
  )
}

/* ---------------- prices and first stock ---------------- */

type F = { cost: string; price: string; stock: string }
type Key = keyof F
const NONE: F = { cost: '', price: '', stock: '' }
const LABEL: Record<Key, string> = { cost: 'खरीद भाव', price: 'बेचने का भाव', stock: 'कितना माल है' }
const row = (p: Product, f: F, price = toPaise(f.price)) => ({ uuid: p.uuid, pricePaise: price, ...(f.cost ? { costPaise: toPaise(f.cost) } : {}), stock: p.stock === 0 ? Math.round((Number(f.stock) || 0) * (p.mode === 'packed' ? 1 : 1000)) : 0 })

function Fill({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const { can } = useMe()
  const { talk } = usePrefs()
  const [way, setWay] = useState<'one' | 'list'>('one')
  const [skip, setSkip] = useState<string[]>([])
  const [f, setF] = useState<F>(NONE)
  const [key, setKey] = useState<Key>('cost')
  const [busy, run] = useRun()
  const all = unpriced(products)
  const queue = [...all.filter((p) => !skip.includes(p.uuid)), ...all.filter((p) => skip.includes(p.uuid))]
  const p = queue[0]
  const [listening, listen] = useListen((text) => {
    const v = parseItem(text)
    const num = tokens(text).find((t) => t.num !== undefined)?.num
    // A bare number goes to the box that is open; "खरीद 40, भाव 45, माल 10" fills all three.
    if (!v.cost && !v.price && !v.stock) return num === undefined ? void toast.info('नंबर समझ नहीं आया') : setF((o) => ({ ...o, [key]: String(num) }))
    setF((o) => ({ cost: v.cost ? String(v.cost) : o.cost, price: v.price ? String(v.price) : o.price, stock: v.stock ? String(v.stock) : o.stock }))
  })
  const next = (id: string, later: boolean) => { setSkip((s) => (later ? [...s.filter((x) => x !== id), id] : s)); setF(NONE); setKey('cost') }
  const save = async () => { if (await run(() => fillProducts([row(p, f)]), `${p.nameHi}: ${rupees(toPaise(f.price))}`)) { if (talk) speak('सेव हो गया'); next(p.uuid, false) } }
  return (
    <div className="pb-6">
      <ScreenHeader title="भाव और माल भरें" action={<BigButton variant="outline" onClick={onDone}>बाद में</BigButton>} />
      <Page>
        {!p ? <><Empty>सब सामान के भाव भर गए</Empty><BigButton onClick={onDone}>लाइब्रेरी देखें</BigButton></> : <>
          <Chips label="कैसे भरें" options={[['one', 'एक-एक करके'], ['list', 'सूची में']]} value={way} onChange={setWay} />
          <p className="text-lg font-semibold">{all.length} सामान के भाव बाकी</p>
          {way === 'list' ? <FillList list={all} /> : <>
            <div className="flex items-center gap-4 rounded-3xl bg-card p-3 shadow-sm"><Pic key={p.uuid} src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-24 shrink-0" /><p className="flex-1 font-heading text-2xl font-extrabold">{p.nameHi}</p><Say text={p.nameHi} /></div>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="क्या भरना है">{(Object.keys(LABEL) as Key[]).filter((k) => k !== 'stock' || p.stock === 0).map((k) => <button key={k} type="button" aria-pressed={key === k} onClick={() => setKey(k)} className={cn('rounded-2xl border-2 bg-card p-2 text-left', key === k && 'border-primary')}><span className="block text-sm font-semibold">{LABEL[k]}</span><span className="font-heading text-xl font-extrabold tabular">{f[k] ? (k === 'stock' ? `${f[k]} ${priceUnit(p)}` : `₹${f[k]}`) : '—'}</span></button>)}</div>
            <Numpad key={p.uuid + key} label={key === 'stock' ? `अभी दुकान में ${LABEL.stock}` : `${LABEL[key]} (1 ${priceUnit(p)})`} unit={key === 'stock' ? priceUnit(p) : undefined} value={f[key]} onChange={(v) => setF({ ...f, [key]: v })} />
            <button type="button" onClick={listen} aria-pressed={listening} className={cn('flex min-h-14 items-center justify-center gap-3 rounded-2xl border-2 text-lg font-semibold', listening ? 'animate-pulse bg-destructive text-destructive-foreground' : 'bg-card text-primary')}><Mic className="size-6" aria-hidden="true" />{listening ? 'सुन रहा हूँ…' : 'बोलकर भरें: "खरीद 40, भाव 45"'}</button>
            {toPaise(f.price) > 0 && toPaise(f.cost) > toPaise(f.price) && <Note bad>बेचने का भाव खरीद से कम है, घाटा होगा</Note>}
            {key !== 'stock' && p.stock === 0 && (key === 'cost' || toPaise(f.price) > 0) ? <BigButton onClick={() => setKey(key === 'cost' ? 'price' : 'stock')}>{key === 'cost' && !f.cost ? 'खरीद भाव पता नहीं, आगे' : 'आगे'}</BigButton>
              : <BigButton disabled={busy || toPaise(f.price) <= 0} onClick={() => void save()}>सेव करके अगला</BigButton>}
            <BigButton variant="outline" onClick={() => next(p.uuid, true)}>इसे बाद में भरेंगे</BigButton>
            {!can('product.view_cost') && <p className="text-muted-foreground">खरीद भाव एक बार लिखने के बाद सिर्फ मालिक देख सकता है।</p>}
          </>}
        </>}
      </Page>
    </div>
  )
}

/** Many at once: write what each cost, and one percentage fills in the selling prices that are still empty. */
function FillList({ list }: { list: Product[] }) {
  const [rows, setRows] = useState<Record<string, F>>({})
  const [pct, setPct] = useState('')
  const [q, setQ] = useState('')
  const [busy, run] = useRun()
  const of = (p: Product) => rows[p.uuid] ?? NONE
  const price = (p: Product) => toPaise(of(p).price) || (Number(pct) > 0 ? marginPrice(toPaise(of(p).cost), Number(pct)) : 0)
  const ready = list.filter((p) => price(p) > 0)
  const shown = q.trim() ? findList(list, q) : list
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="सामान खोजें" />
      <Text label="सब पर कितना % मुनाफ़ा (ज़रूरी नहीं)" inputMode="decimal" value={pct} onChange={(v) => setPct(v.replace(/[^\d.]/g, '').slice(0, 5))} />
      <More list={shown} step={25}>{(p) => (
        <div key={p.uuid} className="flex flex-col gap-2 rounded-3xl bg-card p-3 shadow-sm">
          <div className="flex items-center gap-3"><Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-14 shrink-0" /><p className="flex-1 font-heading text-lg font-bold">{p.nameHi}</p></div>
          <div className="grid grid-cols-3 gap-2">
            <Rs label="खरीद" value={of(p).cost} onChange={(cost) => setRows({ ...rows, [p.uuid]: { ...of(p), cost } })} />
            <Rs label="बेचेंगे" value={of(p).price} placeholder={price(p) ? String(price(p) / 100) : '0'} onChange={(x) => setRows({ ...rows, [p.uuid]: { ...of(p), price: x } })} />
            {p.stock === 0 && <Text label={`माल (${priceUnit(p)})`} inputMode="decimal" value={of(p).stock} onChange={(v) => setRows({ ...rows, [p.uuid]: { ...of(p), stock: v.replace(/[^\d.]/g, '') } })} />}
          </div>
        </div>)}</More>
      <BigButton disabled={busy || !ready.length} onClick={() => void run(async () => { await fillProducts(ready.map((p) => row(p, of(p), price(p)))); setRows({}) }, `${ready.length} सामान के भाव सेव हो गए`)}>{ready.length} सामान सेव करें</BigButton>
    </>
  )
}
const findList = (list: Product[], q: string) => findIn(list, q, (p) => [...groupFields({ nameHi: p.nameHi, nameEn: p.nameEn, aliases: p.aliases }), ...(p.family ?? [])])
