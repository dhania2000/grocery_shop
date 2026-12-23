'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Plus, Truck } from 'lucide-react'
import { toast } from 'sonner'
import { db, type Supplier } from '@/lib/db'
import { addSupplier, paySupplier } from '@/lib/finance'
import { rupees, timeHi, toPaise } from '@/lib/money'
import { cn } from '@/lib/utils'
import { BigButton, Field, Numpad, ScreenHeader, Sheet, inputClass } from '../shared'

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : 'सेव नहीं हुआ')

export function SuppliersScreen() {
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [])
  const [adding, setAdding] = useState(false)
  const [target, setTarget] = useState<Supplier | null>(null)
  const due = (suppliers ?? []).reduce((s, x) => s + Math.max(0, x.balancePaise), 0)
  const sorted = [...(suppliers ?? [])].sort((a, b) => b.balancePaise - a.balancePaise)

  return (
    <div className="flex flex-col">
      <ScreenHeader
        title="सप्लायर खाते"
        back={{ name: 'more' }}
        action={
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex min-h-12 items-center gap-2 rounded-full bg-primary px-4 font-semibold text-primary-foreground"
          >
            <Plus className="size-5" aria-hidden="true" />
            नया
          </button>
        }
      />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <section className="rounded-3xl bg-destructive p-5 text-destructive-foreground">
          <p>सप्लायरों को देना बाकी</p>
          <p className="font-heading text-4xl font-extrabold tabular">{rupees(due)}</p>
        </section>

        {sorted.length === 0 && (
          <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed p-8 text-center">
            <Truck className="size-10 text-muted-foreground" aria-hidden="true" />
            <p className="text-lg text-muted-foreground">अभी कोई सप्लायर नहीं है</p>
            <BigButton onClick={() => setAdding(true)}>सप्लायर जोड़ें</BigButton>
          </div>
        )}

        <ul className="flex flex-col gap-2">
          {sorted.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setTarget(s)}
                className="flex min-h-20 w-full items-center gap-4 rounded-2xl bg-card p-4 text-left shadow-sm"
              >
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-secondary font-heading text-xl font-bold text-secondary-foreground">
                  {s.name.slice(0, 1)}
                </span>
                <span className="flex-1">
                  <span className="block text-lg font-semibold">{s.name}</span>
                  <span className="text-sm text-muted-foreground">{[s.village, s.mobile].filter(Boolean).join(' · ')}</span>
                </span>
                <span
                  className={cn(
                    'font-heading text-xl font-bold tabular',
                    s.balancePaise > 0 ? 'text-destructive' : 'text-primary',
                  )}
                >
                  {s.balancePaise < 0 ? `एडवांस ${rupees(-s.balancePaise)}` : rupees(s.balancePaise)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <Sheet open={adding} onClose={() => setAdding(false)} title="नया सप्लायर">
        {adding && <AddSupplierForm onDone={() => setAdding(false)} />}
      </Sheet>
      <Sheet open={!!target} onClose={() => setTarget(null)} title={target?.name ?? ''}>
        {target && <SupplierDetail key={target.id} id={target.id!} />}
      </Sheet>
    </div>
  )
}

export function AddSupplierForm({ onDone }: { onDone: (id: number) => void }) {
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [village, setVillage] = useState('')
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          const id = await addSupplier({ name, mobile, village })
          toast.success('सप्लायर जुड़ गया')
          onDone(id)
        } catch (err) {
          fail(err)
        }
      }}
    >
      <Field label="नाम / दुकान का नाम">
        <input autoFocus className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
      </Field>
      <Field label="मोबाइल (ज़रूरी नहीं)">
        <input
          className={inputClass}
          inputMode="numeric"
          maxLength={10}
          value={mobile}
          onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
        />
      </Field>
      <Field label="गाँव / शहर">
        <input className={inputClass} value={village} onChange={(e) => setVillage(e.target.value)} maxLength={100} />
      </Field>
      <BigButton type="submit" disabled={!name.trim()}>
        सेव करें
      </BigButton>
    </form>
  )
}

function SupplierDetail({ id }: { id: number }) {
  const supplier = useLiveQuery(() => db.suppliers.get(id), [id])
  const history = useLiveQuery(() => db.supplierLedger.where('supplierId').equals(id).reverse().sortBy('createdAt'), [id])
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<'cash' | 'upi'>('cash')
  if (!supplier) return null

  const pay = async () => {
    try {
      await paySupplier(id, toPaise(amount), method)
      toast.success(`${rupees(toPaise(amount))} दिए — लिख लिया`)
      setAmount('')
    } catch (e) {
      fail(e)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl bg-muted p-4">
        <p className="text-muted-foreground">देना बाकी</p>
        <p className="font-heading text-4xl font-extrabold tabular text-destructive">
          {rupees(Math.max(0, supplier.balancePaise))}
        </p>
      </div>
      <Numpad label="कितने पैसे दिए?" value={amount} onChange={setAmount} />
      <div className="grid grid-cols-2 gap-2">
        {(['cash', 'upi'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={method === m}
            onClick={() => setMethod(m)}
            className={cn('min-h-14 rounded-2xl border-2 text-lg font-bold', method === m ? 'border-primary bg-secondary' : 'bg-card')}
          >
            {m === 'cash' ? 'गल्ले से (नकद)' : 'UPI से'}
          </button>
        ))}
      </div>
      <BigButton disabled={toPaise(amount) <= 0} onClick={pay}>
        {`${rupees(toPaise(amount))} दिए`}
      </BigButton>

      {history && history.length > 0 && (
        <ul className="flex flex-col divide-y rounded-2xl border">
          {history.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-3 p-3">
              <span>
                <span className="block font-semibold">{h.note ?? (h.kind === 'purchase' ? 'माल खरीदा' : 'पैसे दिए')}</span>
                <span className="text-sm text-muted-foreground">
                  {timeHi(h.createdAt)} · बाकी {rupees(h.balanceAfterPaise)}
                </span>
              </span>
              <span
                className={cn(
                  'font-heading text-lg font-bold tabular',
                  h.kind === 'purchase' ? 'text-destructive' : 'text-primary',
                )}
              >
                {h.kind === 'purchase' ? '+' : '−'}
                {rupees(h.amountPaise)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
