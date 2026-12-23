'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import type { Product } from '@/lib/db'
import { qtyLabel, timeHi } from '@/lib/money'
import { getJson, post } from '@/lib/sync'
import { Confirm, Empty, More, Note, Row, Spin, useRun } from './kit'
import { useMe } from './me'
import { BigButton, Sheet } from './shared'

/** A delete button that always asks first. Goes to the server at once, so a refusal is seen here and not later. */
export function RemoveButton({ label, title, children, yes = 'हाँ, हटाएँ', reason, onYes, onDone }: { label: string; title: string; children?: ReactNode; yes?: string; reason?: boolean; onYes: (reason: string) => Promise<unknown>; onDone?: () => void }) {
  const [ask, setAsk] = useState(false)
  return (
    <>
      <BigButton variant="outline" className="text-destructive" onClick={() => setAsk(true)}><Trash2 className="size-6" aria-hidden="true" />{label}</BigButton>
      <Confirm open={ask} onClose={() => setAsk(false)} title={title} danger reason={reason} yes={yes} onYes={async (r) => { await onYes(r); onDone?.() }}>{children}</Confirm>
    </>
  )
}
const Kept = () => <p className="text-lg">पुराने बिल और हिसाब वैसे ही रहेंगे। गलती से हटे तो सेटिंग में "हटाई हुई चीज़ें" से वापस ला सकते हैं।</p>

export const heldQty = (p: Product) => p.stock + p.expiredQty
export function DeleteProduct({ p, onDone }: { p: Product; onDone: () => void }) {
  const { can } = useMe()
  const left = heldQty(p)
  if (!can('product.manage')) return null
  return (
    <RemoveButton label="सामान हटाएँ" title={`${p.nameHi} हटाएँ?`} onYes={() => post('product.delete', { uuids: [p.uuid], writeOff: left !== 0 })} onDone={onDone}>
      <p className="text-lg">यह दुकान और बिल से हट जाएगा।</p>
      {left !== 0 && <Note bad>{left > 0 ? `अभी ${qtyLabel(p, left)} माल बचा है। हटाने पर यह नुकसान में लिखा जाएगा।` : 'इसका माल शून्य से कम है। हटाने पर हिसाब बराबर कर दिया जाएगा।'}</Note>}
      <Kept />
    </RemoveButton>
  )
}

type Gone = { kind: 'product' | 'customer' | 'supplier'; uuid: string; name: string; at: string }
const KIND = { product: 'सामान', customer: 'ग्राहक', supplier: 'सप्लायर' }
/** What was deleted, with a way back. */
export function Removed() {
  const [list, setList] = useState<Gone[] | null>(null)
  const [error, setError] = useState('')
  const [pick, setPick] = useState<Gone | null>(null)
  const [busy, run] = useRun()
  const load = () => getJson('/api/query?kind=deleted').then(setList, (e) => setError(e.message))
  useEffect(() => { void load() }, [])
  return (
    <>
      {error && <Note bad>{error}</Note>}
      {!list && !error && <Spin />}
      {list && <More list={list}>{(g) => <Row key={g.uuid} title={g.name} sub={`${KIND[g.kind]} · ${timeHi(+new Date(g.at))} को हटाया`} right={<RotateCcw className="size-6" aria-hidden="true" />} onClick={() => setPick(g)} />}</More>}
      {list && !list.length && <Empty>कुछ हटाया नहीं गया</Empty>}
      <Sheet open={!!pick} onClose={() => setPick(null)} title={pick?.name ?? ''}>{pick && <div className="flex flex-col gap-4"><p className="text-lg">पुराने हिसाब के साथ वापस आ जाएगा।{pick.kind === 'product' && ' हटाते समय जो माल नुकसान में लिखा गया था, वह दोबारा नहीं जुड़ेगा।'}</p><BigButton disabled={busy} onClick={async () => { if (await run(async () => { await post('item.restore', { kind: pick.kind, uuids: [pick.uuid] }); await load() }, `${pick.name} वापस आ गया`)) setPick(null) }}>वापस लाएँ</BigButton></div>}</Sheet>
    </>
  )
}
