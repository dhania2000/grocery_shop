'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { Banknote, NotebookPen, Smartphone } from 'lucide-react'
import { db } from '@/lib/db'
import { completeSale, type CartLine } from '@/lib/actions'
import { rupees, toPaise } from '@/lib/money'
import { cn } from '@/lib/utils'
import { BigButton, Numpad, Sheet, inputClass } from '../shared'

type Method = 'cash' | 'upi' | 'udhar'

export function CheckoutSheet({
  open,
  lines,
  onClose,
  onDone,
}: {
  open: boolean
  lines: CartLine[]
  onClose: () => void
  onDone: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title="पैसे लें">
      {open && <Body lines={lines} onDone={onDone} />}
    </Sheet>
  )
}

function Body({ lines, onDone }: { lines: CartLine[]; onDone: () => void }) {
  const total = lines.reduce((s, l) => s + l.linePaise, 0)
  const [method, setMethod] = useState<Method>('cash')
  const [received, setReceived] = useState('')
  const [customerId, setCustomerId] = useState<number | undefined>()
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)

  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [])
  const filtered = (customers ?? []).filter((c) => !query || c.name.includes(query) || c.mobile?.includes(query))
  const receivedPaise = toPaise(received)
  const change = method === 'cash' ? receivedPaise - total : 0
  const paidNow = method === 'udhar' ? Math.min(receivedPaise, total) : total

  const save = async () => {
    setSaving(true)
    try {
      await completeSale({
        lines,
        cashPaise: method === 'upi' ? 0 : paidNow,
        upiPaise: method === 'upi' ? total : 0,
        customerId: method === 'udhar' ? customerId : undefined,
      })
      toast.success(method === 'udhar' ? 'बिल बना, उधार खाते में लिखा गया' : 'बिल पूरा हुआ')
      onDone()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'बिल सेव नहीं हुआ')
    } finally {
      setSaving(false)
    }
  }

  const canSave =
    !saving &&
    (method === 'upi' || (method === 'cash' && (received === '' || change >= 0)) || (method === 'udhar' && !!customerId))

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl bg-secondary p-4 text-center text-secondary-foreground">
        <p className="text-base">कुल बिल</p>
        <p className="font-heading text-5xl font-extrabold tabular">{rupees(total)}</p>
      </div>

      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="भुगतान का तरीका">
        {(
          [
            { m: 'cash', label: 'नकद', icon: Banknote },
            { m: 'upi', label: 'UPI', icon: Smartphone },
            { m: 'udhar', label: 'उधार', icon: NotebookPen },
          ] as const
        ).map(({ m, label, icon: Icon }) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={method === m}
            onClick={() => setMethod(m)}
            className={cn(
              'flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl border-2 text-lg font-bold',
              method === m
                ? m === 'udhar'
                  ? 'border-destructive bg-destructive text-destructive-foreground'
                  : 'border-primary bg-primary text-primary-foreground'
                : 'bg-card',
            )}
          >
            <Icon className="size-7" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {method === 'cash' && (
        <>
          <div className="flex flex-wrap gap-2">
            {[total / 100, 100, 200, 500, 2000]
              .filter((v, i, a) => v * 100 >= total && a.indexOf(v) === i)
              .map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setReceived(String(v))}
                  className="min-h-12 rounded-full border-2 bg-card px-4 text-lg font-bold"
                >
                  {v * 100 === total ? 'पूरे पैसे' : `₹${v}`}
                </button>
              ))}
          </div>
          <Numpad label="ग्राहक ने कितने दिए?" value={received} onChange={setReceived} />
          {received !== '' && (
            <p
              className={cn(
                'rounded-2xl p-4 text-center font-heading text-3xl font-bold',
                change >= 0 ? 'bg-accent/30 text-accent-foreground' : 'bg-destructive/10 text-destructive',
              )}
            >
              {change >= 0 ? `वापस दें: ${rupees(change)}` : `अभी ${rupees(-change)} कम है`}
            </p>
          )}
        </>
      )}

      {method === 'upi' && (
        <p className="rounded-2xl bg-muted p-4 text-center text-lg">
          ग्राहक से {rupees(total)} UPI पर लें और पैसे आने के बाद पूरा करें।
        </p>
      )}

      {method === 'udhar' && (
        <div className="flex flex-col gap-3">
          <input
            className={inputClass}
            placeholder="ग्राहक का नाम या मोबाइल खोजें"
            aria-label="ग्राहक खोजें"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul className="flex max-h-56 flex-col gap-2 overflow-y-auto">
            {filtered.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setCustomerId(c.id)}
                  aria-pressed={customerId === c.id}
                  className={cn(
                    'flex min-h-14 w-full items-center justify-between rounded-2xl border-2 px-4 text-left',
                    customerId === c.id ? 'border-destructive bg-destructive/10' : 'bg-card',
                  )}
                >
                  <span className="text-lg font-semibold">
                    {c.name}
                    {c.village && <span className="text-sm font-normal text-muted-foreground"> · {c.village}</span>}
                  </span>
                  <span className="tabular text-destructive">{rupees(c.balancePaise)}</span>
                </button>
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="text-muted-foreground">कोई ग्राहक नहीं मिला। पहले &quot;खाते&quot; में ग्राहक जोड़ें।</li>
            )}
          </ul>
          <label className="flex flex-col gap-1.5">
            <span className="font-semibold">अभी कुछ नकद दिया? (वैकल्पिक)</span>
            <input
              className={inputClass}
              inputMode="decimal"
              placeholder="₹0"
              value={received}
              onChange={(e) => setReceived(e.target.value.replace(/[^\d.]/g, ''))}
            />
          </label>
          <p className="text-lg">
            उधार में जाएगा: <strong className="text-destructive">{rupees(total - paidNow)}</strong>
          </p>
        </div>
      )}

      <BigButton onClick={save} disabled={!canSave} variant={method === 'udhar' ? 'danger' : 'primary'}>
        {saving ? 'सेव हो रहा है…' : method === 'udhar' ? 'उधार में लिखें' : 'बिल पूरा करें'}
      </BigButton>
    </div>
  )
}
