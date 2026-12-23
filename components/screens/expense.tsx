'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { db, EXPENSE_CATEGORIES } from '@/lib/db'
import { addExpense } from '@/lib/actions'
import { rupees, timeHi, toPaise, todayStart } from '@/lib/money'
import { cn } from '@/lib/utils'
import { BigButton, Numpad, ScreenHeader } from '../shared'

export function ExpenseScreen() {
  const [cat, setCat] = useState(EXPENSE_CATEGORIES[0])
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<'cash' | 'upi'>('cash')
  const today = useLiveQuery(() => db.expenses.where('createdAt').aboveOrEqual(todayStart()).reverse().toArray(), [])

  const save = async () => {
    try {
      await addExpense({ category: cat.name, amountPaise: toPaise(amount), method, personal: cat.personal })
      toast.success('खर्च लिखा गया')
      setAmount('')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'सेव नहीं हुआ')
    }
  }

  return (
    <div className="flex flex-col">
      <ScreenHeader title="खर्च लिखें" back={{ name: 'more' }} />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {EXPENSE_CATEGORIES.map((c) => (
            <button
              key={c.name}
              type="button"
              aria-pressed={cat.name === c.name}
              onClick={() => setCat(c)}
              className={cn(
                'min-h-14 rounded-2xl border-2 p-2 font-semibold leading-tight',
                cat.name === c.name ? 'border-primary bg-secondary' : 'bg-card',
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
        {cat.personal && (
          <p className="rounded-xl bg-accent/30 p-3 text-accent-foreground">
            घर का खर्च दुकान की कमाई में से नहीं घटेगा, सिर्फ गल्ले के हिसाब में दिखेगा।
          </p>
        )}
        <Numpad label="रकम" value={amount} onChange={setAmount} />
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
        <BigButton disabled={toPaise(amount) <= 0} onClick={save}>
          {`${rupees(toPaise(amount))} खर्च सेव करें`}
        </BigButton>

        {today && today.length > 0 && (
          <section aria-labelledby="today-exp">
            <h2 id="today-exp" className="mb-2 font-heading text-xl font-bold">
              आज के खर्च
            </h2>
            <ul className="flex flex-col divide-y rounded-2xl bg-card">
              {today.map((e) => (
                <li key={e.id} className="flex items-center justify-between p-4">
                  <span>
                    <span className="block font-semibold">{e.category}</span>
                    <span className="text-sm text-muted-foreground">{timeHi(e.createdAt)}</span>
                  </span>
                  <span className="font-heading text-lg font-bold tabular">{rupees(e.amountPaise)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
