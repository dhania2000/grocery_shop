'use client'

import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { UserPlus } from 'lucide-react'
import { istDate } from '@/lib/core'
import { db } from '@/lib/db'
import { dateHi, rupees } from '@/lib/money'
import { customerFields, search } from '@/lib/search'
import { Chips, Empty, More, Page, Pic, Row, SearchBox, useCustomers } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { BigButton, ScreenHeader, Sheet } from '../shared'
import { CustomerForm } from './customer'

export function KhataScreen({ intent }: { intent?: 'credit' | 'payment' }) {
  const { go } = useNav()
  const { can } = useMe()
  const list = useCustomers()
  const today = istDate(Date.now())
  const overdue = useLiveQuery(() => db.ledger.filter((l) => l.openPaise > 0 && !!l.dueDate).toArray().then((l) => { const m = new Map<string, string>(); for (const e of l) if (!m.has(e.customerUuid) || m.get(e.customerUuid)! > e.dueDate!) m.set(e.customerUuid, e.dueDate!); return m }), [])
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'all' | 'udhar' | 'monthly' | 'late' | 'advance'>('all')
  const [adding, setAdding] = useState(false)
  const shown = useMemo(() => search((list ?? []).filter((c) => q || tab === 'all' || (tab === 'udhar' ? c.tempPaise > 0 : tab === 'monthly' ? c.type === 'monthly' || c.monthlyPaise !== 0 : tab === 'late' ? c.balancePaise > 0 && (overdue?.get(c.uuid) ?? '9') < today : c.balancePaise < 0)).sort((a, b) => (tab === 'all' ? 0 : b.balancePaise - a.balancePaise)), q, customerFields), [list, q, tab, overdue, today])
  const due = (list ?? []).reduce((s, c) => s + Math.max(0, c.balancePaise), 0)
  return (
    <div>
      <ScreenHeader title={intent === 'credit' ? 'किसको उधार दिया?' : intent === 'payment' ? 'किसने पैसे दिए?' : 'ग्राहक खाते'} back={{ name: 'home' }} />
      <Page>
        <SearchBox value={q} onChange={setQ} placeholder="नाम, मोबाइल या गाँव" />
        {!intent && <section className="rounded-3xl bg-destructive p-5 text-destructive-foreground"><p className="opacity-90">कुल लेना बाकी</p><p className="font-heading text-4xl font-extrabold tabular">{rupees(due)}</p></section>}
        {can('customer.manage') && <BigButton variant="outline" onClick={() => setAdding(true)}><UserPlus className="size-6" aria-hidden="true" />नया ग्राहक जोड़ें</BigButton>}
        <Chips label="कौन से खाते" options={[['all', 'सब'], ['udhar', 'छोटा उधार'], ['monthly', 'महीने का खाता'], ['late', 'तारीख निकली'], ['advance', 'पैसा जमा']]} value={tab} onChange={setTab} />
        <More list={shown}>{(c) => <Row key={c.uuid} icon={<Pic src={c.photo} alt={c.name} className="size-12" />} title={c.name} sub={[c.type === 'monthly' ? 'महीने का खाता' : null, c.village, overdue?.get(c.uuid) && c.balancePaise > 0 ? `${dateHi(overdue.get(c.uuid))} तक देना था` : null].filter(Boolean).join(' · ')} right={rupees(Math.abs(c.balancePaise))} rightSub={c.balancePaise > 0 ? 'बाकी' : c.balancePaise < 0 ? 'जमा है' : 'साफ'} tone={c.balancePaise > 0 ? 'bad' : 'good'} onClick={() => go({ name: 'customer', id: c.uuid, intent })} />}</More>
        {list && !shown.length && <Empty>कोई ग्राहक नहीं मिला</Empty>}
      </Page>
      <Sheet open={adding} onClose={() => setAdding(false)} title="नया ग्राहक">{adding && <CustomerForm name={q} onDone={(id) => { setAdding(false); go({ name: 'customer', id, intent }) }} />}</Sheet>
    </div>
  )
}
