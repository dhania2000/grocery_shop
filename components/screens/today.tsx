'use client'

import { rupees } from '@/lib/money'
import { speak } from '@/lib/voice'
import { useTodaySummary } from '@/lib/use-today'
import { Card, Note, Page } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { BigButton, ScreenHeader } from '../shared'

export function TodayScreen() {
  const s = useTodaySummary()
  const { can } = useMe()
  const { go } = useNav()
  if (!s) return <ScreenHeader title="आज का हिसाब" back={{ name: 'home' }} />
  const L = ({ a, b, big }: { a: string; b: number; big?: boolean }) => <div className={`flex justify-between gap-3 text-lg ${big ? 'border-t pt-2 font-heading text-2xl font-bold' : ''}`}><dt>{a}</dt><dd className="font-semibold tabular">{rupees(b)}</dd></div>
  const p = can('report.profit') ? s.profit : null
  return (
    <div>
      <ScreenHeader title="आज का हिसाब" back={{ name: 'home' }} />
      <Page>
        <BigButton variant="outline" onClick={() => speak(`आज ${s.bills} बिल बने। बिक्री ${Math.round(s.salesPaise / 100)} रुपये। उधार गया ${Math.round((s.creditPaise + s.quickCreditPaise) / 100)} रुपये। पुराना उधार वापस मिला ${Math.round(s.collectedPaise / 100)} रुपये। ${p ? `असली कमाई ${Math.round(p.netPaise / 100)} रुपये।` : ''}`)}>हिसाब सुनें</BigButton>
        <Card title={`बिक्री (${s.bills} बिल)`}><dl className="flex flex-col gap-2"><L a="नकद" b={s.cashPaise} /><L a="UPI" b={s.upiPaise} /><L a="उधार" b={s.creditPaise} /><L a="कुल बिक्री" b={s.salesPaise} big /></dl></Card>
        {p && <Card title="कमाई"><dl className="flex flex-col gap-2"><L a="किराना से (लागत घटाकर)" b={p.groceryPaise} /><L a="सारी आमदनी − माल की लागत" b={p.grossPaise} /><L a="दुकान के खर्च" b={-p.opexPaise} /><L a="असली कमाई" b={p.netPaise} big /></dl>
          {s.unsent > 0 && <Note>{s.unsent} काम अभी भेजे नहीं गए, वे इसमें नहीं जुड़े</Note>}
          {p.unverifiedBills > 0 && <Note>{p.unverifiedBills} बिल में खरीद भाव पता नहीं, कमाई अधूरी है</Note>}
          {p.uncostedCreditPaise > 0 && <Note>{rupees(p.uncostedCreditPaise)} उधार बिना सामान लिखे है, उसकी लागत नहीं घटी</Note>}
          {p.pendingCommissionPaise > 0 && <Note>{rupees(p.pendingCommissionPaise)} कमीशन अभी नहीं आया, नहीं जोड़ा</Note>}</Card>}
        <Card title="पैसा"><dl className="flex flex-col gap-2"><L a="पुराना उधार वापस मिला" b={s.collectedPaise} /><L a="ऑनलाइन काम की कमाई" b={s.serviceIncomePaise} /><L a="माल खरीदा" b={s.purchasePaise} /><L a="दुकान का खर्च" b={s.expensePaise} /><L a="घर का खर्च" b={s.personalPaise} />{s.cashNowPaise !== null && <L a="गल्ले में होने चाहिए" b={s.cashNowPaise} big />}</dl></Card>
        <Card title="बाकी"><dl className="flex flex-col gap-2"><L a="ग्राहकों से लेना" b={s.outstandingPaise} /><L a="सप्लायर को देना" b={s.supplierDuePaise} />{s.settlePaise > 0 && <L a="कंपनी से आना" b={s.settlePaise} />}</dl></Card>
        <BigButton variant="outline" onClick={() => go({ name: 'reports' })}>सारी रिपोर्ट देखें</BigButton>
      </Page>
    </div>
  )
}
