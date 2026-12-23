'use client'

import { useTodaySummary } from '@/lib/use-today'
import { rupees } from '@/lib/money'
import { cn } from '@/lib/utils'
import { ScreenHeader } from '../shared'

export function TodayScreen() {
  const s = useTodaySummary()
  if (!s) return <ScreenHeader title="आज का हिसाब" back={{ name: 'more' }} />

  const rows: { label: string; value: number; tone?: 'good' | 'bad' }[] = [
    { label: `कुल बिक्री (${s.bills} बिल)`, value: s.salesPaise },
    { label: 'सामान पर मुनाफ़ा', value: s.grossProfitPaise, tone: 'good' },
    { label: 'ऑनलाइन काम की कमाई', value: s.serviceIncomePaise, tone: 'good' },
    { label: 'बैंक सेवा फीस', value: s.bankChargePaise, tone: 'good' },
    { label: 'पक्का कमीशन', value: s.commissionConfirmedPaise, tone: 'good' },
    { label: 'दुकान के खर्च', value: -s.businessExpensePaise, tone: 'bad' },
  ]
  const cash: { label: string; value: number }[] = [
    { label: 'आज माल खरीदा', value: s.purchasePaise },
    { label: 'सप्लायरों को देना बाकी', value: s.supplierDuePaise },
    { label: 'पोर्टल से आना बाकी', value: s.pendingSettlePaise },
    { label: 'UPI में आया', value: s.upiPaise },
    { label: 'आज उधार दिया', value: s.creditGivenPaise },
    { label: 'आज उधार वापस मिला', value: s.collectedPaise },
    { label: 'घर का खर्च', value: s.personalExpensePaise },
  ]

  return (
    <div className="flex flex-col">
      <ScreenHeader title="आज का हिसाब" back={{ name: 'more' }} />
      <div className="flex flex-col gap-4 px-4 pt-4">
        <section className="rounded-3xl bg-primary p-5 text-primary-foreground">
          <p>आज की असली कमाई</p>
          <p className="font-heading text-5xl font-extrabold tabular">{rupees(s.netProfitPaise)}</p>
          {s.unverified && <p className="mt-2 text-sm opacity-90">कुछ सामान का खरीद भाव नहीं डाला है, कमाई अनुमानित है</p>}
        </section>

        <dl className="flex flex-col divide-y rounded-2xl bg-card">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between p-4">
              <dt className="text-lg">{r.label}</dt>
              <dd
                className={cn(
                  'font-heading text-xl font-bold tabular',
                  r.tone === 'good' && 'text-primary',
                  r.tone === 'bad' && 'text-destructive',
                )}
              >
                {rupees(r.value)}
              </dd>
            </div>
          ))}
        </dl>

        <section className="rounded-3xl bg-accent p-5 text-accent-foreground">
          <p>गल्ले में नकद आया (खर्च घटाकर)</p>
          <p className="font-heading text-4xl font-extrabold tabular">{rupees(s.cashNetPaise)}</p>
        </section>

        <dl className="flex flex-col divide-y rounded-2xl bg-card">
          {cash.map((r) => (
            <div key={r.label} className="flex items-center justify-between p-4">
              <dt className="text-lg">{r.label}</dt>
              <dd className="font-heading text-xl font-bold tabular">{rupees(r.value)}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between p-4">
            <dt className="text-lg font-semibold">सब ग्राहकों से लेना बाकी</dt>
            <dd className="font-heading text-xl font-bold tabular text-destructive">{rupees(s.outstandingPaise)}</dd>
          </div>
        </dl>
      </div>
    </div>
  )
}
