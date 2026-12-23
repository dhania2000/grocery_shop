'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { MessageCircle, Phone } from 'lucide-react'
import { db } from '@/lib/db'
import { addCredit, receivePayment } from '@/lib/actions'
import { rupees, timeHi, toPaise } from '@/lib/money'
import { cn } from '@/lib/utils'
import { BigButton, Numpad, ScreenHeader, Sheet } from '../shared'

export function CustomerScreen({ id, intent }: { id: number; intent?: 'credit' | 'payment' }) {
  const customer = useLiveQuery(() => db.customers.get(id), [id])
  const entries = useLiveQuery(() => db.ledger.where('customerId').equals(id).reverse().sortBy('createdAt'), [id])
  const [mode, setMode] = useState<'credit' | 'payment' | null>(intent ?? null)

  if (!customer) return <ScreenHeader title="ग्राहक" back={{ name: 'khata' }} />

  const reminder = `नमस्ते ${customer.name} जी, अपनी दुकान पर आपका ${rupees(customer.balancePaise)} बाकी है। सुविधा अनुसार जमा करें। धन्यवाद।`

  return (
    <div className="flex flex-col">
      <ScreenHeader title={customer.name} back={{ name: 'khata' }} />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <section
          className={cn(
            'rounded-3xl p-5',
            customer.balancePaise > 0 ? 'bg-destructive text-destructive-foreground' : 'bg-primary text-primary-foreground',
          )}
        >
          <p className="text-base opacity-90">{customer.balancePaise > 0 ? 'लेना बाकी' : 'कोई बाकी नहीं'}</p>
          <p className="font-heading text-5xl font-extrabold tabular">{rupees(Math.abs(customer.balancePaise))}</p>
          {customer.balancePaise > customer.creditLimitPaise && (
            <p className="mt-2 font-semibold">उधार सीमा ({rupees(customer.creditLimitPaise)}) से ज़्यादा है</p>
          )}
        </section>

        <div className="grid grid-cols-2 gap-3">
          <BigButton variant="danger" className="min-h-20" onClick={() => setMode('credit')}>
            उधार लिखें
          </BigButton>
          <BigButton className="min-h-20" onClick={() => setMode('payment')}>
            पैसे मिले
          </BigButton>
        </div>

        {customer.mobile && (
          <div className="grid grid-cols-2 gap-3">
            <a
              href={`tel:${customer.mobile}`}
              className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 bg-card text-lg font-semibold"
            >
              <Phone className="size-5" aria-hidden="true" /> फ़ोन करें
            </a>
            {customer.balancePaise > 0 && (
              <a
                href={`https://wa.me/91${customer.mobile}?text=${encodeURIComponent(reminder)}`}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 bg-card text-lg font-semibold"
              >
                <MessageCircle className="size-5" aria-hidden="true" /> याद दिलाएँ
              </a>
            )}
          </div>
        )}

        <section aria-labelledby="history">
          <h2 id="history" className="mb-2 font-heading text-xl font-bold">
            लेन-देन
          </h2>
          <ul className="flex flex-col divide-y rounded-2xl bg-card">
            {(entries ?? []).map((e) => (
              <li key={e.id} className="flex items-center gap-3 p-4">
                <div className="flex-1">
                  <p className="font-semibold">{e.kind === 'credit' ? 'उधार दिया' : `पैसे मिले${e.method === 'upi' ? ' (UPI)' : ''}`}</p>
                  <p className="text-sm text-muted-foreground">
                    {timeHi(e.createdAt)}
                    {e.note ? ` · ${e.note}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className={cn('font-heading text-xl font-bold tabular', e.kind === 'credit' ? 'text-destructive' : 'text-primary')}>
                    {e.kind === 'credit' ? '+' : '−'}
                    {rupees(e.amountPaise)}
                  </p>
                  <p className="text-sm text-muted-foreground tabular">बाकी {rupees(e.balanceAfterPaise)}</p>
                </div>
              </li>
            ))}
            {entries && entries.length === 0 && <li className="p-4 text-muted-foreground">अभी कोई लेन-देन नहीं</li>}
          </ul>
        </section>
      </div>

      <Sheet open={mode !== null} onClose={() => setMode(null)} title={mode === 'credit' ? 'उधार लिखें' : 'पैसे मिले'}>
        {mode && <EntryForm key={mode} customerId={id} mode={mode} onDone={() => setMode(null)} />}
      </Sheet>
    </div>
  )
}

function EntryForm({ customerId, mode, onDone }: { customerId: number; mode: 'credit' | 'payment'; onDone: () => void }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [method, setMethod] = useState<'cash' | 'upi'>('cash')

  const save = async () => {
    try {
      if (mode === 'credit') await addCredit(customerId, toPaise(amount), note.trim().slice(0, 200) || undefined)
      else await receivePayment(customerId, toPaise(amount), method)
      toast.success(mode === 'credit' ? 'उधार लिखा गया' : 'पैसे जमा हुए')
      onDone()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'सेव नहीं हुआ')
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Numpad label="रकम" value={amount} onChange={setAmount} />
      {mode === 'credit' ? (
        <input
          className="min-h-14 rounded-2xl border-2 bg-card px-4 text-lg"
          placeholder="किस चीज़ का? (वैकल्पिक)"
          aria-label="नोट"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {(['cash', 'upi'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => setMethod(m)}
              className={cn('min-h-14 rounded-2xl border-2 text-lg font-bold', method === m ? 'border-primary bg-secondary' : 'bg-card')}
            >
              {m === 'cash' ? 'नकद' : 'UPI'}
            </button>
          ))}
        </div>
      )}
      <BigButton variant={mode === 'credit' ? 'danger' : 'primary'} disabled={toPaise(amount) <= 0} onClick={save}>
        {mode === 'credit' ? `${rupees(toPaise(amount))} उधार लिखें` : `${rupees(toPaise(amount))} जमा करें`}
      </BigButton>
    </div>
  )
}
