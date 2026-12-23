'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { db, type Product } from '@/lib/db'
import { searchLibrary, sizeLabel, variantName, type MasterVariant, type ParentView, type TypeView } from '@/lib/library'
import { useLibrary } from '@/lib/library-store'
import { qtyLabel, rupees } from '@/lib/money'
import { productFields, search } from '@/lib/search'
import { post } from '@/lib/sync'
import { findIn } from '@/lib/voice'
import { Chips, More, Pic, Row, SearchBox, useProducts, useRun } from '../kit'
import { useMe } from '../me'

const H = ({ children }: { children: ReactNode }) => <h3 className="font-heading text-lg font-bold">{children}</h3>

/** Every item of the shop, and below them the whole shared library: what is picked there is put into the shop first. */
export function AnyProductPicker({ onPick }: { onPick: (p: Product) => void }) {
  const mine = useProducts()
  const { can } = useMe()
  const data = useLibrary()
  const [q, setQ] = useState('')
  const [shelf, setShelf] = useState('सब')
  const [open, setOpen] = useState<ParentView | null>(null)
  const [busy, run] = useRun()
  const shown = useMemo(() => search((mine ?? []).filter((p) => q || shelf === 'सब' || p.category === shelf), q, productFields), [mine, q, shelf])
  const view = can('product.manage') ? data?.view : undefined
  const shelves = useMemo(() => ['सब', ...new Set((view?.parents ?? []).map((p) => p.category))], [view])
  const found = useMemo(() => {
    if (!view) return { parents: [] as ParentView[], types: [] as { t: TypeView; p: ParentView }[] }
    if (!q.trim()) return { parents: view.parents.filter((p) => shelf === 'सब' || p.category === shelf), types: [] }
    const f = searchLibrary(view, q, undefined, findIn)
    return { parents: f.parents, types: f.types.filter((x) => !f.parents.includes(x.p)) }
  }, [view, q, shelf])

  const take = (t: TypeView, v: MasterVariant) => run(async () => {
    const r = await post('product.activate', { masters: [v.uuid] })
    const name = variantName(t.nameHi, v)
    const p = (r.added[0] && (await db.products.get(r.added[0]))) || (await db.products.filter((x) => x.masterUuid === v.uuid || x.nameHi === name).first())
    if (!p) throw new Error('सामान जुड़ गया, पर दिखा नहीं। फिर से खोजें')
    if (!p.active) throw new Error(`"${p.nameHi}" बंद है। "दुकान का माल" में जाकर चालू करें`)
    onPick(p)
  })

  if (open) return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={() => setOpen(null)} className="flex min-h-12 items-center gap-2 self-start font-semibold text-primary"><ChevronLeft className="size-6" aria-hidden="true" />सारा सामान</button>
      <h3 className="font-heading text-xl font-bold">{open.nameHi}: कौन सा?</h3>
      {open.products.filter((p) => p.active).map((p) => <Row key={p.uuid} icon={<Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-12" />} title={p.nameHi} sub="दुकान में है" right={qtyLabel(p, p.stock)} onClick={() => onPick(p)} />)}
      {open.types.map((t) => {
        const left = t.masters.filter((m) => !m.product)
        return left.length > 0 && (
          <div key={t.uuid} className="flex flex-col gap-2 rounded-2xl border-2 p-3">
            <span className="flex items-center gap-3"><Pic src={t.photo ?? open.photo} alt={t.nameHi} className="size-12" /><strong className="font-heading text-lg">{t.nameHi}</strong></span>
            <span className="flex flex-wrap gap-2">{left.map(({ v }) => <button key={v.uuid} type="button" disabled={busy} aria-label={`${t.nameHi} ${sizeLabel(v)}`} onClick={() => void take(t, v)} className="min-h-12 rounded-full border-2 bg-card px-4 font-semibold disabled:opacity-40">{sizeLabel(v)}</button>)}</span>
          </div>
        )
      })}
    </div>
  )
  return (
    <div className="flex flex-col gap-3">
      <SearchBox value={q} onChange={setQ} placeholder="सामान खोजें" />
      {!q && shelves.length > 1 && <Chips label="श्रेणी" options={shelves.map((c) => [c, c] as const)} value={shelf} onChange={setShelf} />}
      {shown.length > 0 && <H>आपकी दुकान में</H>}
      <More key={`m${q}${shelf}`} list={shown} step={20}>{(p) => <Row key={p.uuid} icon={<Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-12" />} title={p.nameHi} sub={`${qtyLabel(p, p.stock)} बचा`} right={p.pricePaise > 0 ? rupees(p.pricePaise) : undefined} onClick={() => onPick(p)} />}</More>
      {found.parents.length + found.types.length > 0 && <H>पूरी सूची से (चुनते ही दुकान में जुड़ेगा)</H>}
      <More key={`l${q}${shelf}`} list={found.parents} step={30}>{(p) => <Row key={p.uuid} icon={<Pic src={p.photo} alt={p.nameHi} className="size-12" />} title={p.nameHi} sub={p.types.length > 1 ? `${p.types.length} प्रकार` : undefined} onClick={() => setOpen(p)} />}</More>
      <More key={`t${q}`} list={found.types} step={20}>{({ t, p }) => <Row key={t.uuid} icon={<Pic src={t.photo ?? p.photo} alt={t.nameHi} className="size-12" />} title={t.nameHi} sub={p.nameHi} onClick={() => setOpen(p)} />}</More>
      {mine && !shown.length && !found.parents.length && !found.types.length && <p className="p-4 text-center text-muted-foreground">यह सामान सूची में नहीं है</p>}
    </div>
  )
}
