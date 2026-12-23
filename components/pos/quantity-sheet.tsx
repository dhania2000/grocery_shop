'use client'

import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { Product } from '@/lib/db'
import { lineTotal, qtyForAmount, qtyLabel, rupees, toPaise, unitLabel } from '@/lib/money'
import { cn } from '@/lib/utils'
import { BigButton, Numpad, Sheet } from '../shared'

const WEIGHTS = [50, 100, 250, 500, 750, 1000, 1500, 2000, 5000]
const AMOUNTS = [5, 10, 20, 50, 100, 200]

export function QuantitySheet({
  product,
  pricePaise,
  precision,
  onClose,
  onAdd,
}: {
  product: Product | null
  pricePaise: number
  precision: number
  onClose: () => void
  onAdd: (p: Product, qtyBase: number, byAmount: boolean) => void
}) {
  return (
    <Sheet open={!!product} onClose={onClose} title={product?.nameHi ?? ''}>
      {product && <Body key={product.uuid} product={product} price={pricePaise} precision={precision} onAdd={onAdd} />}
    </Sheet>
  )
}

function Body({ product, price, precision, onAdd }: { product: Product; price: number; precision: number; onAdd: (p: Product, qtyBase: number, byAmount: boolean) => void }) {
  const loose = product.mode !== 'packed'
  const [tab, setTab] = useState<'qty' | 'amount'>('qty')
  const [qty, setQty] = useState(loose ? 1000 : 1)
  const [amount, setAmount] = useState('')

  const qtyBase = tab === 'amount' ? qtyForAmount(toPaise(amount), price, product.mode, precision) : qty
  const total = lineTotal(price, qtyBase, product.mode)
  const step = loose ? 50 : 1
  const unit = product.mode === 'volume' ? 'मिली' : 'ग्राम'

  return (
    <div className="flex flex-col gap-4">
      <p className="text-lg text-muted-foreground">
        भाव: <strong className="text-foreground">{rupees(price)}</strong> / {unitLabel(product)}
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
          {product.packQty && product.packLabel ? (
            <button type="button" onClick={() => setQty(product.packQty!)} className={cn('min-h-14 rounded-2xl border-2 text-lg font-bold', qty === product.packQty ? 'border-primary bg-secondary' : 'bg-card')}>
              1 {product.packLabel} ({qtyLabel(product, product.packQty)})
            </button>
          ) : null}
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted p-2">
            <button
              type="button"
              aria-label="कम करें"
              onClick={() => setQty((q) => Math.max(step, q - step))}
              className="flex size-16 items-center justify-center rounded-xl bg-card"
            >
              <Minus className="size-7" aria-hidden="true" />
            </button>
            <label className="flex min-w-0 flex-1 flex-col items-center">
              <input
                inputMode="decimal"
                aria-label={loose ? `मात्रा (${unit})` : 'कितने पीस'}
                value={qty || ''}
                onChange={(e) => setQty(Math.min(1e6, Number(e.target.value.replace(/[^\d.]/g, '')) || 0))}
                className="w-full bg-transparent text-center font-heading text-3xl font-bold tabular outline-none"
              />
              <span aria-live="polite" className="text-base text-muted-foreground">{qtyLabel(product, qty)}</span>
            </label>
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

      <BigButton disabled={qtyBase <= 0 || total <= 0} onClick={() => onAdd(product, qtyBase, tab === 'amount')}>
        {`बिल में जोड़ें · ${rupees(total)}`}
      </BigButton>
    </div>
  )
}
