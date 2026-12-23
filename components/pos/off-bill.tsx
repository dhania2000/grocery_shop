'use client'

import { useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import type { Product } from '@/lib/db'
import { setOffBill } from '@/lib/library-store'
import { priceUnit, rupees } from '@/lib/money'
import { productFields, search } from '@/lib/search'
import { Empty, More, Pic, Row, SearchBox, useRun } from '../kit'
import { BigButton } from '../shared'

/** What was taken off the selling screen, with a way back. */
export function OffBill({ products, start }: { products: Product[]; start: string }) {
  const [q, setQ] = useState(start)
  const [busy, run] = useRun()
  const list = useMemo(() => search(products, q, productFields), [products, q])
  const back = (l: Product[]) => void run(() => setOffBill(l.map((p) => p.uuid), false), l.length === 1 ? `${l[0].nameHi} वापस आ गया` : `${l.length} सामान वापस आ गए`)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-lg">जिसे वापस लाना है उसे दबाएँ।</p>
      <SearchBox value={q} onChange={setQ} placeholder="हटाया हुआ सामान खोजें" />
      {list.length > 1 && <BigButton variant="outline" disabled={busy} onClick={() => back(list)}><RotateCcw className="size-6" aria-hidden="true" />सब वापस लाएँ ({list.length})</BigButton>}
      <More list={list} step={40}>{(p) => <Row key={p.uuid} icon={<Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-14" />} title={p.nameHi} sub={p.pricePaise > 0 ? `${rupees(p.pricePaise)} / ${priceUnit(p)}` : 'भाव लिखना बाकी'} right={<RotateCcw className="size-6" aria-hidden="true" />} onClick={() => back([p])} />}</More>
      {!list.length && <Empty>यहाँ कोई सामान नहीं</Empty>}
    </div>
  )
}
