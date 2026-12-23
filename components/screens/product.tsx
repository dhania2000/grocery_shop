'use client'

import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Mic } from 'lucide-react'
import { toast } from 'sonner'
import { db, type Product } from '@/lib/db'
import { saveProduct } from '@/lib/actions'
import { fromPaise, priceUnit, qtyLabel, rupees, toPaise } from '@/lib/money'
import { ATTRS, type Attrs } from '@/lib/library'
import { useCategories, useLibrary } from '@/lib/library-store'
import { scoreOf } from '@/lib/search'
import { useShop } from '@/lib/sync'
import { cn } from '@/lib/utils'
import { parseItem } from '@/lib/voice'
import { Check, Chips, Note, Page, PhotoButton, Pic, Rs, Select, Text, useListen, useProducts, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { DeleteProduct } from '../remove'
import { BigButton, ScreenHeader } from '../shared'

/** Add a new item or change one. Typing, speaking and the camera all fill the same form. */
export function ProductScreen({ id }: { id?: string }) {
  const p = useLiveQuery(async () => (id ? (await db.products.get(id)) ?? null : null), [id])
  if (p === undefined || (id && !p)) return <ScreenHeader title="सामान" back={{ name: 'stock' }} />
  return <Form key={id ?? 'new'} old={p ?? undefined} />
}

function Form({ old }: { old?: Product }) {
  const { go } = useNav()
  const { can } = useMe()
  const shop = useShop()
  const all = useProducts(true)
  const cats = useCategories(old?.category ?? 'अन्य सामान')
  const parents = useLibrary()?.view.parents
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [])
  const [f, setF] = useState({
    nameHi: old?.nameHi ?? '', nameEn: old?.nameEn ?? '', category: old?.category ?? 'अन्य सामान', mode: old?.mode ?? ('packed' as Product['mode']), image: old?.image, brand: old?.brand ?? '', aliases: old?.aliases.join(', ') ?? '',
    favorite: old?.favorite ?? false, active: old?.active ?? true, trackExpiry: old?.trackExpiry ?? false, packLabel: old?.packLabel ?? '', hsn: old?.hsn ?? '', supplierUuid: old?.supplierUuid ?? '', taxConfigId: old?.taxConfigId ? String(old.taxConfigId) : '',
    groupUuid: old?.groupUuid ?? '', netUnit: old?.netUnit ?? 'g', attrs: old?.attrs ?? ({} as Attrs),
  })
  const per = f.mode === 'packed' ? 1 : 1000
  const [n, setN] = useState({ price: fromPaise(old?.pricePaise), cost: fromPaise(old?.costPaise), mrp: fromPaise(old?.mrpPaise), whole: fromPaise(old?.wholesalePaise), stock: '', min: old?.minStock ? String(old.minStock / per) : '', reorder: old?.reorderQty ? String(old.reorderQty / per) : '', pack: old?.packQty ? String(old.packQty / per) : '', net: old?.netQty ? String(old.netQty) : '' })
  const [busy, run] = useRun()
  const set = (k: keyof typeof f) => (v: any) => setF((x) => ({ ...x, [k]: v }))
  const num = (k: keyof typeof n) => (v: string) => setN((x) => ({ ...x, [k]: v.replace(/[^\d.]/g, '') }))
  const unit = priceUnit(f)
  const twin = useMemo(() => (!old && f.nameHi.trim().length > 1 ? all?.find((p) => scoreOf(f.nameHi, [p.nameHi, p.nameEn, ...p.aliases]) === 100) : undefined), [all, f.nameHi, old])

  const [listening, listen] = useListen((text) => {
    const v = parseItem(text)
    setF((x) => ({ ...x, nameHi: v.nameHi || x.nameHi, mode: v.mode ?? x.mode }))
    const s = (a?: number) => (a === undefined ? undefined : String(a))
    setN((x) => ({ ...x, price: s(v.price) ?? x.price, cost: s(v.cost) ?? x.cost, stock: s(v.stock) ?? x.stock, min: s(v.min) ?? x.min }))
    toast.info(`सुना: "${text}"। भर दिया है, एक बार देखकर सेव करें।`, { duration: 7000 })
  })
  const save = async (again: boolean) => {
    const q = (s: string) => Math.round((Number(s) || 0) * per)
    const ok = await run(() => saveProduct({
      uuid: old?.uuid, nameHi: f.nameHi.trim(), nameEn: f.nameEn.trim(), category: f.category, mode: f.mode, image: f.image, brand: f.brand, favorite: f.favorite, active: f.active, trackExpiry: f.trackExpiry, packLabel: f.packLabel, hsn: f.hsn, supplierUuid: f.supplierUuid || null, taxConfigId: Number(f.taxConfigId) || null,
      aliases: f.aliases.split(/[,،\n]/).map((a) => a.trim()).filter(Boolean).slice(0, 30), pricePaise: toPaise(n.price), ...(can('product.view_cost') || !old ? { costPaise: toPaise(n.cost) } : {}), mrpPaise: toPaise(n.mrp) || null, wholesalePaise: toPaise(n.whole) || null, minStock: q(n.min), reorderQty: q(n.reorder), packQty: q(n.pack) || null, openingStock: q(n.stock),
      groupUuid: f.groupUuid || null, ...(f.groupUuid === (old?.groupUuid ?? '') ? {} : { masterUuid: null }), netQty: Number(n.net) || null, netUnit: Number(n.net) ? f.netUnit : null, attrs: Object.fromEntries(Object.entries(f.attrs).filter(([, v]) => v?.trim())),
    }), `${f.nameHi} सेव हो गया`)
    if (!ok) return
    if (!again) return go({ name: 'stock' })
    setF((x) => ({ ...x, nameHi: '', nameEn: '', image: undefined, brand: '', aliases: '', favorite: false }))
    setN({ price: '', cost: '', mrp: '', whole: '', stock: '', min: '', reorder: '', pack: '', net: '' })
    window.scrollTo({ top: 0 })
  }
  return (
    <div className="pb-6">
      <ScreenHeader title={old ? 'सामान बदलें' : 'नया सामान जोड़ें'} back={{ name: 'stock' }} />
      <Page>
        {!old && <button type="button" onClick={listen} aria-pressed={listening} className={cn('flex min-h-20 items-center gap-4 rounded-3xl p-4 text-left', listening ? 'animate-pulse bg-destructive text-destructive-foreground' : 'bg-accent text-accent-foreground')}><Mic className="size-10 shrink-0" aria-hidden="true" /><span><span className="block font-heading text-2xl font-bold">{listening ? 'सुन रहे हैं…' : 'बोलकर भरें'}</span><span>जैसे: "चीनी भाव 45 रुपये किलो खरीद 40 स्टॉक 50"</span></span></button>}
        <Text label="सामान का नाम" value={f.nameHi} onChange={set('nameHi')} mic />
        {twin && <Note>"{twin.nameHi}" पहले से है ({rupees(twin.pricePaise)})। <button type="button" className="underline" onClick={() => go({ name: 'product', id: twin.uuid })}>उसे खोलें</button></Note>}
        <div className="flex items-center gap-4"><Pic src={f.image} alt={f.nameHi || '?'} className="size-24" /><PhotoButton kind="product" onDone={(x) => set('image')(x.url)} label={f.image ? 'दूसरी फोटो' : 'फोटो लगाएँ'} /></div>
        <p className="-mb-2 text-base font-semibold">कैसे बिकता है</p>
        <Chips label="कैसे बिकता है" options={[['packed', 'पैकेट / पीस'], ['weight', 'तौल कर (किलो)'], ['volume', 'नाप कर (लीटर)']]} value={f.mode} onChange={(v) => { if (old && old.stock !== 0) return toast.error('माल होने पर नाप नहीं बदल सकते'); set('mode')(v) }} />
        <div className="grid grid-cols-2 gap-3">
          <Rs label={`बेचने का भाव / ${unit}`} value={n.price} onChange={num('price')} />
          {(can('product.view_cost') || !old) && <Rs label={`खरीद भाव / ${unit}`} value={n.cost} onChange={num('cost')} placeholder="पता नहीं" />}
          {!old && <Text label={`अभी कितना है (${unit})`} inputMode="decimal" value={n.stock} onChange={num('stock')} />}
          <Text label={`कितना बचे तो बताएँ (${unit})`} inputMode="decimal" value={n.min} onChange={num('min')} />
        </div>
        {toPaise(n.cost) > 0 && toPaise(n.price) > 0 && (toPaise(n.price) < toPaise(n.cost) ? <Note bad>बेचने का भाव खरीद से कम है, घाटा होगा</Note> : <p className="text-lg">एक {unit} पर कमाई: <strong>{rupees(toPaise(n.price) - toPaise(n.cost))}</strong></p>)}
        {!!parents?.length && <Select label="किस सामान का प्रकार है" value={f.groupUuid} onChange={set('groupUuid')}><option value="">अकेला सामान</option>{parents.map((g) => <optgroup key={g.uuid} label={g.nameHi}><option value={g.uuid}>{g.nameHi}</option>{g.types.map((t) => <option key={t.uuid} value={t.uuid}>{g.nameHi} › {t.nameHi}</option>)}</optgroup>)}</Select>}
        {f.mode === 'packed' && <div className="grid grid-cols-2 gap-3"><Text label="एक पैकेट में कितना" inputMode="decimal" value={n.net} onChange={num('net')} placeholder="जैसे 500" /><Select label="नाप" value={f.netUnit} onChange={set('netUnit')}><option value="g">ग्राम</option><option value="ml">मिली</option><option value="pc">पीस</option></Select></div>}
        <Select label="श्रेणी" value={f.category} onChange={set('category')}>{cats.map((c) => <option key={c}>{c}</option>)}</Select>
        <Check label="पसंद में रखें (बिल में सबसे ऊपर)" checked={f.favorite} onChange={set('favorite')} />
        <details className="rounded-2xl border-2 bg-card p-3">
          <summary className="min-h-10 cursor-pointer text-lg font-semibold">और जानकारी</summary>
          <div className="mt-3 flex flex-col gap-4">
            <Text lang="en" label="अंग्रेज़ी नाम" value={f.nameEn} onChange={set('nameEn')} />
            <Text label="दूसरे नाम (कॉमा लगाकर)" value={f.aliases} onChange={set('aliases')} mic placeholder="शक्कर, cheeni" />
            <Text label="कंपनी / ब्रांड" value={f.brand} onChange={set('brand')} mic />
            {ATTRS.map(([k, l, hint]) => <Text key={k} label={l} placeholder={hint} value={f.attrs[k] ?? ''} onChange={(v) => setF((x) => ({ ...x, attrs: { ...x.attrs, [k]: v.slice(0, 60) } }))} mic />)}
            <div className="grid grid-cols-2 gap-3">
              <Rs label="MRP" value={n.mrp} onChange={num('mrp')} />
              <Rs label="थोक भाव" value={n.whole} onChange={num('whole')} />
              <Text label="बड़ी पैकिंग का नाम" value={f.packLabel} onChange={set('packLabel')} placeholder="बोरी, कार्टन" />
              <Text label={`एक पैकिंग में (${unit})`} inputMode="decimal" value={n.pack} onChange={num('pack')} />
              <Text label={`एक बार में मंगाएँ (${unit})`} inputMode="decimal" value={n.reorder} onChange={num('reorder')} />
            </div>
            <Select label="सप्लायर" value={f.supplierUuid} onChange={set('supplierUuid')}><option value="">कोई नहीं</option>{suppliers?.map((s) => <option key={s.uuid} value={s.uuid}>{s.name}</option>)}</Select>
            <Check label="आखिरी तारीख (expiry) देखनी है" checked={f.trackExpiry} onChange={set('trackExpiry')} />
            {shop?.settings.gst_enabled === '1' && <><Select label="GST" value={f.taxConfigId} onChange={set('taxConfigId')}><option value="">नहीं</option>{shop.taxes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select><Text lang="en" label="HSN कोड" value={f.hsn} onChange={set('hsn')} maxLength={10} /></>}
            {old && <Check label="यह सामान बेचते हैं" checked={f.active} onChange={set('active')} />}
          </div>
        </details>
        {old && <p className="text-muted-foreground">अभी {qtyLabel(old, old.stock)} बचा है। माल बढ़ाने के लिए "माल खरीदें", घटाने के लिए "दुकान का माल" में जाएँ।</p>}
        {!!f.nameHi.trim() && toPaise(n.price) <= 0 && <Note>बेचने का भाव नहीं लिखा। सेव हो जाएगा, पर बिल में तब दिखेगा जब भाव लिखेंगे।</Note>}
        <BigButton disabled={busy || !f.nameHi.trim()} onClick={() => void save(false)}>सेव करें</BigButton>
        {old && <DeleteProduct p={old} onDone={() => go({ name: 'stock' })} />}
        {!old && <BigButton variant="outline" disabled={busy || !f.nameHi.trim()} onClick={() => void save(true)}>सेव करके अगला जोड़ें</BigButton>}
      </Page>
    </div>
  )
}
