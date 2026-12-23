'use client'

import { useMemo, useRef, useState } from 'react'
import { LibraryBig, PackagePlus, Truck } from 'lucide-react'
import type { Product } from '@/lib/db'
import type { Commands } from '@/lib/server/commands'
import { unitsPer } from '@/lib/core'
import { dateHi, priceUnit, qtyLabel, rupees, toPaise } from '@/lib/money'
import { productFields, search } from '@/lib/search'
import { amount, download, readTable, toCsv } from '@/lib/sheet'
import { post, useShop } from '@/lib/sync'
import { Check, Chips, Empty, More, Note, Page, Pic, Row, Rs, SearchBox, Select, Text, useProducts, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { DeleteProduct, heldQty, Removed, RemoveButton } from '../remove'
import { unpriced } from '../library/setup'
import { BigButton, Field, ScreenHeader, Sheet, inputClass } from '../shared'

type Tab = 'all' | 'low' | 'expiry' | 'off'
type Tool = 'menu' | 'count' | 'bulk' | 'import' | 'delete' | 'gone' | null

export function StockScreen() {
  const products = useProducts(true)
  const shop = useShop()
  const { go } = useNav()
  const { can } = useMe()
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<Tab>('all')
  const [open, setOpen] = useState<Product | null>(null)
  const [tool, setTool] = useState<Tool>(null)
  const soon = new Date(Date.now() + Number(shop?.settings.expiry_warning_days ?? 30) * 86400000).toISOString().slice(0, 10)
  const shown = useMemo(() => search((products ?? []).filter((p) => (tab === 'off' ? !p.active : p.active && (tab === 'all' || (tab === 'low' ? p.stock <= p.minStock : p.expiredQty > 0 || (p.nextExpiry ?? '9') <= soon)))).sort((a, b) => a.nameHi.localeCompare(b.nameHi, 'hi')), q, productFields), [products, q, tab, soon])
  const value = (products ?? []).reduce((s, p) => s + Math.max(0, p.stock + p.expiredQty) * p.costPaise / unitsPer(p.mode), 0)
  if (tool === 'count') return <Count products={products ?? []} onDone={() => setTool(null)} />
  return (
    <div>
      <ScreenHeader title="दुकान का माल" back={{ name: 'home' }} />
      <Page>
        <SearchBox value={q} onChange={setQ} placeholder="सामान खोजें" />
        <div className="grid grid-cols-2 gap-3">
          {can('product.manage') && <BigButton onClick={() => go({ name: 'library', add: 'product' })}><PackagePlus className="size-6" aria-hidden="true" />नया सामान</BigButton>}
          {can('purchase.manage') && <BigButton variant="accent" onClick={() => go({ name: 'purchase' })}><Truck className="size-6" aria-hidden="true" />माल आया</BigButton>}
        </div>
        <BigButton variant="outline" onClick={() => go({ name: 'library' })}><LibraryBig className="size-6" aria-hidden="true" />फोटो वाली लाइब्रेरी</BigButton>
        {(can('product.manage') || can('stock.adjust')) && <BigButton variant="outline" onClick={() => setTool('menu')}>गिनती, भाव बदलना, सूची चढ़ाना</BigButton>}
        {can('product.view_cost') && <p className="text-lg">कुल माल की कीमत लगभग <strong className="tabular">{rupees(Math.round(value / 100) * 100)}</strong></p>}
        <Chips label="कौन सा माल" options={[['all', 'सब'], ['low', 'कम माल'], ['expiry', 'तारीख वाला'], ['off', 'बंद सामान']]} value={tab} onChange={setTab} />
        <More list={shown}>{(p) => <Row key={p.uuid} icon={<Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-14" />} title={p.nameHi} sub={<>{p.pricePaise > 0 ? `${rupees(p.pricePaise)} / ${priceUnit(p)}` : <span className="font-semibold text-destructive">भाव लिखना बाकी</span>}{p.expiredQty > 0 && <span className="font-semibold text-destructive"> · {qtyLabel(p, p.expiredQty)} की तारीख निकली</span>}{tab === 'expiry' && p.nextExpiry && ` · ${dateHi(p.nextExpiry)}`}</>} right={qtyLabel(p, p.stock)} rightSub={p.stock <= p.minStock ? 'कम है' : undefined} tone={p.stock <= p.minStock ? 'bad' : undefined} onClick={() => setOpen(p)} />}</More>
        {products && !shown.length && <Empty>यहाँ कोई सामान नहीं</Empty>}
      </Page>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.nameHi ?? ''}>{open && <Actions p={open} onDone={() => setOpen(null)} />}</Sheet>
      <Sheet open={tool === 'menu'} onClose={() => setTool(null)} title="माल के काम">
        <div className="flex flex-col gap-3">
          {can('stock.adjust') && <BigButton variant="outline" onClick={() => setTool('count')}>माल की गिनती करें</BigButton>}
          {can('product.manage') && <><BigButton variant="outline" onClick={() => setTool('bulk')}>कई सामान का भाव बदलें</BigButton><BigButton variant="outline" onClick={() => setTool('delete')}>कई सामान एक साथ हटाएँ</BigButton><BigButton variant="outline" onClick={() => setTool('gone')}>हटाया हुआ वापस लाएँ</BigButton><BigButton variant="outline" onClick={() => setTool('import')}>Excel / CSV से सूची चढ़ाएँ</BigButton></>}
          {can('data.export') && <BigButton variant="outline" onClick={() => download('samaan.csv', toCsv([HEAD, ...(products ?? []).map((p) => [p.nameHi, p.nameEn, p.category, MODE_TEXT[p.mode], p.pricePaise / 100, can('product.view_cost') ? p.costPaise / 100 : '', p.stock / unitsPer(p.mode), p.minStock / unitsPer(p.mode), (p.mrpPaise ?? 0) / 100, p.brand ?? '', p.aliases.join('; ')])]))}>सूची डाउनलोड करें</BigButton>}
        </div>
      </Sheet>
      <Sheet open={tool === 'bulk'} onClose={() => setTool(null)} title="भाव बदलें">{tool === 'bulk' && <Bulk products={(products ?? []).filter((p) => p.active)} onDone={() => setTool(null)} />}</Sheet>
      <Sheet open={tool === 'delete'} onClose={() => setTool(null)} title="कई सामान हटाएँ">{tool === 'delete' && <DeleteMany products={products ?? []} onDone={() => setTool(null)} />}</Sheet>
      <Sheet open={tool === 'gone'} onClose={() => setTool(null)} title="हटाई हुई चीज़ें">{tool === 'gone' && <div className="flex flex-col gap-3"><Removed /></div>}</Sheet>
      <Sheet open={tool === 'import'} onClose={() => setTool(null)} title="सूची चढ़ाएँ">{tool === 'import' && <Import products={products ?? []} onDone={() => setTool(null)} />}</Sheet>
    </div>
  )
}

const REASON = [['damage', 'खराब हुआ'], ['expiry', 'तारीख निकली'], ['theft', 'चोरी / गुम'], ['own_use', 'घर में लिया'], ['correction', 'गिनती का सुधार'], ['other', 'दूसरा']] as const
function Actions({ p, onDone }: { p: Product; onDone: () => void }) {
  const { can } = useMe()
  const { go } = useNav()
  const [view, setView] = useState<'less' | 'offer' | null>(null)
  const [reason, setReason] = useState<(typeof REASON)[number][0]>(p.expiredQty > 0 ? 'expiry' : 'damage')
  const [up, setUp] = useState(false)
  const [qty, setQty] = useState(p.expiredQty > 0 ? String(p.expiredQty / unitsPer(p.mode)) : '')
  const [note, setNote] = useState('')
  const [price, setPrice] = useState('')
  const [until, setUntil] = useState('')
  const [busy, run] = useRun()
  const change = Math.round((Number(qty) || 0) * unitsPer(p.mode)) * (up ? 1 : -1)
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 text-lg">
        <div><dt className="text-muted-foreground">बेच सकते हैं</dt><dd className="font-heading text-2xl font-bold">{qtyLabel(p, p.stock)}</dd></div>
        <div><dt className="text-muted-foreground">भाव</dt><dd className="font-heading text-2xl font-bold">{rupees(p.pricePaise)} / {priceUnit(p)}</dd></div>
        {can('product.view_cost') && <div><dt className="text-muted-foreground">औसत खरीद</dt><dd className="font-heading text-2xl font-bold">{p.costPaise ? rupees(p.costPaise) : 'पता नहीं'}</dd></div>}
        {p.expiredQty > 0 && <div><dt className="text-destructive">तारीख निकली</dt><dd className="font-heading text-2xl font-bold text-destructive">{qtyLabel(p, p.expiredQty)}</dd></div>}
      </dl>
      {can('product.manage') && <><BigButton variant="outline" onClick={() => go({ name: 'product', id: p.uuid })}>नाम, फोटो, भाव बदलें</BigButton><BigButton variant="outline" onClick={() => setView(view === 'offer' ? null : 'offer')}>कुछ दिन का सस्ता भाव</BigButton></>}
      {view === 'offer' && <div className="flex flex-col gap-3 rounded-2xl border-2 p-3"><Rs label={`सस्ता भाव / ${priceUnit(p)}`} value={price} onChange={setPrice} /><Field label="कब तक"><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={inputClass} /></Field><BigButton disabled={busy || !until || toPaise(price) <= 0} onClick={async () => { if (await run(() => post('product.offer', { productUuid: p.uuid, pricePaise: toPaise(price), until }), 'सस्ता भाव चालू')) onDone() }}>चालू करें</BigButton></div>}
      {can('product.manage') && unpriced([p]).length > 0 && <BigButton onClick={() => go({ name: 'library', setup: 'fill' })}>भाव भरें</BigButton>}
      {can('stock.adjust') && <BigButton variant="outline" onClick={() => setView(view === 'less' ? null : 'less')}>खराब, गुम या घर में लिया</BigButton>}
      {view === 'less' && (
        <div className="flex flex-col gap-3 rounded-2xl border-2 p-3">
          <Chips label="क्या हुआ" options={REASON} value={reason} onChange={(r) => { setReason(r); if (r !== 'correction') setUp(false) }} />
          {reason === 'correction' && <Check label="माल ज़्यादा निकला (बढ़ाएँ)" checked={up} onChange={setUp} />}
          <Text label={`कितना (${priceUnit(p)})`} inputMode="decimal" value={qty} onChange={(v) => setQty(v.replace(/[^\d.]/g, ''))} />
          <Text label="नोट" value={note} onChange={setNote} mic />
          <BigButton variant="danger" disabled={busy || change === 0} onClick={async () => { if (await run(() => post('stock.adjust', { productUuid: p.uuid, change, reason, note: note || null }), 'सेव हो गया')) onDone() }}>{up ? 'बढ़ाएँ' : 'घटाएँ'}</BigButton>
        </div>
      )}
      <DeleteProduct p={p} onDone={onDone} />
    </div>
  )
}

function Count({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const [q, setQ] = useState('')
  const [n, setN] = useState<Record<string, string>>({})
  const [busy, run] = useRun()
  const list = search(products.filter((p) => p.active), q, productFields)
  const items = Object.entries(n).filter(([, v]) => v !== '').map(([productUuid, v]) => ({ productUuid, counted: Math.round(Number(v) * unitsPer(products.find((p) => p.uuid === productUuid)!.mode)) }))
  return (
    <div className="pb-24">
      <ScreenHeader title="माल की गिनती" back={{ name: 'stock' }} action={<BigButton variant="outline" onClick={onDone}>बंद</BigButton>} />
      <Page>
        <p className="text-lg">जो गिना, सिर्फ वही लिखें। खाली छोड़ा हुआ नहीं बदलेगा।</p>
        <SearchBox value={q} onChange={setQ} placeholder="सामान खोजें" />
        <More list={list}>{(p) => { const has = p.stock + p.expiredQty; const diff = n[p.uuid] ? Math.round(Number(n[p.uuid]) * unitsPer(p.mode)) - has : 0; return (
          <label key={p.uuid} className="flex items-center gap-3 rounded-2xl bg-card p-3 shadow-sm"><span className="flex-1"><span className="block font-heading text-lg font-bold">{p.nameHi}</span><span className="text-muted-foreground">हिसाब में {qtyLabel(p, has)}</span>{diff !== 0 && <span className="block font-semibold text-destructive">{diff > 0 ? '+' : '−'}{qtyLabel(p, Math.abs(diff))}</span>}</span><input inputMode="decimal" aria-label={`${p.nameHi} गिना हुआ (${priceUnit(p)})`} placeholder={priceUnit(p)} value={n[p.uuid] ?? ''} onChange={(e) => setN({ ...n, [p.uuid]: e.target.value.replace(/[^\d.]/g, '') })} className={`${inputClass} max-w-32 text-right`} /></label>) }}</More>
      </Page>
      <div className="fixed inset-x-0 bottom-20 z-20 mx-auto max-w-3xl p-3 md:bottom-0 md:left-56"><BigButton className="w-full" disabled={busy || !items.length} onClick={async () => { if (await run(() => post('stock.count', { items }), 'गिनती सेव हो गई')) onDone() }}>{items.length} सामान की गिनती सेव करें</BigButton></div>
    </div>
  )
}

function DeleteMany({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const { can } = useMe()
  const [q, setQ] = useState('')
  const [bare, setBare] = useState(false)
  const [on, setOn] = useState(new Set<string>())
  const list = search(products.filter((p) => !bare || (p.pricePaise <= 0 && heldQty(p) === 0)), q, productFields)
  const picked = products.filter((p) => on.has(p.uuid))
  const full = picked.filter((p) => heldQty(p) !== 0)
  return (
    <div className="flex flex-col gap-3">
      <SearchBox value={q} onChange={setQ} placeholder="सामान खोजें" />
      <Check label="सिर्फ वही जिनमें न भाव है, न माल" checked={bare} onChange={(v) => { setBare(v); setOn(new Set()) }} />
      <div className="grid grid-cols-2 gap-2"><BigButton variant="outline" disabled={!list.length} onClick={() => setOn(new Set([...on, ...list.map((p) => p.uuid)].slice(0, 500)))}>सब चुनें ({list.length})</BigButton><BigButton variant="outline" disabled={!on.size} onClick={() => setOn(new Set())}>कोई नहीं</BigButton></div>
      <More list={list} step={40}>{(p) => <Check key={p.uuid} label={`${p.nameHi}${heldQty(p) ? ` · ${qtyLabel(p, heldQty(p))} बचा` : ''}`} checked={on.has(p.uuid)} onChange={(v) => setOn((o) => { const n = new Set(o); if (v) n.add(p.uuid); else n.delete(p.uuid); return n })} />}</More>
      {picked.length > 0 && <div className="sticky bottom-0 bg-background py-2 [&>button]:w-full"><RemoveButton label={`${picked.length} सामान हटाएँ`} title={`${picked.length} सामान हटाएँ?`} onYes={() => post('product.delete', { uuids: picked.map((p) => p.uuid), writeOff: full.length > 0 })} onDone={onDone}>
        <p className="text-lg">{picked.slice(0, 6).map((p) => p.nameHi).join(', ')}{picked.length > 6 && ` और ${picked.length - 6}`}</p>
        {full.length > 0 && <Note bad>{full.length} सामान में अभी माल बचा है। वह नुकसान में लिखा जाएगा।{!can('stock.adjust') && ' इसकी अनुमति आपको नहीं है।'}</Note>}
        <p className="text-lg">पुराने बिल और हिसाब वैसे ही रहेंगे। बाद में वापस भी ला सकते हैं।</p>
      </RemoveButton></div>}
    </div>
  )
}

function Bulk({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const cats = [...new Set(products.map((p) => p.category))]
  const [cat, setCat] = useState('')
  const [pct, setPct] = useState('')
  const [down, setDown] = useState(false)
  const [busy, run] = useRun()
  const list = products.filter((p) => !cat || p.category === cat)
  const percent = (Number(pct) || 0) * (down ? -1 : 1)
  return (
    <div className="flex flex-col gap-4">
      <Select label="किसका" value={cat} onChange={setCat}><option value="">सब सामान</option>{cats.map((c) => <option key={c}>{c}</option>)}</Select>
      <Chips label="बढ़ाएँ या घटाएँ" options={[['up', 'बढ़ाएँ'], ['down', 'घटाएँ']]} value={down ? 'down' : 'up'} onChange={(v) => setDown(v === 'down')} />
      <Text label="कितने प्रतिशत" inputMode="decimal" value={pct} onChange={(v) => setPct(v.replace(/[^\d.]/g, '').slice(0, 4))} />
      {percent !== 0 && list.slice(0, 3).map((p) => <Row key={p.uuid} title={p.nameHi} right={`${rupees(p.pricePaise)} → लगभग ${rupees(Math.round((p.pricePaise * (100 + percent)) / 100))}`} />)}
      <BigButton disabled={busy || !percent || percent < -50 || percent > 100 || !list.length} onClick={async () => { if (await run(() => post('product.bulk', { uuids: list.map((p) => p.uuid), percent }), 'भाव बदल गए')) onDone() }}>{list.length} सामान का भाव बदलें</BigButton>
    </div>
  )
}

const HEAD = ['naam', 'english', 'category', 'type', 'price', 'cost', 'stock', 'min_stock', 'mrp', 'brand', 'aliases']
const MODE_TEXT = { weight: 'kilo', volume: 'litre', packed: 'packet' } as const
const COLS: Record<string, RegExp> = { nameHi: /^(naam|name|नाम|सामान|item|product)/i, nameEn: /^english|अंग्रेज/i, category: /^cat|श्रेणी/i, mode: /^(type|unit|नाप)/i, price: /^(price|rate|sell|भाव|बेच)/i, cost: /^(cost|purchase|खरीद|लागत)/i, stock: /^(stock|qty|quantity|स्टॉक|माल)/i, min: /^min|न्यूनतम|कम/i, mrp: /^mrp/i, brand: /^brand|कंपनी/i, aliases: /^alias|दूसरे/i }
function Import({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<{ row: Commands['product.import']['rows'][number]; name: string; price: number; bad?: string; old: boolean }[] | null>(null)
  const [busy, run] = useRun()
  const read = (f: File) => run(async () => {
    const t = await readTable(f)
    const at = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, (t[0] ?? []).findIndex((h) => re.test(h.trim()))]))
    if (at.nameHi < 0 || at.price < 0) throw new Error('पहली लाइन में "naam" और "price" कॉलम होने चाहिए')
    setRows(t.slice(1, 2001).map((r) => {
      const g = (k: string) => (at[k] >= 0 ? (r[at[k]] ?? '').trim() : '')
      const mode = /kilo|kg|किलो|weight/i.test(g('mode')) ? 'weight' as const : /lit|लीटर|volume/i.test(g('mode')) ? 'volume' as const : 'packed' as const
      const per = unitsPer(mode)
      const old = products.find((p) => p.nameHi === g('nameHi'))
      const price = Math.round(amount(g('price')) * 100)
      return { name: g('nameHi'), price, old: !!old, bad: !g('nameHi') ? 'नाम नहीं' : price <= 0 ? 'भाव नहीं' : undefined, row: { uuid: old?.uuid ?? null, nameHi: g('nameHi'), nameEn: g('nameEn') || old?.nameEn || null, category: g('category') || old?.category || 'अन्य सामान', mode: old?.mode ?? mode, pricePaise: price, ...(g('cost') ? { costPaise: Math.round(amount(g('cost')) * 100) } : {}), minStock: g('min') ? amount(g('min')) * per : old?.minStock ?? 0, openingStock: old ? 0 : amount(g('stock')) * per, mrpPaise: Math.round(amount(g('mrp')) * 100) || old?.mrpPaise || null, brand: g('brand') || old?.brand || null, aliases: g('aliases') ? g('aliases').split(/[;,]/).map((a) => a.trim()).filter(Boolean) : old?.aliases ?? [], image: old?.image ?? null, favorite: old?.favorite ?? false, trackExpiry: old?.trackExpiry ?? false, reorderQty: old?.reorderQty ?? 0, taxConfigId: old?.taxConfigId ?? null, hsn: old?.hsn ?? null, supplierUuid: old?.supplierUuid ?? null, packLabel: old?.packLabel ?? null, packQty: old?.packQty || null } }
    }))
  })
  const good = rows?.filter((r) => !r.bad) ?? []
  return (
    <div className="flex flex-col gap-4">
      <input ref={file} type="file" accept=".csv,.xlsx" className="hidden" aria-label="फ़ाइल" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} />
      {!rows && <><p className="text-lg">पहले नमूना डाउनलोड करें, उसमें सामान भरें, फिर वही फ़ाइल यहाँ चुनें। पुराने सामान का स्टॉक इससे नहीं बदलता।</p><BigButton variant="outline" onClick={() => download('namuna.csv', toCsv([HEAD, ['चीनी', 'Sugar', 'चीनी और गुड़', 'kilo', 45, 40, 50, 10, '', '', 'शक्कर; cheeni'], ['साबुन', 'Soap', 'साबुन', 'packet', 35, 30, 24, 6, 35, '', '']]))}>नमूना डाउनलोड करें</BigButton></>}
      <BigButton variant={rows ? 'outline' : 'primary'} disabled={busy} onClick={() => file.current?.click()}>{rows ? 'दूसरी फ़ाइल चुनें' : 'फ़ाइल चुनें'}</BigButton>
      {rows && <><p className="text-lg font-semibold">{good.filter((r) => !r.old).length} नए, {good.filter((r) => r.old).length} बदलेंगे, {rows.length - good.length} में गलती</p>{rows.length > good.length && <Note bad>गलती वाली लाइनें नहीं चढ़ेंगी</Note>}<div className="flex max-h-72 flex-col gap-2 overflow-y-auto">{[...rows].sort((a, b) => Number(!!b.bad) - Number(!!a.bad)).slice(0, 100).map((r, i) => <Row key={i} title={r.name || '—'} sub={r.bad ?? (r.old ? 'पुराना, बदलेगा' : 'नया')} right={rupees(r.price)} tone={r.bad ? 'bad' : undefined} />)}</div>
        <BigButton disabled={busy || !good.length} onClick={async () => { if (await run(() => post('product.import', { rows: good.map((r) => r.row) }), `${good.length} सामान चढ़ गए`)) onDone() }}>{good.length} सामान चढ़ाएँ</BigButton></>}
    </div>
  )
}
