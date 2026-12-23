'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, Images, Loader2, Mic } from 'lucide-react'
import { toast } from 'sonner'
import { saveProduct } from '@/lib/actions'
import { db, type Mode, type Product } from '@/lib/db'
import { ATTRS, lookalikes, netLabel, sizeLabel, suggest, variantName, type Attrs, type MasterVariant, type ParentView, type TypeView, type View } from '@/lib/library'
import { saveGroup } from '@/lib/library-store'
import { priceUnit, qtyLabel, rupees, toPaise } from '@/lib/money'
import { shrink } from '@/lib/photo'
import { usePrefs } from '@/lib/prefs'
import { upload, useShop } from '@/lib/sync'
import { cn } from '@/lib/utils'
import { parseItem, speak } from '@/lib/voice'
import { Check, Note, Page, Pic, Row, Select, Text, useListen, useRun } from '../kit'
import { useNav, type Route } from '../nav'
import { BigButton, Numpad, ScreenHeader } from '../shared'
import { Say } from './cards'

export type Adding =
  | { kind: 'product'; name?: string }
  | { kind: 'type'; parent: ParentView }
  | { kind: 'variant'; parent: ParentView; type?: TypeView }
  | { kind: 'master'; parent: ParentView; type: TypeView; master: MasterVariant }
type Step = 'photo' | 'name' | 'place' | 'under' | 'what' | 'unit' | 'price' | 'stock' | 'done'
const STEPS: Record<Adding['kind'], Step[]> = {
  product: ['photo', 'name', 'place', 'unit', 'price', 'stock', 'done'],
  type: ['photo', 'name', 'unit', 'price', 'stock', 'done'],
  variant: ['under', 'what', 'photo', 'price', 'stock', 'done'],
  master: ['price', 'stock', 'done'],
}
const ASK: Record<Step, string> = {
  photo: 'सामान की फोटो लें', name: 'सामान का नाम बोलें या लिखें', place: 'यह किस तरह का सामान है?', under: 'यह किस प्रकार का है?', what: 'नए में क्या अलग है?', unit: 'यह कैसे बिकता है?', price: 'कितने में खरीदा, कितने में बेचेंगे?', stock: 'अभी दुकान में कितना है?', done: 'सब ठीक है? देखकर सेव करें',
}
const big = 'flex min-h-20 items-center justify-center gap-3 rounded-3xl border-2 bg-card p-3 text-center font-heading text-xl font-bold'
const picked = 'border-primary bg-primary text-primary-foreground'

/** From the camera or from the gallery; both are stored on the shop's own server. */
export function PhotoChoice({ image, name, onDone }: { image?: string; name: string; onDone: (url: string) => void }) {
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [busy, run] = useRun()
  const take = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(async () => onDone((await upload('product', await shrink(f, 700))).url), 'फोटो लग गई') }
  return (
    <div className="flex flex-col items-center gap-3">
      <Pic key={image} src={image} alt={name || '?'} className="aspect-square w-full max-w-64" />
      <div className="grid w-full grid-cols-2 gap-3">
        <button type="button" disabled={busy} onClick={() => camera.current?.click()} className={big}>{busy ? <Loader2 className="size-7 animate-spin" aria-hidden="true" /> : <Camera className="size-7" aria-hidden="true" />}कैमरा</button>
        <button type="button" disabled={busy} onClick={() => gallery.current?.click()} className={big}><Images className="size-7" aria-hidden="true" />गैलरी</button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" aria-label="सामान की फोटो कैमरे से" onChange={take} />
      <input ref={gallery} type="file" accept="image/*" className="hidden" aria-label="सामान की फोटो गैलरी से" onChange={take} />
    </div>
  )
}

const SIZES: Record<string, number[]> = { g: [50, 100, 200, 500, 1000, 5000], ml: [100, 200, 500, 1000, 5000], pc: [2, 5, 10, 12] }
/** What one packet holds. May be left out for things sold by the piece. */
export function NetSize({ net, unit, onChange }: { net: number | null; unit: string; onChange: (net: number | null, unit: string) => void }) {
  const [text, setText] = useState('')
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="नाप">{([['g', 'वज़न'], ['ml', 'लीटर / मिली'], ['pc', 'गिनती']] as const).map(([u, l]) => <button key={u} type="button" aria-pressed={unit === u} onClick={() => { setText(''); onChange(null, u) }} className={cn('min-h-12 rounded-2xl border-2 bg-card font-semibold', unit === u && picked)}>{l}</button>)}</div>
      <div className="grid grid-cols-3 gap-2">{SIZES[unit].map((n) => <button key={n} type="button" aria-pressed={net === n} onClick={() => { setText(''); onChange(n, unit) }} className={cn('min-h-14 rounded-2xl border-2 bg-card font-heading text-lg font-bold', net === n && picked)}>{netLabel(n, unit)}</button>)}</div>
      <Text label={`दूसरा साइज़ (${unit === 'g' ? 'ग्राम' : unit === 'ml' ? 'मिली' : 'पीस'})`} inputMode="decimal" value={text} onChange={(v) => { const s = v.replace(/[^\d.]/g, '').slice(0, 7); setText(s); onChange(Number(s) || null, unit) }} />
    </div>
  )
}

/** Adds one thing in short steps. What it asks depends on where it was opened; nothing already known is asked again. */
export function Wizard({ what, view, products, onExit }: { what: Adding; view: View; products: Product[]; onExit: () => void }) {
  const { go } = useNav()
  const shop = useShop()
  const { talk } = usePrefs()
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [])
  const master = what.kind === 'master' ? what.master : undefined
  const parent = what.kind === 'product' ? undefined : what.parent
  const [type, setType] = useState<TypeView | undefined>(what.kind === 'variant' || what.kind === 'master' ? what.type : undefined)
  const steps = STEPS[what.kind].filter((s) => s !== 'under' || (what.kind === 'variant' && !what.type && what.parent.types.length > 0))
  const [at, setAt] = useState(0)
  const step = steps[at]
  const [f, setF] = useState({
    name: what.kind === 'product' ? what.name ?? '' : '', image: undefined as string | undefined, mode: master?.mode ?? (parent && what.kind !== 'type' ? 'packed' : parent?.mode ?? 'packed') as Mode, net: master?.netQty ?? null, unit: master?.netUnit ?? (parent?.mode === 'volume' ? 'ml' : 'g'), brand: master?.brand ?? '', attrs: (master?.attrs ?? {}) as Attrs,
    category: parent?.category ?? 'अन्य सामान', place: 'alone' as 'alone' | 'family' | string, cost: '', price: '', stock: '', supplier: '', pin: false, title: '',
  })
  const set = (x: Partial<typeof f>) => setF((o) => ({ ...o, ...x }))
  const [field, setField] = useState<'cost' | 'price'>('cost')
  const [shown, setShown] = useState<Set<string>>(new Set())
  const [seen, setSeen] = useState(false)
  const [busy, run] = useRun()
  const [listening, listen] = useListen((text) => { const v = parseItem(text); set({ name: v.nameHi || text, ...(v.mode ? { mode: v.mode } : {}), ...(v.price ? { price: String(v.price) } : {}), ...(v.cost ? { cost: String(v.cost) } : {}), ...(v.stock ? { stock: String(v.stock) } : {}) }); setSeen(false) })
  useEffect(() => { window.scrollTo({ top: 0 }); if (talk) speak(ASK[step]) }, [step, talk])

  const attrs = f.mode === 'packed' ? f.attrs : { ...f.attrs, packaging: undefined }
  const v = { mode: f.mode, netQty: f.mode === 'packed' ? f.net : null, netUnit: f.unit, brand: f.mode === 'packed' ? f.brand.trim() : '', attrs }
  const base = what.kind === 'product' || what.kind === 'type' ? f.name.trim() : (type ?? parent!).nameHi
  const title = f.title || variantName(base, v)
  const image = f.image ?? (master?.image || type?.image || undefined)
  const sample = image ?? type?.photo ?? parent?.photo
  const [cost, price] = [toPaise(f.cost), toPaise(f.price)]
  const unit = priceUnit(f)
  const same = products.find((p) => p.nameHi === title)
  const near = useMemo(() => (step === 'name' ? lookalikes(view, f.name, products) : null), [step, view, f.name, products])
  const nearBy = !!near && (near.products.length > 0 || (what.kind === 'product' && near.parents.length + near.types.length > 0) || near.types.some((x) => x.p.uuid === parent?.uuid))
  const homes = useMemo(() => (step === 'place' && f.name ? suggest(view, [{ nameHi: f.name, nameEn: '', aliases: [], category: '' } as unknown as Product])[0].options : []), [step, view, f.name])

  const need: Partial<Record<Step, boolean>> = { name: !!f.name.trim() && (!nearBy || seen), under: !!type, what: f.mode !== 'packed' || !!f.net || !!f.brand.trim() || Object.values(f.attrs).some((x) => x?.trim()) }
  const next = () => setAt((n) => Math.min(n + 1, steps.length - 1))
  const back = () => (at ? setAt(at - 1) : onExit())
  const leave = (r: Route) => go(r)

  const save = () => run(async () => {
    if (same) throw new Error(`"${title}" पहले से है। नाम बदलें या पुराना खोलें।`)
    let group: string | null = type?.uuid ?? parent?.uuid ?? null
    const category = homes.find((o) => o.group.uuid === f.place)?.parent.category ?? view.groups.get(f.place)?.category ?? f.category
    if (what.kind === 'type') group = await saveGroup({ level: 'type', parentUuid: parent!.uuid, nameHi: f.name, category: parent!.category, image: f.image, mode: f.mode })
    if (what.kind === 'product') group = f.place === 'family' ? await saveGroup({ level: 'parent', nameHi: f.name, category: f.category, image: f.image, mode: f.mode }) : f.place === 'alone' ? null : f.place
    const per = f.mode === 'packed' ? 1 : 1000
    await saveProduct({ nameHi: title, mode: f.mode, pricePaise: price, costPaise: cost, category, image, brand: v.brand || undefined, groupUuid: group, masterUuid: master?.uuid ?? null, netQty: v.netQty, netUnit: v.netQty ? f.unit : null, attrs: Object.fromEntries(Object.entries(attrs).filter(([, x]) => x?.trim())), openingStock: Math.round((Number(f.stock) || 0) * per), supplierUuid: f.supplier || null, favorite: f.pin, trackExpiry: false })
    toast.success(`${title} जुड़ गया`)
    if (talk) speak(`${title} जुड़ गया`)
    const g = group ? view.groups.get(group) : undefined
    leave(what.kind === 'type' ? { name: 'library', parent: parent!.uuid, type: group! } : group ? (g?.level === 'type' ? { name: 'library', parent: g.parentUuid!, type: g.uuid } : { name: 'library', parent: group }) : { name: 'library', q: title })
  })

  const head = what.kind === 'product' ? 'नया सामान जोड़ें' : what.kind === 'type' ? 'नया प्रकार जोड़ें' : what.kind === 'variant' ? 'नया वैरिएंट जोड़ें' : 'दुकान में जोड़ें'
  return (
    <div className="pb-6">
      <ScreenHeader title={head} back={back} />
      <Page>
        {parent && <div className="flex items-center gap-3"><Pic src={sample} alt={parent.nameHi} className="size-16" /><p className="font-heading text-xl font-bold">{parent.nameHi}{type && ` › ${type.nameHi}`}{master && <span className="block text-3xl font-extrabold text-primary">{sizeLabel(master)}</span>}</p></div>}
        <div>
          <div aria-hidden="true" className="flex gap-1.5">{steps.map((s, n) => <span key={s} className={cn('h-2 flex-1 rounded-full', n <= at ? 'bg-primary' : 'bg-muted')} />)}</div>
          <div className="mt-3 flex items-center gap-2"><h2 className="flex-1 font-heading text-2xl font-bold">{ASK[step]}</h2><Say text={ASK[step]} /></div>
        </div>

        {step === 'photo' && <>
          <PhotoChoice image={f.image ?? sample} name={f.name || base} onDone={(url) => set({ image: url })} />
          {what.kind === 'product' && at === 0 && <button type="button" onClick={() => leave({ name: 'product' })} className="min-h-12 rounded-xl font-semibold text-primary underline underline-offset-4">एक ही पन्ने पर सब भरें</button>}
        </>}

        {step === 'name' && <>
          <button type="button" onClick={listen} aria-pressed={listening} className={cn('flex min-h-24 items-center justify-center gap-4 rounded-3xl font-heading text-2xl font-bold', listening ? 'animate-pulse bg-destructive text-destructive-foreground' : 'bg-accent text-accent-foreground')}><Mic className="size-10" aria-hidden="true" />{listening ? 'सुन रहे हैं…' : 'नाम बोलें'}</button>
          <Text label={what.kind === 'type' ? 'प्रकार का नाम' : 'सामान का नाम'} value={f.name} onChange={(name) => { set({ name }); setSeen(false) }} />
          {near && nearBy && <section className="flex flex-col gap-2 rounded-3xl border-2 border-accent p-3" aria-label="मिलते-जुलते सामान">
            <p className="font-heading text-xl font-bold">क्या यह इनमें से है?</p>
            {near.products.map((p) => <Row key={p.uuid} icon={<Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-16" />} title={p.nameHi} sub={p.active ? 'दुकान में पहले से है' : 'बंद सामान में है'} right={p.pricePaise > 0 ? rupees(p.pricePaise) : undefined} onClick={() => leave({ name: 'product', id: p.uuid })} />)}
            {near.types.filter((x) => what.kind === 'product' || x.p.uuid === parent?.uuid).map(({ t, p }) => <Row key={t.uuid} icon={<Pic src={t.photo} alt={t.nameHi} className="size-16" />} title={t.nameHi} sub={`${p.nameHi} का प्रकार`} onClick={() => leave({ name: 'library', parent: p.uuid, type: t.uuid })} />)}
            {what.kind === 'product' && near.parents.map((p) => <Row key={p.uuid} icon={<Pic src={p.photo} alt={p.nameHi} className="size-16" />} title={p.nameHi} sub={`${p.types.length} प्रकार`} onClick={() => leave({ name: 'library', parent: p.uuid })} />)}
            <BigButton variant={seen ? 'primary' : 'outline'} onClick={() => { setSeen(true); next() }}>नहीं, यह नया है</BigButton>
          </section>}
        </>}

        {step === 'place' && <div className="flex flex-col gap-3" role="group" aria-label={ASK.place}>
          {homes.map((o) => <button key={o.group.uuid} type="button" aria-pressed={f.place === o.group.uuid} onClick={() => set({ place: o.group.uuid, category: o.parent.category })} className={cn('flex min-h-20 items-center gap-4 rounded-3xl border-2 bg-card p-3 text-left', f.place === o.group.uuid && picked)}><Pic src={o.group.image ?? o.parent.image} alt={o.group.nameHi} className="size-16" /><span className="font-heading text-xl font-bold">{o.group.nameHi} में रखें</span></button>)}
          <button type="button" aria-pressed={f.place === 'alone'} onClick={() => set({ place: 'alone' })} className={cn(big, f.place === 'alone' && picked)}>अकेला सामान है</button>
          <button type="button" aria-pressed={f.place === 'family'} onClick={() => set({ place: 'family' })} className={cn(big, f.place === 'family' && picked)}>इसके और भी प्रकार या साइज़ होंगे</button>
          {(f.place === 'alone' || f.place === 'family') && <Select label="श्रेणी" value={f.category} onChange={(category) => set({ category })}>{[...new Set([f.category, ...(shop?.categories ?? [])])].map((c) => <option key={c}>{c}</option>)}</Select>}
        </div>}

        {step === 'under' && parent && <div className="grid grid-cols-2 gap-3">{parent.types.map((t) => <button key={t.uuid} type="button" aria-pressed={type?.uuid === t.uuid} onClick={() => { setType(t); next() }} className={cn('flex flex-col gap-2 rounded-3xl border-2 bg-card p-3 text-left', type?.uuid === t.uuid && 'border-primary')}><Pic src={t.photo} alt={t.nameHi} className="aspect-square w-full" /><span className="font-heading text-lg font-bold">{t.nameHi}</span></button>)}</div>}

        {step === 'what' && <>
          <div className="grid grid-cols-2 gap-3" role="group" aria-label="कैसा माल">{([['packed', 'पैकेट / पीस'], [parent?.mode === 'volume' || type?.mode === 'volume' ? 'volume' : 'weight', 'खुला माल']] as [Mode, string][]).map(([m, l]) => <button key={m} type="button" aria-pressed={f.mode === m} onClick={() => set({ mode: m })} className={cn(big, f.mode === m && picked)}>{l}</button>)}</div>
          <div className="grid grid-cols-2 gap-2">
            {([...(f.mode === 'packed' ? [['net', 'नया साइज़ / वज़न'], ['brand', 'नया ब्रांड']] : []), ...ATTRS.filter(([k]) => f.mode === 'packed' || k !== 'packaging').map(([k, l]) => [k, l])] as [string, string][]).map(([k, l]) => <button key={k} type="button" aria-expanded={shown.has(k)} onClick={() => setShown((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n })} className={cn('min-h-14 rounded-2xl border-2 bg-card px-2 text-lg font-semibold', shown.has(k) && 'border-primary text-primary')}>{shown.has(k) ? '− ' : '+ '}{l}</button>)}
          </div>
          {f.mode === 'packed' && shown.has('net') && <NetSize net={f.net} unit={f.unit} onChange={(net, u) => set({ net, unit: u })} />}
          {f.mode === 'packed' && shown.has('brand') && <Text label="ब्रांड का नाम" value={f.brand} onChange={(brand) => set({ brand })} mic />}
          {ATTRS.filter(([k]) => shown.has(k) && (f.mode === 'packed' || k !== 'packaging')).map(([k, l, hint]) => <Text key={k} label={l} placeholder={hint} value={f.attrs[k] ?? ''} onChange={(x) => set({ attrs: { ...f.attrs, [k]: x.slice(0, 60) } })} mic />)}
        </>}

        {step === 'unit' && <>
          <div className="flex flex-col gap-3" role="group" aria-label={ASK.unit}>{([['weight', 'तौलकर (किलो)'], ['volume', 'नापकर (लीटर)'], ['packed', 'पैकेट / पीस']] as [Mode, string][]).map(([m, l]) => <button key={m} type="button" aria-pressed={f.mode === m} onClick={() => set({ mode: m })} className={cn(big, f.mode === m && picked)}>{l}</button>)}</div>
          {f.mode === 'packed' && <><p className="text-lg font-semibold">एक पैकेट में कितना (पता हो तो)</p><NetSize net={f.net} unit={f.unit} onChange={(net, u) => set({ net, unit: u })} /></>}
        </>}

        {step === 'price' && <>
          <div className="grid grid-cols-2 gap-3" role="group" aria-label="कौन सा भाव">{([['cost', 'खरीद भाव'], ['price', 'बेचने का भाव']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={field === k} onClick={() => setField(k)} className={cn('rounded-3xl border-2 bg-card p-3 text-left', field === k && 'border-primary')}><span className="block text-base font-semibold">{l} / {unit}</span><span className="font-heading text-3xl font-extrabold tabular">{f[k] ? `₹${f[k]}` : '—'}</span></button>)}</div>
          <Numpad key={field} label={`${field === 'cost' ? 'खरीद भाव' : 'बेचने का भाव'} (1 ${unit})`} value={f[field]} onChange={(x) => set({ [field]: x })} />
          <Margin cost={cost} price={price} unit={unit} />
        </>}

        {step === 'stock' && <Numpad label="पता न हो तो खाली छोड़ें" unit={unit} value={f.stock} onChange={(stock) => set({ stock })} />}

        {step === 'done' && <>
          <div className="flex flex-col gap-3 rounded-3xl bg-card p-4 shadow-sm">
            <div className="flex items-center gap-4"><Pic src={sample} alt={title} className="size-24 shrink-0" /><p className="flex-1 font-heading text-2xl font-bold">{title}</p><Say text={`${title}. खरीद ${cost / 100} रुपये. बेचने का भाव ${price / 100} रुपये. माल ${f.stock || 0} ${unit}`} /></div>
            <dl className="grid grid-cols-3 gap-2 text-center">{[['खरीद', cost ? rupees(cost) : 'पता नहीं'], ['बेचेंगे', price ? rupees(price) : 'बाकी'], ['माल', qtyLabel(f, Math.round((Number(f.stock) || 0) * (f.mode === 'packed' ? 1 : 1000)))]].map(([k, x]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-heading text-xl font-bold tabular">{x}</dd></div>)}</dl>
          </div>
          <Margin cost={cost} price={price} unit={unit} />
          {price <= 0 && <Note>बेचने का भाव नहीं लिखा। सेव हो जाएगा, पर बिल में तब दिखेगा जब भाव लिखेंगे।</Note>}
          {same && <Note bad>"{title}" पहले से है। <button type="button" className="min-h-11 underline" onClick={() => leave({ name: 'product', id: same.uuid })}>उसे खोलें</button></Note>}
          <Text label="दुकान में नाम" value={title} onChange={(x) => set({ title: x })} mic />
          {!!suppliers?.length && <Select label="किससे खरीदते हैं (ज़रूरी नहीं)" value={f.supplier} onChange={(supplier) => set({ supplier })}><option value="">कोई नहीं</option>{suppliers.map((s) => <option key={s.uuid} value={s.uuid}>{s.name}</option>)}</Select>}
          <Check label="बिल में सबसे ऊपर रखें" checked={f.pin} onChange={(pin) => set({ pin })} />
          <BigButton disabled={busy || !!same || !title} onClick={() => void save()}>सेव करें</BigButton>
        </>}

        {step !== 'done' && step !== 'under' && !(step === 'name' && nearBy && !seen) && <BigButton disabled={need[step] === false} onClick={() => { if (step === 'price' && field === 'cost' && !f.price) return setField('price'); next() }}>{step === 'photo' && !f.image && what.kind !== 'variant' ? 'फोटो बाद में' : step === 'stock' && !f.stock ? 'माल बाद में लिखेंगे' : step === 'price' && field === 'price' && !price ? 'भाव बाद में लिखेंगे' : 'आगे'}</BigButton>}
      </Page>
    </div>
  )
}

function Margin({ cost, price, unit }: { cost: number; price: number; unit: string }) {
  if (cost <= 0 || price <= 0) return null
  return price < cost ? <Note bad>बेचने का भाव खरीद से कम है, घाटा होगा</Note> : <p className="text-center text-lg">एक {unit} पर कमाई: <strong>{rupees(price - cost)}</strong> ({Math.round(((price - cost) * 100) / price)}%)</p>
}
