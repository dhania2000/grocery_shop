'use client'

import { useEffect, useMemo, useState } from 'react'
import { Boxes, ListChecks, PackagePlus, Pencil, Plus, Shapes } from 'lucide-react'
import type { Product } from '@/lib/db'
import { ATTRS, cleanQuery, netLabel, searchLibrary, sizeLabel, smallLabel, stateOf, suggest, type Cat, type Group, type MasterVariant, type ParentView, type Library, type TypeView, type View } from '@/lib/library'
import { markProduct, placeProducts, saveGroup, useCategories, useLibrary } from '@/lib/library-store'
import { fromPaise, priceUnit, qtyLabel, rupees } from '@/lib/money'
import { getJson, post } from '@/lib/sync'
import { findIn, speak, spokenSize } from '@/lib/voice'
import { cn } from '@/lib/utils'
import { Badge, BigCard, Grid, Say, VariantCard } from '../library/cards'
import { Setup, unpriced } from '../library/setup'
import { PhotoChoice, Wizard, type Adding } from '../library/wizard'
import { Check, Chips, Confirm, Empty, More, Note, Page, Pic, Row, SearchBox, Select, Spin, Text, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { DeleteProduct, RemoveButton } from '../remove'
import { BigButton, ScreenHeader, Sheet } from '../shared'

const count = (l: { active: boolean }[]) => l.filter((p) => p.active).length
const has = (n: number, state?: string) => (n ? `${n} दुकान में${state === 'empty' ? ', माल खत्म' : ''}` : 'अभी दुकान में नहीं')

export function LibraryScreen({ parent, type, q, add, setup }: { parent?: string; type?: string; q?: string; add?: 'product' | 'type' | 'variant'; setup?: 'start' | 'fill' }) {
  const lib = useLibrary()
  const { go } = useNav()
  const { can } = useMe()
  const [adding, setAdding] = useState<Adding | null>(null)
  if (!lib) return <div><ScreenHeader title="सामान की लाइब्रेरी" back={{ name: 'home' }} /><Spin /></div>
  const { view, products } = lib
  const p = parent ? view.parents.find((x) => x.uuid === parent) : undefined
  const t = type ? p?.types.find((x) => x.uuid === type) : undefined
  const what: Adding | null = adding ?? (!can('product.manage') || !add ? null : add === 'product' ? { kind: 'product', name: q } : !p ? null : add === 'type' ? { kind: 'type', parent: p } : { kind: 'variant', parent: p, type: t })
  const start = (a: Adding) => { setAdding(a); window.scrollTo({ top: 0 }) }
  if (what) return <Wizard what={what} view={view} products={products} onExit={() => (adding ? setAdding(null) : go(p ? { name: 'library', parent: p.uuid, type } : { name: 'library' }))} />
  if (setup && can('product.manage')) return <Setup view={view} lib={lib.lib} products={products} start={setup === 'fill' ? 'fill' : undefined} />
  // One kind only: no screen in between that has a single card on it.
  if (p && (t ?? single(p))) return <TypeScreen p={p} t={(t ?? single(p))!} view={view} onAdd={start} />
  if (p) return <ParentScreen p={p} view={view} onAdd={start} />
  return <Shelves view={view} lib={lib.lib} extra={lib.extra} products={products} ready={lib.ready} query={q ?? ''} onAdd={start} />
}

/* ---------------- all parent products ---------------- */

const single = (p: ParentView) => (p.types.length === 1 && !p.direct.length ? p.types[0] : undefined)
function Shelves({ view, lib, products, ready, query, extra, onAdd }: { view: View; lib?: Library; extra: string[]; products: Product[]; ready: boolean; query: string; onAdd: (a: Adding) => void }) {
  const { go } = useNav()
  const { can } = useMe()
  const [q, setQ] = useState(query)
  const [cat, setCat] = useState('सब')
  const [open, setOpen] = useState<Product | null>(null)
  const [tool, setTool] = useState<'arrange' | 'more' | null>(null)
  const manage = can('product.manage')
  const cats = useMemo(() => {
    const used = new Set([...view.parents.map((p) => p.category), ...view.ungrouped.map((p) => p.category)])
    return ['सब', 'मेरी दुकान में', ...new Set([...(lib?.cats ?? []).map((c) => c.hi).filter((c) => used.has(c)), ...used])]
  }, [lib, view])
  const order = useMemo(() => new Map(cats.map((c, n) => [c, n])), [cats])
  const place = (c: string) => order.get(c) ?? 999
  const shown = view.parents.filter((p) => cat === 'सब' || (cat === 'मेरी दुकान में' ? count(p.products) : p.category === cat)).sort((a, b) => place(a.category) - place(b.category) || a.sort - b.sort)
  const alone = view.ungrouped.filter((p) => p.active && (cat === 'सब' || cat === 'मेरी दुकान में' || p.category === cat))
  // Things from another shelf that belong here too, such as sendha salt among the fasting foods.
  const also = useMemo(() => {
    const want = new Set(lib?.cats?.find((c) => c.hi === cat)?.also)
    return want.size ? view.parents.flatMap((p): { p: ParentView; t?: TypeView }[] => (want.has(p.uuid) ? [{ p }] : p.types.filter((t) => want.has(t.uuid)).map((t) => ({ p, t })))) : []
  }, [lib, cat, view])
  const found = useMemo(() => {
    if (!q.trim()) return null
    const f = searchLibrary(view, q, spokenSize(q), findIn)
    return { ...f, types: f.types.filter((x) => !single(x.p) || x.t.nameHi !== x.p.nameHi || !f.parents.includes(x.p)) }
  }, [q, view])
  const left = unpriced(products).length
  const sized = !!found && spokenSize(q) !== undefined && found.products.length + found.masters.length > 0
  const hits = found && [...found.products.map((p) => p.nameHi), ...found.types.map((x) => x.t.nameHi), ...found.parents.map((p) => p.nameHi)]
  const openProduct = products.find((p) => p.uuid === open?.uuid)

  return (
    <div className="pb-6">
      <ScreenHeader title="सामान की लाइब्रेरी" back={{ name: 'home' }} />
      <Page>
        <SearchBox value={q} onChange={setQ} placeholder="सामान, ब्रांड या साइज़ खोजें" />
        {manage && <BigButton variant="accent" onClick={() => onAdd({ kind: 'product', name: found && !hits!.length ? cleanQuery(q) : undefined })}><PackagePlus className="size-7" aria-hidden="true" />नया सामान जोड़ें</BigButton>}
        {manage && ready && !found && <BigButton variant="outline" onClick={() => go({ name: 'library', setup: 'start' })}><ListChecks className="size-7" aria-hidden="true" />एक साथ बहुत सारा सामान चुनें</BigButton>}
        {manage && !found && left > 0 && <BigButton variant="outline" onClick={() => go({ name: 'library', setup: 'fill' })}>भाव भरें ({left} बाकी)</BigButton>}
        {!ready && <Note>सबकी सूची अभी इस फ़ोन पर नहीं आई। इंटरनेट चालू रखें, अपने-आप आ जाएगी।</Note>}
        {found ? (
          <div className="flex flex-col gap-4">
            {hits!.length > 1 && <BigButton variant="outline" onClick={() => speak(`${hits!.length} मिले. ${hits!.slice(0, 8).join('. ')}`)}>मिले हुए नाम सुनें ({hits!.length})</BigButton>}
            {found.parents.length > 0 && <div className={cn('flex flex-col gap-4', sized && 'order-last')}><H>मुख्य सामान</H><Grid>{found.parents.slice(0, 12).map((p) => <ParentCard key={p.uuid} p={p} />)}</Grid></div>}
            {found.types.length > 0 && <div className={cn('flex flex-col gap-4', sized && 'order-last')}><H>प्रकार</H><Grid>{found.types.slice(0, 24).map(({ t, p }) => <TypeCard key={t.uuid} t={t} p={p} />)}</Grid></div>}
            {found.products.length > 0 && <><H>दुकान में</H><Grid>{found.products.slice(0, 24).map((p) => <VariantCard key={p.uuid} p={p} photo={photoOf(view, p)} onClick={() => setOpen(p)} />)}</Grid></>}
            {found.masters.length > 0 && <><H>जोड़ सकते हैं</H><Grid>{found.masters.slice(0, 24).map(({ v, t }) => <MasterCard key={v.uuid} v={v} t={t} onClick={manage ? () => onAdd({ kind: 'master', parent: view.parents.find((p) => p.uuid === t.parentUuid)!, type: t, master: v }) : undefined} />)}</Grid></>}
            {!hits!.length && !found.masters.length && <Empty>"{cleanQuery(q)}" नहीं मिला{manage && '। ऊपर से नया जोड़ सकते हैं।'}</Empty>}
          </div>
        ) : (
          <>
            <Chips label="श्रेणी" options={cats.map((c) => [c, c] as const)} value={cat} onChange={setCat} />
            {manage && ready && view.ungrouped.length > 0 && <button type="button" onClick={() => setTool('arrange')} className="flex min-h-16 items-center gap-3 rounded-3xl border-2 border-dashed border-primary p-3 text-left text-lg font-semibold"><Shapes className="size-7 shrink-0 text-primary" aria-hidden="true" />{view.ungrouped.length} सामान अभी किसी प्रकार में नहीं हैं। देखकर रखें।</button>}
            <Grid>
              <More key={cat} list={[...(cat === 'सब' ? [] : alone), ...shown, ...also, ...(cat === 'सब' ? alone : [])]}>{(x) => ('p' in x ? (x.t ? <TypeCard key={x.t.uuid} t={x.t} p={x.p} /> : <ParentCard key={x.p.uuid} p={x.p} />) : 'types' in x ? <ParentCard key={x.uuid} p={x} /> : <VariantCard key={x.uuid} p={x} onClick={() => setOpen(x)} />)}</More>
            </Grid>
            {!shown.length && !alone.length && !also.length && <Empty>यहाँ अभी कुछ नहीं</Empty>}
            {manage && <BigButton variant="outline" onClick={() => setTool('more')}>छुपाए हुए और भेजे गए सामान</BigButton>}
          </>
        )}
      </Page>
      <Sheet open={!!openProduct} onClose={() => setOpen(null)} title={openProduct?.nameHi ?? ''}>{openProduct && <ProductSheet p={openProduct} view={view} products={products} onClose={() => setOpen(null)} />}</Sheet>
      <Sheet open={tool === 'arrange'} onClose={() => setTool(null)} title="सामान सही जगह रखें">{tool === 'arrange' && <Arrange view={view} onDone={() => setTool(null)} />}</Sheet>
      <Sheet open={tool === 'more'} onClose={() => setTool(null)} title="छुपाए हुए और भेजे गए">{tool === 'more' && <Extras view={view} cats={lib?.cats ?? []} extra={extra} onOpen={(g) => go(g.level === 'parent' ? { name: 'library', parent: g.uuid } : { name: 'library', parent: g.parentUuid ?? undefined, type: g.uuid })} />}</Sheet>
    </div>
  )
}
const H = ({ children }: { children: string }) => <h2 className="font-heading text-xl font-bold">{children}</h2>
const photoOf = (view: View, p: Product) => { const g = p.groupUuid ? view.groups.get(p.groupUuid) : undefined; return g?.image ?? (g?.parentUuid ? view.groups.get(g.parentUuid)?.image : undefined) }

function ParentCard({ p }: { p: ParentView }) {
  const { go } = useNav()
  const n = count(p.products)
  const state = stateOf(p.products, p.types.some((t) => t.masters.length > 0))
  return <BigCard photo={p.photo} sample={p.sample} name={p.nameHi} say={p.nameHi} sub={<>{p.nameEn && <span className="block">{p.nameEn}</span>}{p.types.length} प्रकार</>} badge={<Badge state={state} text={has(n, state)} />} onClick={() => go({ name: 'library', parent: p.uuid })} />
}
function TypeCard({ t, p }: { t: TypeView; p: ParentView }) {
  const { go } = useNav()
  const n = count(t.products)
  const state = stateOf(t.products, t.masters.length > 0)
  return <BigCard photo={t.photo} sample={t.sample} name={t.nameHi} say={t.nameHi} sub={t.nameEn} badge={<Badge state={state} text={state === 'added' ? has(n) : undefined} />} onClick={() => go({ name: 'library', parent: p.uuid, type: t.uuid })} />
}
function MasterCard({ v, t, onClick }: { v: MasterVariant; t: TypeView; onClick?: () => void }) {
  return <BigCard photo={v.image ?? t.photo} sample={!v.image && t.sample} big={sizeLabel(v)} name={t.nameHi} sub={smallLabel(v)} say={`${t.nameHi} ${sizeLabel(v)}`} badge={<Badge state="master" text={onClick ? 'दुकान में जोड़ें' : 'दुकान में नहीं है'} />} onClick={onClick ?? (() => speak('यह दुकान में नहीं है'))} />
}

/* ---------------- one parent ---------------- */

function Hero({ g, photo, sample, onEdit }: { g: Group; photo?: string; sample: boolean; onEdit?: () => void }) {
  return (
    <div className="flex items-center gap-4 rounded-3xl bg-card p-4 shadow-sm">
      <div className="shrink-0"><Pic key={photo} src={photo} alt={g.nameHi} className="size-32" />{sample && <span className="block text-center text-sm text-muted-foreground">{photo ? 'नमूना फोटो' : 'फोटो बाकी'}</span>}</div>
      <div className="min-w-0 flex-1"><p className="break-words font-heading text-2xl font-extrabold leading-tight">{g.nameHi}</p>{g.nameEn && <p className="text-muted-foreground">{g.nameEn}</p>}<p className="text-muted-foreground">{g.category}</p>
        <div className="mt-2 flex gap-2"><Say text={g.nameHi} />{onEdit && <button type="button" aria-label="नाम और फोटो बदलें" onClick={onEdit} className="flex size-11 items-center justify-center rounded-full border-2 bg-card text-primary"><Pencil className="size-5" aria-hidden="true" /></button>}</div></div>
    </div>
  )
}
function Goods({ list, photo, view, title }: { list: Product[]; photo?: string; view: View; title: string }) {
  const { products } = useLibrary() ?? { products: [] }
  const [open, setOpen] = useState<string | null>(null)
  const p = products.find((x) => x.uuid === open)
  const on = list.filter((x) => x.active)
  const off = list.filter((x) => !x.active)
  return (
    <>
      {on.length > 0 && <><H>{title}</H><Grid>{on.map((x) => <VariantCard key={x.uuid} p={x} photo={photoOf(view, x) ?? photo} onClick={() => setOpen(x.uuid)} />)}</Grid></>}
      {off.length > 0 && <details className="rounded-2xl border-2 bg-card p-3"><summary className="min-h-10 cursor-pointer text-lg font-semibold">बंद सामान ({off.length})</summary><div className="mt-3"><Grid>{off.map((x) => <VariantCard key={x.uuid} p={x} photo={photo} onClick={() => setOpen(x.uuid)} />)}</Grid></div></details>}
      <Sheet open={!!p} onClose={() => setOpen(null)} title={p?.nameHi ?? ''}>{p && <ProductSheet p={p} view={view} products={products} onClose={() => setOpen(null)} />}</Sheet>
    </>
  )
}

function ParentScreen({ p, view, onAdd }: { p: ParentView; view: View; onAdd: (a: Adding) => void }) {
  const { can } = useMe()
  const [edit, setEdit] = useState(false)
  const manage = can('product.manage')
  return (
    <div className="pb-6">
      <ScreenHeader title={p.nameHi} back={{ name: 'library' }} />
      <Page>
        <Hero g={p} photo={p.photo} sample={p.sample} onEdit={manage ? () => setEdit(true) : undefined} />
        {!p.active && <Note>यह छुपाया हुआ है</Note>}
        {p.types.length > 0 && <><H>प्रकार चुनें</H><Grid>{p.types.map((t) => <TypeCard key={t.uuid} t={t} p={p} />)}</Grid></>}
        <Goods list={p.products} photo={p.photo} view={view} title="दुकान में चालू" />
        {!p.products.length && !p.types.length && <Empty>इसमें अभी कुछ नहीं है</Empty>}
        {manage && <>
          <BigButton variant="outline" onClick={() => onAdd({ kind: 'type', parent: p })}><Shapes className="size-6" aria-hidden="true" />नया प्रकार जोड़ें</BigButton>
          <BigButton variant="outline" onClick={() => onAdd({ kind: 'variant', parent: p })}><Boxes className="size-6" aria-hidden="true" />नया वैरिएंट जोड़ें</BigButton>
        </>}
      </Page>
      <Sheet open={edit} onClose={() => setEdit(false)} title={`${p.nameHi} बदलें`}>{edit && <EditGroup g={p} view={view} busyWith={count(p.products)} onDone={() => setEdit(false)} />}</Sheet>
    </div>
  )
}

/* ---------------- one type ---------------- */

function TypeScreen({ p, t, view, onAdd }: { p: ParentView; t: TypeView; view: View; onAdd: (a: Adding) => void }) {
  const { can } = useMe()
  const [edit, setEdit] = useState(false)
  const manage = can('product.manage')
  const only = single(p)?.uuid === t.uuid
  const g = only ? p : t
  const rest = t.masters.filter((m) => !m.product)
  return (
    <div className="pb-6">
      <ScreenHeader title={g.nameHi} back={only ? { name: 'library' } : { name: 'library', parent: p.uuid }} />
      <Page>
        <Hero g={g} photo={t.photo} sample={t.sample} onEdit={manage ? () => setEdit(true) : undefined} />
        <Goods list={t.products} photo={t.photo} view={view} title="दुकान में चालू" />
        {rest.length > 0 && <><H>सूची में है, दुकान में जोड़ें</H><Grid>{rest.map(({ v }) => <MasterCard key={v.uuid} v={v} t={t} onClick={manage ? () => onAdd({ kind: 'master', parent: p, type: t, master: v }) : undefined} />)}</Grid></>}
        {!rest.length && !t.products.length && <Empty>इसमें अभी कुछ नहीं है</Empty>}
        {manage && <BigButton variant="accent" onClick={() => onAdd({ kind: 'variant', parent: p, type: t })}><Plus className="size-6" aria-hidden="true" />नया वैरिएंट जोड़ें</BigButton>}
        {manage && only && <BigButton variant="outline" onClick={() => onAdd({ kind: 'type', parent: p })}><Shapes className="size-6" aria-hidden="true" />नया प्रकार जोड़ें</BigButton>}
      </Page>
      <Sheet open={edit} onClose={() => setEdit(false)} title={`${g.nameHi} बदलें`}>{edit && <EditGroup g={g} view={view} busyWith={count(t.products)} onDone={() => setEdit(false)} />}</Sheet>
    </div>
  )
}

function EditGroup({ g, view, busyWith, onDone }: { g: Group; view: View; busyWith: number; onDone: () => void }) {
  const { go } = useNav()
  const cats = useCategories(g.category)
  // The card may be showing its parent's photo; only a photo of its own is kept.
  const now = view.groups.get(g.uuid) ?? g
  const [f, setF] = useState({ nameHi: now.nameHi, nameEn: now.nameEn ?? '', roman: now.roman ?? '', aliases: now.aliases.join(', '), category: now.category, image: now.image, parentUuid: now.parentUuid })
  const [busy, run] = useRun()
  const save = async (active = now.active) => {
    if (!(await run(() => saveGroup({ ...now, ...f, active, aliases: f.aliases.split(/[,،\n]/).map((a) => a.trim()).filter(Boolean).slice(0, 30) }), active === now.active ? 'बदल गया' : active ? 'फिर से चालू' : 'छुपा दिया'))) return
    onDone()
    if (g.level === 'type') go(active ? { name: 'library', parent: f.parentUuid!, type: g.uuid } : { name: 'library', parent: f.parentUuid! })
    else if (!active) go({ name: 'library' })
  }
  return (
    <div className="flex flex-col gap-4">
      <PhotoChoice image={f.image} name={f.nameHi} onDone={(image) => setF((x) => ({ ...x, image }))} />
      <Text label="नाम" value={f.nameHi} onChange={(nameHi) => setF({ ...f, nameHi })} mic />
      <Text lang="en" label="अंग्रेज़ी नाम" value={f.nameEn} onChange={(nameEn) => setF({ ...f, nameEn })} />
      <Text lang="en" label="बोलचाल का नाम (अंग्रेज़ी अक्षरों में)" value={f.roman} onChange={(roman) => setF({ ...f, roman })} placeholder="cheeni" />
      <Text label="दूसरे नाम (कॉमा लगाकर)" value={f.aliases} onChange={(aliases) => setF({ ...f, aliases })} mic />
      {g.level === 'type' ? <Select label="किस मुख्य सामान में" value={f.parentUuid ?? ''} onChange={(parentUuid) => setF({ ...f, parentUuid })}>{view.parents.map((p) => <option key={p.uuid} value={p.uuid}>{p.nameHi}</option>)}</Select>
        : <Select label="श्रेणी" value={f.category} onChange={(category) => setF({ ...f, category })}>{cats.map((c) => <option key={c}>{c}</option>)}</Select>}
      <BigButton disabled={busy || !f.nameHi.trim()} onClick={() => void save()}>सेव करें</BigButton>
      {now.active ? (busyWith ? <p className="text-muted-foreground">इसमें {busyWith} सामान चालू हैं, इसलिए इसे छुपा नहीं सकते। पहले उन्हें बंद करें।</p> : <BigButton variant="outline" disabled={busy} onClick={() => void save(false)}>लाइब्रेरी से छुपाएँ</BigButton>) : <BigButton variant="accent" disabled={busy} onClick={() => void save(true)}>फिर से चालू करें</BigButton>}
      {now.own && <Offer group={g.uuid} />}
      {now.own && !busyWith && <RemoveButton label={g.level === 'type' ? 'यह प्रकार हटाएँ' : 'यह मुख्य सामान हटाएँ'} title={`${now.nameHi} हटाएँ?`} onYes={() => post('group.delete', { uuid: g.uuid })} onDone={() => { onDone(); go(g.level === 'type' ? { name: 'library', parent: now.parentUuid! } : { name: 'library' }) }}><p className="text-lg">यह आपका बनाया हुआ है और हमेशा के लिए हट जाएगा।</p></RemoveButton>}
    </div>
  )
}
const Offer = ({ group, product }: { group?: string; product?: string }) => {
  const [busy, run] = useRun()
  return <BigButton variant="outline" disabled={busy} onClick={() => void run(() => post('library.propose', { groupUuid: group ?? null, productUuid: product ?? null }), 'भेज दिया। मंज़ूर होने पर सबको दिखेगा।')}>सबकी सूची के लिए भेजें</BigButton>
}

/* ---------------- one sellable item ---------------- */

function ProductSheet({ p, view, products, onClose }: { p: Product; view: View; products: Product[]; onClose: () => void }) {
  const { go } = useNav()
  const { can } = useMe()
  const [ask, setAsk] = useState(false)
  const [repack, setRepack] = useState(false)
  const [busy, run] = useRun()
  const manage = can('product.manage')
  const g = p.groupUuid ? view.groups.get(p.groupUuid) : undefined
  const family = g?.parentUuid ?? g?.uuid
  const others = products.filter((x) => { const o = x.groupUuid ? view.groups.get(x.groupUuid) : undefined; return x.uuid !== p.uuid && x.active && o && (o.parentUuid ?? o.uuid) === family && unitOf(x) && unitOf(x) === unitOf(p) })
  if (repack) return <Repack from={p} to={others} onDone={onClose} />
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4"><Pic src={p.image ?? photoOf(view, p)} alt={p.nameHi} className="size-28 shrink-0" /><div><p className="font-heading text-4xl font-extrabold text-primary">{sizeLabel(p)}</p><p className="text-lg text-muted-foreground">{smallLabel(p)}</p><Say text={`${p.nameHi}, ${qtyLabel(p, p.stock)} बचा`} /></div></div>
      <dl className="grid grid-cols-2 gap-3 text-lg">
        <div><dt className="text-muted-foreground">भाव / {priceUnit(p)}</dt><dd className="font-heading text-2xl font-bold tabular">{p.pricePaise > 0 ? rupees(p.pricePaise) : 'बाकी'}</dd></div>
        <div><dt className="text-muted-foreground">बचा</dt><dd className="font-heading text-2xl font-bold">{qtyLabel(p, p.stock)}</dd></div>
        {can('product.view_cost') && <div><dt className="text-muted-foreground">औसत खरीद</dt><dd className="font-heading text-2xl font-bold tabular">{p.costPaise ? rupees(p.costPaise) : 'पता नहीं'}</dd></div>}
      </dl>
      {ATTRS.some(([k]) => p.attrs?.[k]) && <p className="text-lg">{ATTRS.filter(([k]) => p.attrs?.[k]).map(([k, l]) => `${l}: ${p.attrs![k]}`).join(' · ')}</p>}
      {manage && <BigButton onClick={() => go({ name: 'product', id: p.uuid })}>भाव, फोटो, नाम बदलें</BigButton>}
      {can('purchase.manage') && <BigButton variant="accent" onClick={() => go({ name: 'purchase' })}>माल आया</BigButton>}
      {can('stock.adjust') && others.length > 0 && p.stock > 0 && <BigButton variant="outline" onClick={() => setRepack(true)}>{p.mode === 'packed' ? 'पैकेट खोलकर दूसरा बनाएँ' : 'खुले माल के पैकेट बनाएँ'}</BigButton>}
      {manage && <>
        <Check label="बिल में सबसे ऊपर रखें" checked={p.favorite} onChange={(favorite) => void run(() => markProduct(p.uuid, { favorite }))} />
        {p.active ? <BigButton variant="outline" onClick={() => setAsk(true)}>इसे बेचना बंद करें</BigButton> : <BigButton variant="accent" disabled={busy} onClick={() => void run(() => markProduct(p.uuid, { active: true }), 'फिर से चालू')}>फिर से चालू करें</BigButton>}
        {p.groupUuid && !p.masterUuid && <Offer product={p.uuid} />}
        <DeleteProduct p={p} onDone={onClose} />
      </>}
      <Confirm open={ask} onClose={() => setAsk(false)} title="बेचना बंद करें?" yes="हाँ, बंद करें" onYes={() => markProduct(p.uuid, { active: false })}><p className="text-lg">{p.nameHi} बिल में नहीं दिखेगा। पुराने बिल और हिसाब वैसे ही रहेंगे। बाद में फिर चालू कर सकते हैं।{p.stock > 0 && ` अभी ${qtyLabel(p, p.stock)} माल बचा है।`}</p></Confirm>
    </div>
  )
}

/** What the thing is measured in, once its packet is opened. */
const unitOf = (p: Product) => (p.mode === 'weight' ? 'g' : p.mode === 'volume' ? 'ml' : p.netQty ? p.netUnit : null)
const hold = (p: Product) => (p.mode === 'packed' ? p.netQty ?? 0 : 1)
function Repack({ from, to, onDone }: { from: Product; to: Product[]; onDone: () => void }) {
  const [target, setTarget] = useState(to[0])
  const per = (p: Product) => (p.mode === 'packed' ? 1 : 1000)
  const [used, setUsed] = useState('')
  const [made, setMade] = useState('')
  const [busy, run] = useRun()
  const use = Math.round((Number(used) || 0) * per(from))
  const can = (t: Product, u: number) => { const n = (u * hold(from)) / hold(t); return t.mode === 'packed' ? Math.floor(n + 1e-9) : n }
  const make = made === '' ? can(target, use) : Math.round((Number(made) || 0) * per(target))
  const left = use * hold(from) - make * hold(target)
  const clean = (v: string) => v.replace(/[^\d.]/g, '')
  return (
    <div className="flex flex-col gap-4">
      <p className="text-lg">{from.nameHi}: <strong>{qtyLabel(from, from.stock)}</strong> बचा है</p>
      <Text label={`इसमें से कितना लिया (${priceUnit(from)})`} inputMode="decimal" value={used} onChange={(v) => { setUsed(clean(v)); setMade('') }} />
      <Select label="क्या बनाया" value={target.uuid} onChange={(u) => { setTarget(to.find((x) => x.uuid === u)!); setMade('') }}>{to.map((x) => <option key={x.uuid} value={x.uuid}>{x.nameHi}</option>)}</Select>
      <Text label={`कितना बना (${priceUnit(target)})`} inputMode="decimal" value={made === '' ? fromPaise(Math.round((make / per(target)) * 100)) : made} onChange={(v) => setMade(clean(v))} />
      {left > 0 && make > 0 && <Note>{netLabel(left, unitOf(from))} कम निकलेगा (गिरा या छीजन)। उसकी कीमत बने हुए माल में जुड़ जाएगी।</Note>}
      {left < -0.001 && <Note bad>इतने माल से इतना नहीं बन सकता</Note>}
      {use > from.stock && <Note bad>इतना माल दुकान में नहीं है</Note>}
      <BigButton disabled={busy || use <= 0 || make <= 0 || left < -0.001 || use > from.stock} onClick={async () => { if (await run(() => post('stock.repack', { fromUuid: from.uuid, fromQty: use, toUuid: target.uuid, toQty: make }), 'माल बदल गया')) onDone() }}>{qtyLabel(from, use)} से {qtyLabel(target, make)} बनाएँ</BigButton>
    </div>
  )
}

/* ---------------- placing the items a shop already had ---------------- */

function Arrange({ view, onDone }: { view: View; onDone: () => void }) {
  const list = useMemo(() => suggest(view), [view])
  const [pick, setPick] = useState<Record<string, string>>({})
  const [busy, run] = useRun()
  // The clear ones are filled in; whatever could be two things is left for a person to choose.
  useEffect(() => setPick(Object.fromEntries(list.filter((s) => s.sure).map((s) => [s.product.uuid, s.options[0].group.uuid]))), [list])
  const items = Object.entries(pick).filter(([, g]) => g).map(([productUuid, groupUuid]) => ({ productUuid, groupUuid }))
  return (
    <div className="flex flex-col gap-4">
      <p className="text-lg">देखें कि हर सामान सही जगह जा रहा है। इससे स्टॉक, भाव, पुराने बिल और हिसाब में कुछ नहीं बदलता।</p>
      <More list={list} step={30}>{({ product: p, options }) => (
        <div key={p.uuid} className="flex items-center gap-3 rounded-2xl border-2 p-2">
          <Pic src={p.image} alt={p.nameHi} className="size-16 shrink-0" />
          <div className="min-w-0 flex-1"><p className="font-heading text-lg font-bold">{p.nameHi}</p>
            <select aria-label={`${p.nameHi} कहाँ रखें`} value={pick[p.uuid] ?? ''} onChange={(e) => setPick({ ...pick, [p.uuid]: e.target.value })} className="min-h-12 w-full rounded-xl border-2 bg-card px-2 text-base">
              <option value="">{options.length ? 'चुनें, या ऐसे ही रहने दें' : 'ऐसे ही रहने दें'}</option>
              {options.map((o) => <option key={o.group.uuid} value={o.group.uuid}>{o.group.uuid === o.parent.uuid ? o.parent.nameHi : `${o.parent.nameHi} › ${o.group.nameHi}`}</option>)}
              {options.length === 0 && view.parents.map((g) => <option key={g.uuid} value={g.uuid}>{g.nameHi}</option>)}
            </select></div>
        </div>)}</More>
      <BigButton disabled={busy || !items.length} onClick={async () => { if (await run(() => placeProducts(items), `${items.length} सामान रख दिए`)) onDone() }}>{items.length} सामान रखें</BigButton>
    </div>
  )
}

/* ---------------- hidden groups and the shared list's waiting room ---------------- */

type Review = { id: number; status: 'pending' | 'approved' | 'rejected'; note: string | null; mine: boolean; name: string; level: 'parent' | 'type' | 'variant'; category: string | null; image: string | null; parent: string | null }
const LEVEL = { parent: 'मुख्य सामान', type: 'प्रकार', variant: 'वैरिएंट' }
const STATUS = { pending: 'देखना बाकी', approved: 'मंज़ूर', rejected: 'नहीं माना' }
function Extras({ view, cats, extra, onOpen }: { view: View; cats: Cat[]; extra: string[]; onOpen: (g: Group) => void }) {
  const { can } = useMe()
  const [data, setData] = useState<{ host: boolean; list: Review[] } | null>(null)
  const [error, setError] = useState('')
  const [busy, run] = useRun()
  const load = () => getJson('/api/query?kind=library-reviews').then(setData, (e) => setError(e.message))
  useEffect(() => { void load() }, [])
  const decide = (id: number, approve: boolean) => run(async () => { await post('library.decide', { id, approve }); await load() }, approve ? 'सबकी सूची में जुड़ गया' : 'मना कर दिया')
  return (
    <div className="flex flex-col gap-4">
      {can('settings.manage') && cats.filter((c) => c.optional).map((c) => <Check key={c.code} label={`${c.hi} भी बेचते हैं`} checked={extra.includes(c.code)} onChange={(v) => void run(() => post('settings.save', { settings: { library_optional: (v ? [...extra, c.code] : extra.filter((x) => x !== c.code)).join(',') } }), v ? 'सूची में आ गया' : 'सूची से हट गया')} />)}
      <H>छुपाए हुए</H>
      {view.hidden.map((g) => <Row key={g.uuid} icon={<Pic src={g.image} alt={g.nameHi} className="size-12" />} title={g.nameHi} sub={LEVEL[g.level]} right={<span className="text-base">चालू करें</span>} onClick={async () => { if (await run(() => saveGroup({ ...g, active: true }), 'फिर से चालू')) onOpen(g) }} />)}
      {!view.hidden.length && <p className="text-muted-foreground">कुछ छुपाया नहीं है</p>}
      <H>सबकी सूची के लिए</H>
      {error && <Note bad>{error}</Note>}
      {data?.list.map((r) => (
        <div key={r.id} className="flex flex-col gap-2 rounded-2xl border-2 p-2">
          <Row icon={<Pic src={r.image ?? undefined} alt={r.name} className="size-14" />} title={r.name} sub={[LEVEL[r.level], r.parent, r.category].filter(Boolean).join(' · ')} right={<span className="text-base">{STATUS[r.status]}</span>} rightSub={r.note ?? undefined} />
          {data.host && r.status === 'pending' && can('settings.manage') && <div className="grid grid-cols-2 gap-2"><BigButton disabled={busy} onClick={() => void decide(r.id, true)}>मंज़ूर</BigButton><BigButton variant="outline" disabled={busy} onClick={() => void decide(r.id, false)}>नहीं</BigButton></div>}
        </div>))}
      {data && !data.list.length && <p className="text-muted-foreground">कुछ भेजा नहीं गया</p>}
    </div>
  )
}
