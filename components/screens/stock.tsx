'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { db, type Product } from '@/lib/db'
import { addStock } from '@/lib/actions'
import { perUnit, qtyLabel, rupees, unitLabel } from '@/lib/money'
import { cn } from '@/lib/utils'
import { BigButton, Field, ScreenHeader, Sheet, inputClass } from '../shared'

export function StockScreen() {
  const products = useLiveQuery(() => db.products.toArray(), [])
  const [lowOnly, setLowOnly] = useState(false)
  const [target, setTarget] = useState<Product | null>(null)
  const list = (products ?? [])
    .filter((p) => !lowOnly || p.stock <= p.minStock)
    .sort((a, b) => a.stock / Math.max(1, a.minStock) - b.stock / Math.max(1, b.minStock))
  const value = (products ?? []).reduce((s, p) => s + Math.round((Math.max(0, p.stock) * p.costPaise) / perUnit(p)), 0)

  return (
    <div className="flex flex-col">
      <ScreenHeader title="दुकान का माल" back={{ name: 'more' }} />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <div className="rounded-3xl bg-secondary p-5 text-secondary-foreground">
          <p>दुकान में माल की कीमत (खरीद भाव)</p>
          <p className="font-heading text-4xl font-extrabold tabular">{rupees(value)}</p>
        </div>
        <label className="flex min-h-12 items-center gap-3 text-lg font-semibold">
          <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} className="size-6 accent-primary" />
          सिर्फ कम स्टॉक वाले दिखाएँ
        </label>
        <ul className="flex flex-col gap-2">
          {list.map((p) => {
            const low = p.stock <= p.minStock
            return (
              <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-card p-3 shadow-sm">
                <div className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-muted">
                  {p.image && <Image src={p.image} alt="" fill sizes="56px" className="object-cover" />}
                </div>
                <div className="flex-1">
                  <p className="text-lg font-semibold">{p.nameHi}</p>
                  <p className={cn('tabular', low ? 'font-bold text-destructive' : 'text-muted-foreground')}>
                    {qtyLabel(p, Math.max(0, p.stock))} बचा {low && '· कम है'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTarget(p)}
                  className="min-h-12 rounded-full bg-primary px-4 font-semibold text-primary-foreground"
                >
                  माल चढ़ाएँ
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      <Sheet open={!!target} onClose={() => setTarget(null)} title={`${target?.nameHi ?? ''} – माल चढ़ाएँ`}>
        {target && <AddStockForm key={target.id} product={target} onDone={() => setTarget(null)} />}
      </Sheet>
    </div>
  )
}

function AddStockForm({ product, onDone }: { product: Product; onDone: () => void }) {
  const [qty, setQty] = useState('')
  const base = Math.round(Number.parseFloat(qty || '0') * perUnit(product))
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          await addStock(product.id!, base)
          toast.success(`${qtyLabel(product, base)} माल चढ़ गया`)
          onDone()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'सेव नहीं हुआ')
        }
      }}
    >
      <Field label={`कितना आया? (${unitLabel(product)})`}>
        <input
          autoFocus
          className={inputClass}
          inputMode="decimal"
          value={qty}
          onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))}
        />
      </Field>
      <BigButton type="submit" disabled={base <= 0}>
        माल चढ़ाएँ
      </BigButton>
    </form>
  )
}
