'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { UserPlus } from 'lucide-react'
import { db } from '@/lib/db'
import { addCustomer } from '@/lib/actions'
import { rupees } from '@/lib/money'
import { cn } from '@/lib/utils'
import { useNav } from '../nav'
import { BigButton, Field, ScreenHeader, Sheet, inputClass } from '../shared'

export function KhataScreen({ intent }: { intent?: 'credit' | 'payment' }) {
  const { go } = useNav()
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const customers = useLiveQuery(() => db.customers.orderBy('balancePaise').reverse().toArray(), [])
  const list = (customers ?? []).filter(
    (c) => !query || c.name.includes(query) || c.mobile?.includes(query) || c.village?.includes(query),
  )
  const outstanding = (customers ?? []).reduce((s, c) => s + Math.max(0, c.balancePaise), 0)

  const title = intent === 'credit' ? 'किसका उधार लिखें?' : intent === 'payment' ? 'किससे पैसे मिले?' : 'ग्राहक खाते'

  return (
    <div className="flex flex-col">
      <ScreenHeader
        title={title}
        back={{ name: 'home' }}
        action={
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex min-h-12 items-center gap-2 rounded-full bg-primary px-4 font-semibold text-primary-foreground"
          >
            <UserPlus className="size-5" aria-hidden="true" />
            नया
          </button>
        }
      />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <div className="rounded-3xl bg-destructive p-5 text-destructive-foreground">
          <p className="text-base opacity-90">सब ग्राहकों से लेना बाकी</p>
          <p className="font-heading text-4xl font-extrabold tabular">{rupees(outstanding)}</p>
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="नाम, मोबाइल या गाँव खोजें"
          aria-label="ग्राहक खोजें"
          className={inputClass}
        />
        <ul className="flex flex-col gap-2">
          {list.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => go({ name: 'customer', id: c.id!, intent })}
                className="flex min-h-18 w-full items-center gap-3 rounded-2xl bg-card p-4 text-left shadow-sm"
              >
                <span
                  aria-hidden="true"
                  className="flex size-12 shrink-0 items-center justify-center rounded-full bg-secondary font-heading text-xl font-bold text-secondary-foreground"
                >
                  {c.name.slice(0, 1)}
                </span>
                <span className="flex-1">
                  <span className="block text-lg font-semibold">{c.name}</span>
                  <span className="text-sm text-muted-foreground">
                    {[c.village, c.mobile].filter(Boolean).join(' · ') || (c.type === 'monthly' ? 'महीने का खाता' : 'उधार खाता')}
                  </span>
                </span>
                <span
                  className={cn(
                    'font-heading text-xl font-bold tabular',
                    c.balancePaise > 0 ? 'text-destructive' : 'text-primary',
                  )}
                >
                  {rupees(c.balancePaise)}
                </span>
              </button>
            </li>
          ))}
          {customers && list.length === 0 && (
            <li className="flex flex-col items-center gap-3 py-10 text-center text-muted-foreground">
              <p className="text-lg">अभी कोई ग्राहक नहीं है</p>
              <BigButton onClick={() => setAdding(true)}>पहला ग्राहक जोड़ें</BigButton>
            </li>
          )}
        </ul>
      </div>

      <Sheet open={adding} onClose={() => setAdding(false)} title="नया ग्राहक">
        {adding && (
          <AddCustomerForm
            onDone={(id) => {
              setAdding(false)
              go({ name: 'customer', id, intent })
            }}
          />
        )}
      </Sheet>
    </div>
  )
}

function AddCustomerForm({ onDone }: { onDone: (id: number) => void }) {
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [village, setVillage] = useState('')
  const [type, setType] = useState<'udhar' | 'monthly'>('udhar')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const id = await addCustomer({ name, mobile, village, type })
      toast.success('ग्राहक जुड़ गया')
      onDone(id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'सेव नहीं हुआ')
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="ग्राहक का नाम">
        <input required maxLength={100} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="मोबाइल नंबर (वैकल्पिक)">
        <input
          className={inputClass}
          inputMode="numeric"
          maxLength={10}
          value={mobile}
          onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
        />
      </Field>
      <Field label="गाँव / मोहल्ला (वैकल्पिक)">
        <input maxLength={80} className={inputClass} value={village} onChange={(e) => setVillage(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="खाते का प्रकार">
        {(['udhar', 'monthly'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={type === t}
            onClick={() => setType(t)}
            className={cn(
              'min-h-14 rounded-2xl border-2 text-lg font-semibold',
              type === t ? 'border-primary bg-secondary' : 'bg-card',
            )}
          >
            {t === 'udhar' ? 'उधार खाता' : 'महीने का खाता'}
          </button>
        ))}
      </div>
      <BigButton type="submit">ग्राहक सेव करें</BigButton>
    </form>
  )
}
