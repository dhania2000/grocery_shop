'use client'

import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { Product } from '@/lib/db'
import { lineTotal, qtyForAmount, qtyLabel, rupees, toPaise, unitLabel } from '@/lib/money'
import { cn } from '@/lib/utils'
import { BigButton, Numpad, Sheet } from '../shared'

const WEIGHTS = [100, 250, 500, 1000, 2000, 5000]
const AMOUNTS = [10, 20, 50, 100, 200, 500]

export function QuantitySheet({
  product,
  onClose,
  onAdd,
}: {
  product: Product | null
  onClose: () => void
  onAdd: (p: Product, qtyBase: number) => void
}) {
  return (
    <Sheet open={!!product} onClose={onClose} title={product?.nameHi ?? ''}>
      {product && <Body key={product.id} product={product} onAdd={onAdd} />}
    </Sheet>
  )
}

function Body({ product, onAdd }: { product: Product; onAdd: (p: Product, qtyBase: number) => void }) {
  const loose = product.mode !== 'packed'
  const [tab, setTab] = useState<'qty' | 'amount'>('qty')
  const [qty, setQty] = useState(loose ? 1000 : 1)
  const [amount, setAmount] = useState('')

  const qtyBase = tab === 'amount' ? qtyForAmount(toPaise(amount), product.pricePaise, product.mode) : qty
  const total = lineTotal(product.pricePaise, qtyBase, product.mode)
  const step = loose ? 50 : 1
  const unit = product.mode === 'volume' ? 'मिली' : 'ग्राम'

  return (
    <div className="flex flex-col gap-4">
      <p className="text-lg text-muted-foreground">
        भाव: <strong className="text-foreground">{rupees(product.pricePaise)}</strong> / {unitLabel(product)}
      </p>

      {loose && (
        <div role="tablist" className="grid grid-cols-2 gap-2 rounded-2xl bg-muted p-1">
          {(['qty', 'amount'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn('min-h-12 rounded-xl text-lg font-semibold', tab === t && 'bg-card shadow-sm')}
            >
              {t === 'qty' ? 'वज़न से' : 'रुपये से'}
            </button>
          ))}
        </div>
      )}

      {tab === 'qty' ? (
        <>
          {loose && (
            <div className="grid grid-cols-3 gap-2">
              {WEIGHTS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setQty(w)}
                  className={cn(
                    'min-h-14 rounded-2xl border-2 text-lg font-bold',
                    qty === w ? 'border-primary bg-secondary text-secondary-foreground' : 'bg-card',
                  )}
                >
                  {w >= 1000 ? `${w / 1000} ${product.mode === 'volume' ? 'लीटर' : 'किलो'}` : `${w} ${unit}`}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted p-2">
            <button
              type="button"
              aria-label="कम करें"
              onClick={() => setQty((q) => Math.max(step, q - step))}
              className="flex size-16 items-center justify-center rounded-xl bg-card"
            >
              <Minus className="size-7" aria-hidden="true" />
            </button>
            <output aria-live="polite" className="font-heading text-3xl font-bold tabular">
              {qtyLabel(product, qty)}
            </output>
            <button
              type="button"
              aria-label="बढ़ाएँ"
              onClick={() => setQty((q) => q + step)}
              className="flex size-16 items-center justify-center rounded-xl bg-card"
            >
              <Plus className="size-7" aria-hidden="true" />
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {AMOUNTS.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAmount(String(a))}
                className={cn(
                  'min-h-14 rounded-2xl border-2 text-xl font-bold',
                  amount === String(a) ? 'border-primary bg-secondary' : 'bg-card',
                )}
              >
                ₹{a}
              </button>
            ))}
          </div>
          <Numpad label="या रकम लिखें" value={amount} onChange={setAmount} />
          {toPaise(amount) > 0 && (
            <p className="text-center text-lg">
              ₹{amount} का <strong>{qtyLabel(product, qtyBase)}</strong> तौलें
            </p>
          )}
        </>
      )}

      {product.stock < qtyBase && (
        <p className="rounded-xl bg-destructive/10 p-3 font-semibold text-destructive">
          स्टॉक कम है: सिर्फ {qtyLabel(product, Math.max(0, product.stock))} बचा है
        </p>
      )}

      <BigButton disabled={qtyBase <= 0 || total <= 0} onClick={() => onAdd(product, qtyBase)}>
        {`बिल में जोड़ें · ${rupees(total)}`}
      </BigButton>
    </div>
  )
}
