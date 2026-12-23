'use client'

import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Sale } from '@/lib/db'
import type { Method } from '@/lib/actions'
import { qtyLabel, rupees, timeHi, todayStart } from '@/lib/money'
import { search } from '@/lib/search'
import { post } from '@/lib/sync'
import { Card, Check, Chips, Confirm, Empty, METHOD, MethodPicker, More, Note, Page, Row, SearchBox, Text, useProducts, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { Receipt } from '../pos/receipt'
import { BigButton, ScreenHeader, Sheet } from '../shared'

const STATUS: Record<string, string> = { voided: 'रद्द', returned: 'पूरा वापस', partially_returned: 'कुछ वापस' }

export function SalesScreen({ id }: { id?: string }) {
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [])
  const names = useLiveQuery(() => db.customers.toArray().then((l) => new Map(l.map((c) => [c.uuid, c.name]))), [])
  const [q, setQ] = useState('')
  const [when, setWhen] = useState<'today' | 'week' | 'all'>('today')
  const [open, setOpen] = useState<string | null>(id ?? null)
  const since = when === 'today' ? todayStart() : when === 'week' ? todayStart() - 6 * 86400000 : 0
  const list = useMemo(() => search((sales ?? []).filter((s) => q || s.createdAt >= since), q, (s) => [s.invoiceNo, names?.get(s.customerUuid ?? ''), ...s.items.map((i) => i.name)]), [sales, q, since, names])
  const total = list.filter((s) => s.status !== 'voided').reduce((n, s) => n + s.totalPaise, 0)
  return (
    <div>
      <ScreenHeader title="बिके हुए बिल" back={{ name: 'home' }} />
      <Page>
        <SearchBox value={q} onChange={setQ} placeholder="बिल नंबर, ग्राहक या सामान" />
        <Chips label="कब के" options={[['today', 'आज'], ['week', '7 दिन'], ['all', '45 दिन']]} value={when} onChange={setWhen} />
        <p className="font-heading text-xl font-bold">{list.length} बिल · {rupees(total)}</p>
        <More list={list}>{(s) => <Row key={s.uuid} title={names?.get(s.customerUuid ?? '') ?? s.items.map((i) => i.name).slice(0, 2).join(', ')} sub={`${s.invoiceNo ?? 'भेजना बाकी'} · ${timeHi(s.createdAt)}${STATUS[s.status] ? ` · ${STATUS[s.status]}` : ''}`} right={rupees(s.totalPaise)} rightSub={s.creditPaise ? `${rupees(s.creditPaise)} उधार` : undefined} tone={s.status === 'voided' ? 'bad' : undefined} onClick={() => setOpen(s.uuid)} />}</More>
        {sales && !list.length && <Empty>कोई बिल नहीं मिला</Empty>}
      </Page>
      <Sheet open={!!open} onClose={() => setOpen(null)} title="बिल">{open && <SaleDetail id={open} />}</Sheet>
    </div>
  )
}

export function SaleDetail({ id }: { id: string }) {
  const sale = useLiveQuery(() => db.sales.get(id), [id])
  const { can } = useMe()
  const [view, setView] = useState<'return' | 'void' | null>(null)
  if (!sale) return <Empty>यह बिल इस फ़ोन पर नहीं है। रिपोर्ट में देखें।</Empty>
  const live = !!sale.invoiceNo && sale.status !== 'voided'
  if (view === 'return') return <Return sale={sale} onDone={() => setView(null)} />
  return (
    <div className="flex flex-col gap-4">
      {sale.conflict && <Note bad>इस बिल में लिखे हुए माल से ज़्यादा बिका। माल चढ़ाते ही यह अपने-आप घट जाएगा।</Note>}
      {sale.hasUnverifiedCost && can('product.view_cost') && <Note>इस बिल में किसी सामान का खरीद भाव पता नहीं, इसलिए कमाई अधूरी है।</Note>}
      <Receipt id={id} copy />
      {live && can('sale.return') && sale.status !== 'returned' && <BigButton variant="accent" onClick={() => setView('return')}>सामान वापस लें</BigButton>}
      {live && can('sale.void') && sale.status === 'completed' && <BigButton variant="danger" onClick={() => setView('void')}>पूरा बिल रद्द करें</BigButton>}
      <Confirm open={view === 'void'} onClose={() => setView(null)} title="बिल रद्द करें?" danger reason yes="हाँ, रद्द करें" onYes={(reason) => post('sale.void', { saleUuid: id, reason })}><p className="text-lg">माल वापस स्टॉक में आएगा, और पैसे व उधार भी वापस होंगे। बिल मिटेगा नहीं, "रद्द" लिखा रहेगा।</p></Confirm>
    </div>
  )
}

function Return({ sale, onDone }: { sale: Sale; onDone: () => void }) {
  const { go } = useNav()
  const products = useProducts(true)
  const [qty, setQty] = useState<Record<number, string>>({})
  const [damaged, setDamaged] = useState<Record<number, boolean>>({})
  const [refund, setRefund] = useState<Method | { method: 'khata' }>(sale.creditPaise > 0 ? { method: 'khata' } : { method: 'cash' })
  const [reason, setReason] = useState('')
  const [busy, run] = useRun()
  const items = sale.items.map((_, index) => ({ index, qtyBase: Number(qty[index]) || 0, restock: !damaged[index] })).filter((i) => i.qtyBase > 0)
  const save = (then?: () => void) => run(async () => { await post('sale.return', { saleUuid: sale.uuid, items, refund, reason: reason || null }); onDone(); then?.() }, 'वापसी सेव हो गई')
  return (
    <div className="flex flex-col gap-4">
      {sale.items.map((l, i) => {
        const left = l.qtyBase - l.returnedQty
        const mode = products?.find((p) => p.uuid === l.productUuid)?.mode ?? 'packed'
        return left > 0 && (
          <Card key={i} title={l.name}>
            <p className="text-muted-foreground">{qtyLabel({ mode }, left)} वापस हो सकता है</p>
            <div className="flex items-end gap-2"><div className="flex-1"><Text label={mode === 'weight' ? 'कितना वापस (ग्राम)' : mode === 'volume' ? 'कितना वापस (मिली)' : 'कितने पीस वापस'} inputMode="decimal" value={qty[i] ?? ''} onChange={(v) => setQty({ ...qty, [i]: Number(v) > left ? String(left) : v.replace(/[^\d.]/g, '') })} /></div><BigButton variant="outline" onClick={() => setQty({ ...qty, [i]: String(left) })}>पूरा</BigButton></div>
            {Number(qty[i]) > 0 && <Check label="खराब है, स्टॉक में न जोड़ें" checked={!!damaged[i]} onChange={(v) => setDamaged({ ...damaged, [i]: v })} />}
          </Card>
        )
      })}
      <p className="font-semibold">पैसे कैसे लौटाएँ</p>
      {sale.customerUuid && <BigButton variant={refund.method === 'khata' ? 'primary' : 'outline'} onClick={() => setRefund({ method: 'khata' })}>{METHOD.khata} घटाएँ</BigButton>}
      <MethodPicker only={['cash', 'upi']} value={refund.method === 'khata' ? { method: 'bank', accountId: -1 } : refund} onChange={setRefund} />
      <Text label="कारण (ज़रूरी नहीं)" value={reason} onChange={setReason} mic />
      <BigButton disabled={busy || !items.length} onClick={() => void save()}>वापसी सेव करें</BigButton>
      <BigButton variant="accent" disabled={busy || !items.length} onClick={() => void save(() => go({ name: 'pos' }))}>वापस लेकर दूसरा सामान दें</BigButton>
      <BigButton variant="outline" onClick={onDone}>रहने दें</BigButton>
    </div>
  )
}
