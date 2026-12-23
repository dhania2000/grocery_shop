'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useLiveQuery } from 'dexie-react-hooks'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { db, type Product, type PurchaseLine } from '@/lib/db'
import { recordPurchase } from '@/lib/finance'
import { perUnit, qtyLabel, rupees, toPaise, unitLabel } from '@/lib/money'
import { cn } from '@/lib/utils'
import { useNav } from '../nav'
import { BigButton, Field, ScreenHeader, Sheet, inputClass } from '../shared'
import { AddSupplierForm } from './suppliers'

export function PurchaseScreen() {
  const { go } = useNav()
  const products = useLiveQuery(() => db.products.toArray(), [])
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [])
  const [supplierId, setSupplierId] = useState<number | undefined>()
  const [lines, setLines] = useState<PurchaseLine[]>([])
  const [picking, setPicking] = useState<Product | null>(null)
  const [addingSupplier, setAddingSupplier] = useState(false)
  const [search, setSearch] = useState('')
  const [cash, setCash] = useState('')
  const [upi, setUpi] = useState('')

  const total = lines.reduce((s, l) => s + l.linePaise, 0)
  const cashPaise = toPaise(cash)
  const upiPaise = toPaise(upi)
  const credit = total - cashPaise - upiPaise
  const q = search.trim().toLowerCase()
  const list = (products ?? []).filter(
    (p) => !q || p.nameHi.includes(q) || p.nameEn.toLowerCase().includes(q) || p.aliases.some((a) => a.includes(q)),
  )

  const save = async () => {
    try {
      await recordPurchase({ supplierId, lines, cashPaise, upiPaise })
      toast.success(`${rupees(total)} का माल चढ़ गया`)
      setLines([])
      setCash('')
      setUpi('')
      go({ name: 'stock' })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'सेव नहीं हुआ')
    }
  }

  return (
    <div className="flex flex-col">
      <ScreenHeader title="माल खरीदें" back={{ name: 'more' }} />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <section aria-labelledby="pu-supplier" className="flex flex-col gap-2">
          <h2 id="pu-supplier" className="font-heading text-xl font-bold">
            किससे खरीदा?
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={supplierId === undefined}
              onClick={() => setSupplierId(undefined)}
              className={cn(
                'min-h-12 rounded-full border-2 px-4 font-semibold',
                supplierId === undefined ? 'border-primary bg-secondary' : 'bg-card',
              )}
            >
              बाज़ार से (नकद)
            </button>
            {(suppliers ?? []).map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={supplierId === s.id}
                onClick={() => setSupplierId(s.id)}
                className={cn(
                  'min-h-12 rounded-full border-2 px-4 font-semibold',
                  supplierId === s.id ? 'border-primary bg-secondary' : 'bg-card',
                )}
              >
                {s.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAddingSupplier(true)}
              className="min-h-12 rounded-full border-2 border-dashed px-4 font-semibold text-primary"
            >
              + नया सप्लायर
            </button>
          </div>
        </section>

        <section aria-labelledby="pu-items" className="flex flex-col gap-2">
          <h2 id="pu-items" className="font-heading text-xl font-bold">
            कौन सा माल आया? फोटो पर दबाएँ
          </h2>
          <input
            className={inputClass}
            placeholder="सामान खोजें"
            aria-label="सामान खोजें"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
            {list.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPicking(p)}
                className="flex flex-col overflow-hidden rounded-2xl bg-card text-left shadow-sm active:scale-[0.97]"
              >
                <span className="relative block aspect-square w-full bg-muted">
                  {p.image && <Image src={p.image} alt="" fill sizes="120px" className="object-cover" />}
                </span>
                <span className="p-2 text-base font-semibold leading-tight">{p.nameHi}</span>
              </button>
            ))}
          </div>
        </section>

        {lines.length > 0 && (
          <section aria-labelledby="pu-cart" className="flex flex-col gap-3 rounded-3xl bg-card p-4 shadow-sm">
            <h2 id="pu-cart" className="font-heading text-xl font-bold">
              खरीद की पर्ची
            </h2>
            <ul className="flex flex-col divide-y">
              {lines.map((l, i) => (
                <li key={`${l.productId}-${i}`} className="flex items-center gap-3 py-3">
                  <span className="flex-1">
                    <span className="block text-lg font-semibold">{l.name}</span>
                    <span className="text-muted-foreground">{l.qtyLabel}</span>
                  </span>
                  <span className="font-heading text-lg font-bold tabular">{rupees(l.linePaise)}</span>
                  <button
                    type="button"
                    aria-label={`${l.name} हटाएँ`}
                    onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                    className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive"
                  >
                    <Trash2 className="size-5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-baseline justify-between border-t pt-3">
              <span className="text-lg font-semibold">कुल</span>
              <span className="font-heading text-4xl font-extrabold tabular">{rupees(total)}</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="नकद दिए (₹)">
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={cash}
                  onChange={(e) => setCash(e.target.value.replace(/[^\d.]/g, ''))}
                />
              </Field>
              <Field label="UPI से दिए (₹)">
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={upi}
                  onChange={(e) => setUpi(e.target.value.replace(/[^\d.]/g, ''))}
                />
              </Field>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setCash(String(total / 100))
                  setUpi('')
                }}
                className="min-h-12 flex-1 rounded-full border-2 font-semibold"
              >
                पूरा नकद
              </button>
              {supplierId !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    setCash('')
                    setUpi('')
                  }}
                  className="min-h-12 flex-1 rounded-full border-2 font-semibold"
                >
                  पूरा उधार
                </button>
              )}
            </div>
            {credit !== 0 && (
              <p className={cn('text-lg font-bold', credit < 0 ? 'text-destructive' : 'text-accent-foreground')}>
                {credit < 0 ? `ज़्यादा पैसे लिखे हैं: ${rupees(-credit)}` : `सप्लायर को देना बाकी: ${rupees(credit)}`}
              </p>
            )}
            <BigButton disabled={credit < 0 || (credit > 0 && supplierId === undefined)} onClick={save}>
              माल चढ़ाएँ
            </BigButton>
            {credit > 0 && supplierId === undefined && (
              <p className="text-destructive">उधार माल के लिए ऊपर सप्लायर चुनें</p>
            )}
          </section>
        )}
      </div>

      <Sheet open={!!picking} onClose={() => setPicking(null)} title={picking?.nameHi ?? ''}>
        {picking && (
          <LineForm
            key={picking.id}
            product={picking}
            onAdd={(l) => {
              setLines((ls) => [...ls, l])
              setPicking(null)
            }}
          />
        )}
      </Sheet>
      <Sheet open={addingSupplier} onClose={() => setAddingSupplier(false)} title="नया सप्लायर">
        {addingSupplier && (
          <AddSupplierForm
            onDone={(id) => {
              setSupplierId(id)
              setAddingSupplier(false)
            }}
          />
        )}
      </Sheet>
    </div>
  )
}

function LineForm({ product, onAdd }: { product: Product; onAdd: (l: PurchaseLine) => void }) {
  const [qty, setQty] = useState('')
  const [amount, setAmount] = useState('')
  const qtyBase = Math.round(Number.parseFloat(qty || '0') * perUnit(product))
  const linePaise = toPaise(amount)
  const perUnitCost = qtyBase > 0 ? Math.round((linePaise * perUnit(product)) / qtyBase) : 0

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        onAdd({ productId: product.id!, name: product.nameHi, qtyBase, qtyLabel: qtyLabel(product, qtyBase), linePaise })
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
      <Field label="कुल कितने रुपये का? (₹)">
        <input
          className={inputClass}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
        />
      </Field>
      {perUnitCost > 0 && (
        <p className="rounded-2xl bg-muted p-3 text-lg">
          {`खरीद भाव: ${rupees(perUnitCost)} / ${unitLabel(product)}`}
          {perUnitCost >= product.pricePaise && (
            <span className="mt-1 block font-bold text-destructive">
              {`ध्यान दें: बेचने का भाव ${rupees(product.pricePaise)} है, इससे घाटा होगा`}
            </span>
          )}
        </p>
      )}
      <BigButton type="submit" disabled={qtyBase <= 0 || linePaise <= 0}>
        पर्ची में जोड़ें
      </BigButton>
    </form>
  )
}
