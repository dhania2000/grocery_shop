'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { CATEGORIES, type Product } from '@/lib/db'
import { addProduct } from '@/lib/actions'
import { toPaise } from '@/lib/money'
import { cn } from '@/lib/utils'
import { useNav } from '../nav'
import { BigButton, Field, ScreenHeader, inputClass } from '../shared'

const MODES: { m: Product['mode']; label: string; unit: string }[] = [
  { m: 'weight', label: 'खुला (किलो)', unit: 'किलो' },
  { m: 'volume', label: 'खुला (लीटर)', unit: 'लीटर' },
  { m: 'packed', label: 'पैकेट / पीस', unit: 'पीस' },
]

export function AddProductScreen() {
  const { go } = useNav()
  const [nameHi, setNameHi] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [category, setCategory] = useState(CATEGORIES[0])
  const [mode, setMode] = useState<Product['mode']>('weight')
  const [price, setPrice] = useState('')
  const [cost, setCost] = useState('')
  const [stock, setStock] = useState('')
  const [minStock, setMinStock] = useState('')
  const unit = MODES.find((x) => x.m === mode)!.unit
  const mult = mode === 'packed' ? 1 : 1000
  const num = (v: string) => Math.round((Number.parseFloat(v) || 0) * mult)
  const clean = (v: string) => v.replace(/[^\d.]/g, '')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await addProduct({
        nameHi,
        nameEn,
        category,
        mode,
        pricePaise: toPaise(price),
        costPaise: toPaise(cost),
        stock: num(stock),
        minStock: num(minStock),
      })
      toast.success('नया सामान जुड़ गया')
      go({ name: 'stock' })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'सेव नहीं हुआ')
    }
  }

  return (
    <div className="flex flex-col">
      <ScreenHeader title="नया सामान जोड़ें" back={{ name: 'more' }} />
      <form onSubmit={submit} className="flex flex-col gap-4 px-4 pt-4">
        <Field label="सामान का नाम (हिंदी)">
          <input required maxLength={100} className={inputClass} value={nameHi} onChange={(e) => setNameHi(e.target.value)} />
        </Field>
        <Field label="English नाम (वैकल्पिक)">
          <input maxLength={100} className={inputClass} value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
        </Field>
        <Field label="श्रेणी">
          <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-base font-semibold">कैसे बिकता है?</legend>
          <div className="grid grid-cols-3 gap-2">
            {MODES.map((x) => (
              <button
                key={x.m}
                type="button"
                aria-pressed={mode === x.m}
                onClick={() => setMode(x.m)}
                className={cn(
                  'min-h-14 rounded-2xl border-2 p-2 font-semibold leading-tight',
                  mode === x.m ? 'border-primary bg-secondary' : 'bg-card',
                )}
              >
                {x.label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Field label={`बेचने का भाव ₹ / ${unit}`}>
            <input required className={inputClass} inputMode="decimal" value={price} onChange={(e) => setPrice(clean(e.target.value))} />
          </Field>
          <Field label={`खरीद भाव ₹ / ${unit}`}>
            <input className={inputClass} inputMode="decimal" value={cost} onChange={(e) => setCost(clean(e.target.value))} />
          </Field>
          <Field label={`अभी स्टॉक (${unit})`}>
            <input className={inputClass} inputMode="decimal" value={stock} onChange={(e) => setStock(clean(e.target.value))} />
          </Field>
          <Field label={`कम होने पर बताएँ (${unit})`}>
            <input className={inputClass} inputMode="decimal" value={minStock} onChange={(e) => setMinStock(clean(e.target.value))} />
          </Field>
        </div>
        {price && cost && toPaise(cost) >= toPaise(price) && (
          <p className="rounded-xl bg-destructive/10 p-3 font-semibold text-destructive">खरीद भाव बेचने के भाव से ज़्यादा है</p>
        )}
        <BigButton type="submit" className="mb-4">
          सामान सेव करें
        </BigButton>
      </form>
    </div>
  )
}
