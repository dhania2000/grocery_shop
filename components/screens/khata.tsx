'use client'

import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { istDate } from '@/lib/core'
import { db, type Customer } from '@/lib/db'
import { dateHi, rupees } from '@/lib/money'
import { customerFields, search } from '@/lib/search'
import { useShop } from '@/lib/sync'
import { monthAgo, udharMessage } from '@/lib/udhar-message'
import { Chips, Empty, More, Page, Pic, Row, SearchBox, useCustomers } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { openWhatsApp, WhatsAppIcon } from '../pos/receipt'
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
  const [noMobile, setNoMobile] = useState<Customer | null>(null)
  const shop = useShop()
  // Kept ready, because a phone opens WhatsApp only straight from the tap.
  const month = useLiveQuery(async () => {
    const [sales, ledger, products] = await Promise.all([db.sales.where('createdAt').aboveOrEqual(monthAgo()).filter((s) => !!s.customerUuid).toArray(), db.ledger.where('createdAt').aboveOrEqual(monthAgo()).toArray(), db.products.toArray()])
    return { sales, ledger, modes: new Map(products.map((p) => [p.uuid, p.mode])) }
  }, [])
  const tell = (c: Customer) => {
    if (!month || !shop) return
    const text = udharMessage(c, shop.shop.nameHi || shop.shop.name || 'दुकान', month)
    if (!text) return void toast.info(`${c.name} का कोई उधार या जमा नहीं है`)
    if (!c.mobile) return can('customer.manage') ? setNoMobile(c) : void toast.error('इस ग्राहक का मोबाइल नंबर नहीं है')
    if (!c.consent) toast.info('इस ग्राहक से WhatsApp की अनुमति नहीं ली गई, पहले पूछ लें')
    openWhatsApp(text, c.mobile, can('customer.manage') ? { customerUuid: c.uuid, template: 'udhar_items' } : undefined)
  }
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
        <More list={shown}>{(c) => <div key={c.uuid} className="flex items-stretch gap-2"><div className="min-w-0 flex-1"><Row icon={<Pic src={c.photo} alt={c.name} className="size-12" />} title={c.name} sub={[c.type === 'monthly' ? 'महीने का खाता' : null, c.village, overdue?.get(c.uuid) && c.balancePaise > 0 ? `${dateHi(overdue.get(c.uuid))} तक देना था` : null].filter(Boolean).join(' · ')} right={rupees(Math.abs(c.balancePaise))} rightSub={c.balancePaise > 0 ? 'बाकी' : c.balancePaise < 0 ? 'जमा है' : 'साफ'} tone={c.balancePaise > 0 ? 'bad' : 'good'} onClick={() => go({ name: 'customer', id: c.uuid, intent })} /></div><button type="button" aria-label={`${c.name} को WhatsApp पर उधार का हिसाब भेजें`} onClick={() => tell(c)} className="flex w-14 shrink-0 items-center justify-center rounded-2xl bg-card shadow-sm active:scale-95"><WhatsAppIcon className="size-9" /></button></div>}</More>
        {list && !shown.length && <Empty>कोई ग्राहक नहीं मिला</Empty>}
        {/* Room to scroll the last WhatsApp sign clear of the round mic. */}
        <div className="h-12 md:hidden" />
      </Page>
      <Sheet open={adding} onClose={() => setAdding(false)} title="नया ग्राहक">{adding && <CustomerForm name={q} onDone={(id) => { setAdding(false); go({ name: 'customer', id, intent }) }} />}</Sheet>
      <Sheet open={!!noMobile} onClose={() => setNoMobile(null)} title="पहले मोबाइल नंबर डालें">{noMobile && <CustomerForm customer={noMobile} onDone={() => setNoMobile(null)} />}</Sheet>
    </div>
  )
}
