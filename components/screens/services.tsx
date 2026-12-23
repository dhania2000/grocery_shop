'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { Plus } from 'lucide-react'
import { db, SERVICES, SERVICE_STATUS, type ServiceStatus } from '@/lib/db'
import { addServiceJob, setServiceStatus } from '@/lib/actions'
import { rupees, timeHi, toPaise } from '@/lib/money'
import { cn } from '@/lib/utils'
import { BigButton, Field, ScreenHeader, Sheet, inputClass } from '../shared'

const FLOW: ServiceStatus[] = ['received', 'in_progress', 'submitted', 'ready', 'delivered']

export function ServicesScreen() {
  const [adding, setAdding] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const jobs = useLiveQuery(() => db.services.orderBy('createdAt').reverse().toArray(), [])
  const list = (jobs ?? []).filter((j) => (showDone ? j.status === 'delivered' : j.status !== 'delivered'))

  return (
    <div className="flex flex-col">
      <ScreenHeader
        title="ऑनलाइन काम"
        back={{ name: 'home' }}
        action={
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex min-h-12 items-center gap-2 rounded-full bg-primary px-4 font-semibold text-primary-foreground"
          >
            <Plus className="size-5" aria-hidden="true" /> नया काम
          </button>
        }
      />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-muted p-1">
          {[false, true].map((d) => (
            <button
              key={String(d)}
              type="button"
              aria-pressed={showDone === d}
              onClick={() => setShowDone(d)}
              className={cn('min-h-12 rounded-xl text-lg font-semibold', showDone === d && 'bg-card shadow-sm')}
            >
              {d ? 'पूरे हुए' : 'बाकी काम'}
            </button>
          ))}
        </div>

        <ul className="flex flex-col gap-3">
          {list.map((j) => {
            const next = FLOW[FLOW.indexOf(j.status) + 1]
            const due = j.govtFeePaise + j.chargePaise - j.paidPaise
            return (
              <li key={j.id} className="flex flex-col gap-3 rounded-3xl bg-card p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-heading text-xl font-bold">{j.service}</p>
                    <p className="text-muted-foreground">
                      {j.applicant}
                      {j.mobile ? ` · ${j.mobile}` : ''} · {j.jobNo}
                    </p>
                    <p className="text-sm text-muted-foreground">{timeHi(j.createdAt)}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-accent/30 px-3 py-1 text-sm font-bold text-accent-foreground">
                    {SERVICE_STATUS[j.status]}
                  </span>
                </div>
                <p className="text-base">
                  सरकारी फीस {rupees(j.govtFeePaise)} · सेवा शुल्क {rupees(j.chargePaise)}
                  {due > 0 && <strong className="text-destructive"> · बाकी {rupees(due)}</strong>}
                </p>
                {next && (
                  <BigButton
                    variant="outline"
                    onClick={async () => {
                      await setServiceStatus(j.id!, next)
                      toast.success(SERVICE_STATUS[next])
                    }}
                  >
                    {`आगे: ${SERVICE_STATUS[next]}`}
                  </BigButton>
                )}
              </li>
            )
          })}
          {jobs && list.length === 0 && (
            <li className="py-10 text-center text-lg text-muted-foreground">
              {showDone ? 'अभी कोई काम पूरा नहीं हुआ' : 'कोई काम बाकी नहीं'}
            </li>
          )}
        </ul>
      </div>

      <Sheet open={adding} onClose={() => setAdding(false)} title="नया ऑनलाइन काम">
        {adding && <NewJob onDone={() => setAdding(false)} />}
      </Sheet>
    </div>
  )
}

function NewJob({ onDone }: { onDone: () => void }) {
  const [service, setService] = useState(SERVICES[0])
  const [applicant, setApplicant] = useState('')
  const [mobile, setMobile] = useState('')
  const [govt, setGovt] = useState(String(SERVICES[0].govt))
  const [charge, setCharge] = useState(String(SERVICES[0].charge))
  const [paidFull, setPaidFull] = useState(true)

  const total = toPaise(govt) + toPaise(charge)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await addServiceJob({
        service: service.name,
        applicant,
        mobile: /^[6-9]\d{9}$/.test(mobile) ? mobile : undefined,
        govtFeePaise: toPaise(govt),
        chargePaise: toPaise(charge),
        paidPaise: paidFull ? total : 0,
      })
      toast.success('काम दर्ज हुआ')
      onDone()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'सेव नहीं हुआ')
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2">
        {SERVICES.map((s) => (
          <button
            key={s.name}
            type="button"
            aria-pressed={service.name === s.name}
            onClick={() => {
              setService(s)
              setGovt(String(s.govt))
              setCharge(String(s.charge))
            }}
            className={cn(
              'min-h-14 rounded-2xl border-2 p-2 text-base font-semibold leading-tight',
              service.name === s.name ? 'border-primary bg-secondary' : 'bg-card',
            )}
          >
            {s.name}
          </button>
        ))}
      </div>
      <Field label="आवेदक का नाम">
        <input required maxLength={100} className={inputClass} value={applicant} onChange={(e) => setApplicant(e.target.value)} />
      </Field>
      <Field label="मोबाइल (वैकल्पिक)">
        <input
          className={inputClass}
          inputMode="numeric"
          maxLength={10}
          value={mobile}
          onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="सरकारी फीस ₹">
          <input className={inputClass} inputMode="decimal" value={govt} onChange={(e) => setGovt(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
        <Field label="सेवा शुल्क ₹">
          <input className={inputClass} inputMode="decimal" value={charge} onChange={(e) => setCharge(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
      </div>
      <label className="flex min-h-14 items-center gap-3 rounded-2xl bg-muted px-4 text-lg font-semibold">
        <input type="checkbox" checked={paidFull} onChange={(e) => setPaidFull(e.target.checked)} className="size-6 accent-primary" />
        पूरे पैसे मिल गए ({rupees(total)})
      </label>
      <BigButton type="submit">काम सेव करें</BigButton>
    </form>
  )
}
