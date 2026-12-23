'use client'

import { useMemo, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { CartLine } from '@/lib/actions'
import { calcPaise, pressKey } from '@/lib/calc'
import { lineAmount } from '@/lib/core'
import type { Product } from '@/lib/db'
import { perUnit, priceUnit, qtyLabel, rupees } from '@/lib/money'
import { productFields, search } from '@/lib/search'
import { cn } from '@/lib/utils'
import { Empty, More, Note, Pic, SearchBox } from '../kit'
import { BigButton } from '../shared'

const KEYS = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '.', '⌫', '+']
const SPOKEN: Record<string, string> = { '÷': 'भाग', '×': 'गुणा', '−': 'घटाएँ', '+': 'जोड़ें', '⌫': 'एक अंक मिटाएँ', '.': 'दशमलव' }

/** Tap an item to add it; the total is always worked out. It fills the same bill as the selling screen. */
export function Calculator({ products, lines, total, priceFor, onQty, onEdit, onOther, onStock, onClear, onBill, onPay }: {
  products: Product[]; lines: CartLine[]; total: number; priceFor: (p: Product) => number
  onQty: (p: Product, qtyBase: number) => void; onEdit: (l: CartLine) => void; onOther: (paise: number) => void
  onStock?: () => void; onClear: () => void; onBill: () => void; onPay: () => void
}) {
  const [tab, setTab] = useState<'items' | 'keys'>('items')
  const [query, setQuery] = useState('')
  const [text, setText] = useState('')
  const result = calcPaise(text)
  // What is in stock comes first; the rest is shown but cannot be added, since a bill for it would be refused. The order does not depend on the bill, so nothing moves under the finger.
  const list = useMemo(() => search([...products].sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || Number(b.favorite) - Number(a.favorite) || b.soldCount - a.soldCount), query, productFields), [products, query])

  return (
    <div className="flex flex-col gap-3">
      <div className="sticky -top-5 z-10 -mx-5 flex flex-col gap-3 bg-card px-5 py-3">
        <p aria-live="polite" className="flex items-baseline justify-between gap-3 rounded-2xl bg-primary px-4 py-3 text-primary-foreground"><span className="text-lg">कुल · {lines.length} सामान</span><strong data-testid="calc-total" className="font-heading text-4xl font-extrabold tabular">{rupees(total)}</strong></p>
        <div role="tablist" className="grid grid-cols-2 gap-2 rounded-2xl bg-muted p-1">
          {([['items', 'सामान चुनें'], ['keys', 'अंक दबाएँ']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('min-h-12 rounded-xl text-lg font-semibold', tab === k && 'bg-card shadow-sm')}>{l}</button>)}
        </div>
      </div>

      {tab === 'items' ? (
        <>
          <SearchBox value={query} onChange={setQuery} placeholder="सामान खोजें" />
          {products.length > 0 && !products.some((p) => p.stock > 0) && <><Note>अभी किसी सामान का स्टॉक नहीं चढ़ा है। पहले लिखें कि दुकान में कितना माल है, फिर यहाँ से जुड़ेगा।</Note>{onStock && <BigButton variant="accent" onClick={onStock}>माल चढ़ाएँ</BigButton>}</>}
          <More list={list} step={40}>{(p) => {
            const line = lines.find((l) => l.productUuid === p.uuid)
            const step = p.mode === 'packed' ? 1 : 250
            const have = line?.qtyBase ?? 0
            const more = (by: number) => onQty(p, Math.min(have + by, p.stock))
            const full = have >= p.stock
            return (
              <div key={p.uuid} className={cn('flex flex-wrap items-center gap-2 rounded-2xl border-2 p-2', line && 'border-primary bg-secondary', p.stock <= 0 && 'opacity-60')}>
                <button type="button" aria-label={`${p.nameHi} जोड़ें`} disabled={full} onClick={() => more(perUnit(p))} className="flex min-h-14 min-w-40 flex-1 items-center gap-3 text-left">
                  <Pic src={p.image ?? p.familyPhoto} alt={p.nameHi} className="size-14 shrink-0" />
                  <span className="min-w-0">
                    <span className="block break-words font-heading text-lg font-bold leading-tight">{p.nameHi}</span>
                    <span className="block text-base">{rupees(priceFor(p))} / {priceUnit(p)}</span>
                    <span className={cn('block text-sm', full ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{p.stock <= 0 ? 'माल खत्म' : full ? `बस ${qtyLabel(p, p.stock)} ही है` : `${qtyLabel(p, p.stock)} बचा`}</span>
                  </span>
                </button>
                {line ? (
                  <div className="ml-auto flex items-center gap-1">
                    <button type="button" aria-label={`${p.nameHi} कम करें`} onClick={() => onQty(p, line.qtyBase - step)} className="flex size-12 items-center justify-center rounded-xl bg-card"><Minus className="size-6" aria-hidden="true" /></button>
                    <button type="button" aria-label={`${p.nameHi} की मात्रा बदलें, ${line.qtyLabel}`} onClick={() => onEdit(line)} className="min-h-12 min-w-20 rounded-xl px-1 text-center"><span className="block text-sm font-semibold underline underline-offset-2">{line.qtyLabel}</span><strong className="block tabular">{rupees(lineAmount(line))}</strong></button>
                    <button type="button" aria-label={`${p.nameHi} बढ़ाएँ`} disabled={full} onClick={() => more(step)} className="disabled:opacity-40 flex size-12 items-center justify-center rounded-xl bg-card"><Plus className="size-6" aria-hidden="true" /></button>
                  </div>
                ) : p.stock > 0 && <Plus className="mr-2 size-6 text-primary" aria-hidden="true" />}
              </div>
            )
          }}</More>
          {!list.length && <Empty>{products.length ? 'यह सामान नहीं मिला' : 'अभी कोई सामान नहीं जोड़ा'}</Empty>}
        </>
      ) : (
        <>
          <div className="rounded-2xl border-2 p-3 text-right"><p className="min-h-8 break-all text-xl tabular">{text || '0'}</p><p data-testid="calc-result" className="font-heading text-3xl font-bold tabular">= {result === null ? '—' : rupees(result)}</p></div>
          <div className="grid grid-cols-4 gap-2">
            {KEYS.map((k) => <button key={k} type="button" aria-label={SPOKEN[k] ?? k} onClick={() => setText((t) => pressKey(t, k))} className={cn('min-h-14 rounded-2xl text-2xl font-bold', '÷×−+'.includes(k) ? 'bg-secondary text-primary' : 'bg-muted')}>{k}</button>)}
          </div>
          <div className="grid grid-cols-[1fr_2fr] gap-2"><BigButton variant="outline" onClick={() => setText('')}>मिटाएँ</BigButton><BigButton variant="accent" disabled={!result || result < 0} onClick={() => { onOther(result!); setText('') }}>{result && result > 0 ? `${rupees(result)} बिल में जोड़ें` : 'बिल में जोड़ें'}</BigButton></div>
        </>
      )}

      <div className="sticky -bottom-5 z-10 -mx-5 -mb-5 flex flex-col gap-2 border-t bg-card px-5 py-3">
        <BigButton disabled={!lines.length || total <= 0} onClick={onPay}>{lines.length ? `${rupees(total)} लें` : 'सामान चुनें'}</BigButton>
        {tab === 'items' && lines.length > 0 && <div className="grid grid-cols-2 gap-2"><button type="button" onClick={onBill} className="min-h-12 rounded-xl font-semibold text-primary">बिल देखें</button><button type="button" onClick={onClear} className="min-h-12 rounded-xl font-semibold text-destructive">सब हटाएँ</button></div>}
      </div>
    </div>
  )
}
