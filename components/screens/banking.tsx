'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { BANK_STATUS, BANK_TYPES, db, type BankTxn, type BankTxnType } from '@/lib/db'
import { addBankTxn, markSettled, setBankStatus } from '@/lib/finance'
import { rupees, timeHi, toPaise, todayStart } from '@/lib/money'
import { speak } from '@/lib/voice'
import { cn } from '@/lib/utils'
import { BigButton, Field, Numpad, ScreenHeader, Sheet, inputClass } from '../shared'

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : 'सेव नहीं हुआ')

export function BankingScreen() {
  const [type, setType] = useState<BankTxnType>('aeps_withdraw')
  const [amount, setAmount] = useState('')
  const [charge, setCharge] = useState('')
  const [commission, setCommission] = useState('')
  const [provider, setProvider] = useState('AEPS')
  const [name, setName] = useState('')
  const [last4, setLast4] = useState('')
  const [settleTarget, setSettleTarget] = useState<BankTxn | null>(null)

  const today = useLiveQuery(() => db.bankTxns.where('createdAt').aboveOrEqual(todayStart()).reverse().toArray(), [])
  const unsettled = useLiveQuery(
    () => db.bankTxns.filter((t) => t.status === 'success' && !t.settled && t.type === 'aeps_withdraw').toArray(),
    [],
  )

  const cfg = BANK_TYPES[type]
  const principal = type === 'balance' ? 0 : toPaise(amount)
  const chargePaise = toPaise(charge)

  const save = async (status: 'success' | 'pending') => {
    try {
      await addBankTxn({
        type,
        provider,
        customerName: name,
        refLast4: last4 || undefined,
        principalPaise: principal,
        chargePaise,
        expectedCommissionPaise: toPaise(commission),
        status,
      })
      if (status === 'success' && cfg.cash === 'out') {
        toast.success(`ग्राहक को ${rupees(principal)} नकद दें`)
        speak(`ग्राहक को ${Math.round(principal / 100)} रुपये दें`)
      } else if (status === 'success' && cfg.cash === 'in') {
        toast.success(`ग्राहक से ${rupees(principal + chargePaise)} लें`)
        speak(`ग्राहक से ${Math.round((principal + chargePaise) / 100)} रुपये लें`)
      } else {
        toast.success(status === 'pending' ? 'रुका हुआ लिख लिया — पक्का होने पर बदलें' : 'लिख लिया')
      }
      setAmount('')
      setCharge('')
      setCommission('')
      setName('')
      setLast4('')
    } catch (e) {
      fail(e)
    }
  }

  return (
    <div className="flex flex-col">
      <ScreenHeader title="पैसे निकालें / बैंक सेवा" back={{ name: 'home' }} />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <p className="rounded-2xl bg-muted p-3 text-base leading-relaxed text-muted-foreground">
          पहले बैंक पोर्टल पर लेन-देन करें। यहाँ सिर्फ हिसाब लिखा जाता है — असली पैसा पोर्टल से ही जाता है।
        </p>

        {unsettled && unsettled.length > 0 && (
          <section className="rounded-3xl bg-accent p-5 text-accent-foreground">
            <p>बैंक / पोर्टल से पैसा आना बाकी</p>
            <p className="font-heading text-4xl font-extrabold tabular">
              {rupees(unsettled.reduce((s, t) => s + t.principalPaise, 0))}
            </p>
            <p className="text-sm">{unsettled.length} लेन-देन</p>
          </section>
        )}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(Object.keys(BANK_TYPES) as BankTxnType[]).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={type === t}
              onClick={() => setType(t)}
              className={cn(
                'min-h-14 rounded-2xl border-2 p-2 text-lg font-semibold leading-tight',
                type === t ? 'border-primary bg-secondary' : 'bg-card',
              )}
            >
              {BANK_TYPES[t].label}
            </button>
          ))}
        </div>

        {type !== 'balance' && (
          <Numpad
            label={cfg.cash === 'out' ? 'ग्राहक ने कितने निकाले?' : 'कितने रुपये का काम?'}
            value={amount}
            onChange={setAmount}
          />
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="ग्राहक से फीस (₹)">
            <input
              className={inputClass}
              inputMode="decimal"
              value={charge}
              onChange={(e) => setCharge(e.target.value.replace(/[^\d.]/g, ''))}
            />
          </Field>
          <Field label="मिलने वाला कमीशन (₹)">
            <input
              className={inputClass}
              inputMode="decimal"
              value={commission}
              onChange={(e) => setCommission(e.target.value.replace(/[^\d.]/g, ''))}
            />
          </Field>
          <Field label="ग्राहक का नाम">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </Field>
          <Field label="आधार/खाते के आखिरी 4 अंक">
            <input
              className={inputClass}
              inputMode="numeric"
              value={last4}
              maxLength={4}
              onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <Field label="पोर्टल / कंपनी">
            <input className={inputClass} value={provider} onChange={(e) => setProvider(e.target.value)} maxLength={60} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <BigButton disabled={type !== 'balance' && principal <= 0} onClick={() => save('success')}>
            हो गया
          </BigButton>
          <BigButton variant="outline" disabled={type !== 'balance' && principal <= 0} onClick={() => save('pending')}>
            रुका हुआ है
          </BigButton>
        </div>

        {today && today.length > 0 && (
          <section aria-labelledby="bank-today">
            <h2 id="bank-today" className="mb-2 font-heading text-xl font-bold">
              आज के लेन-देन
            </h2>
            <ul className="flex flex-col gap-2">
              {today.map((t) => (
                <BankRow key={t.id} t={t} onSettle={() => setSettleTarget(t)} />
              ))}
            </ul>
          </section>
        )}

        {unsettled && unsettled.some((t) => t.createdAt < todayStart()) && (
          <section aria-labelledby="bank-old">
            <h2 id="bank-old" className="mb-2 font-heading text-xl font-bold">
              पुराने — पैसा आना बाकी
            </h2>
            <ul className="flex flex-col gap-2">
              {unsettled
                .filter((t) => t.createdAt < todayStart())
                .map((t) => (
                  <BankRow key={t.id} t={t} onSettle={() => setSettleTarget(t)} />
                ))}
            </ul>
          </section>
        )}
      </div>

      <Sheet open={!!settleTarget} onClose={() => setSettleTarget(null)} title="पोर्टल से पैसा आ गया">
        {settleTarget && (
          <SettleForm key={settleTarget.id} t={settleTarget} onDone={() => setSettleTarget(null)} />
        )}
      </Sheet>
    </div>
  )
}

function BankRow({ t, onSettle }: { t: BankTxn; onSettle: () => void }) {
  const change = async (s: 'success' | 'failed' | 'reversed') => {
    try {
      await setBankStatus(t.id!, s)
      toast.success(`${t.txnNo}: ${BANK_STATUS[s]}`)
    } catch (e) {
      fail(e)
    }
  }
  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-semibold">
            {BANK_TYPES[t.type].label}
            {t.customerName && ` · ${t.customerName}`}
          </p>
          <p className="text-sm text-muted-foreground">
            {t.txnNo} · {timeHi(t.createdAt)}
            {t.refLast4 && ` · XXXX${t.refLast4}`} · खुद लिखा
          </p>
        </div>
        <div className="text-right">
          <p className="font-heading text-xl font-bold tabular">{rupees(t.principalPaise)}</p>
          <p
            className={cn(
              'text-sm font-bold',
              t.status === 'success' && 'text-primary',
              (t.status === 'failed' || t.status === 'reversed') && 'text-destructive',
              t.status === 'pending' && 'text-accent-foreground',
            )}
          >
            {BANK_STATUS[t.status]}
            {t.settled && ' · पैसा आ गया'}
          </p>
        </div>
      </div>
      {t.status === 'pending' && (
        <div className="grid grid-cols-2 gap-2">
          <BigButton className="min-h-12 text-lg" onClick={() => change('success')}>
            हो गया
          </BigButton>
          <BigButton variant="danger" className="min-h-12 text-lg" onClick={() => change('failed')}>
            फेल हुआ
          </BigButton>
        </div>
      )}
      {t.status === 'success' && !t.settled && t.type === 'aeps_withdraw' && (
        <div className="grid grid-cols-2 gap-2">
          <BigButton variant="accent" className="min-h-12 text-lg" onClick={onSettle}>
            पैसा आ गया
          </BigButton>
          <BigButton variant="outline" className="min-h-12 text-lg" onClick={() => change('reversed')}>
            वापस हुआ
          </BigButton>
        </div>
      )}
    </li>
  )
}

function SettleForm({ t, onDone }: { t: BankTxn; onDone: () => void }) {
  const [commission, setCommission] = useState(String(t.expectedCommissionPaise / 100))
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          await markSettled(t.id!, toPaise(commission))
          toast.success('पैसा आने का हिसाब हो गया')
          onDone()
        } catch (err) {
          fail(err)
        }
      }}
    >
      <p className="text-lg">
        {t.txnNo} — {rupees(t.principalPaise)} बैंक / वॉलेट में आ गए?
      </p>
      <Field label="असल में मिला कमीशन (₹)">
        <input
          autoFocus
          className={inputClass}
          inputMode="decimal"
          value={commission}
          onChange={(e) => setCommission(e.target.value.replace(/[^\d.]/g, ''))}
        />
      </Field>
      <BigButton type="submit">हाँ, पैसा आ गया</BigButton>
    </form>
  )
}
