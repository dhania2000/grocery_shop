'use client'

import { useState } from 'react'
import { Mic } from 'lucide-react'
import { addCredit, addExpense, receivePayment } from '@/lib/actions'
import { db, type Customer } from '@/lib/db'
import { familyProducts, groupMap } from '@/lib/library-store'
import { priceUnit, qtyLabel, rupees } from '@/lib/money'
import { canRoute, type Permission } from '@/lib/permissions'
import { useShop } from '@/lib/sync'
import { useTodaySummary } from '@/lib/use-today'
import { cn } from '@/lib/utils'
import { speak, understand, type Ask } from '@/lib/voice'
import { GoodsOnCredit } from './goods-on-credit'
import { METHOD, Note, Row, Text, useListen, useRun } from './kit'
import { useMe } from './me'
import { useNav, type Route } from './nav'
import { BigButton, Sheet } from './shared'

/** Speak a question or a task. Anything that changes the books is shown first and saved only after a tap. */
export function Assistant({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Sheet open={open} onClose={onClose} title="बोलकर काम करें">{open && <Inside onClose={onClose} />}</Sheet>
}
function Inside({ onClose }: { onClose: () => void }) {
  const { me, can } = useMe()
  const { go } = useNav()
  const shop = useShop()
  const s = useTodaySummary()
  const [heard, setHeard] = useState('')
  const [typed, setTyped] = useState('')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [who, setWho] = useState<Customer | null>(null)
  const [busy, run] = useRun()

  const leave = (r: Route) => { onClose(); go(r) }
  const handle = async (text: string) => {
    setHeard(text)
    const a = understand(text, { products: (await familyProducts()).filter((p) => p.active), groups: [...(await groupMap()).values()].filter((g) => g.active).sort((x, y) => Number(x.level === 'type') - Number(y.level === 'type')), customers: await db.customers.toArray(), expenseCategories: shop?.expenseCategories.map((c) => c.name) ?? [], services: shop?.services })
    setAsk(a)
    setWho('customers' in a && a.customers.length === 1 ? a.customers[0] : null)
    if (a.kind === 'sale' && can('sale.create')) return leave({ name: 'pos', say: text })
    if (a.kind === 'library') {
      const g = a.group
      const r: Route = !a.add || !g ? { name: 'library', q: a.q } : g.level === 'type' ? { name: 'library', parent: g.parentUuid ?? undefined, type: g.uuid, add: 'variant' } : { name: 'library', parent: g.uuid, add: 'type' }
      if (me && canRoute(me, r)) return leave(r)
    }
    if (a.kind === 'job' && can('service.manage')) return leave({ name: 'services', write: { service: a.service, q: a.q, customerUuid: a.customerUuid } })
    if (a.kind === 'open') { const r = { name: a.screen } as Route; if (me && canRoute(me, r)) return leave(r) }
    if (a.kind === 'balance' && a.customers.length === 1) tellBalance(a.customers[0])
    if (a.kind === 'stock' && a.products[0]) speak(`${a.products[0].nameHi} ${qtyLabel(a.products[0], a.products[0].stock)} बचा है, भाव ${a.products[0].pricePaise / 100} रुपये`)
    if (a.kind === 'today' && s && can('report.view')) speak(`आज की बिक्री ${Math.round(s.salesPaise / 100)} रुपये${s.profit && can('report.profit') ? `, असली कमाई ${Math.round(s.profit.netPaise / 100)} रुपये` : ''}`)
    if (a.kind === 'dues' && s && can('report.view')) speak(`ग्राहकों से कुल ${Math.round(s.outstandingPaise / 100)} रुपये लेना है`)
    if (a.kind === 'credit' || a.kind === 'payment' || a.kind === 'expense' || a.kind === 'goods') speak('देखकर हाँ दबाएँ')
    if (a.kind === 'unknown') speak('समझ नहीं आया, फिर से बोलें')
  }
  const tellBalance = (c: Customer) => speak(c.balancePaise > 0 ? `${c.name} से ${Math.round(c.balancePaise / 100)} रुपये लेना है` : c.balancePaise < 0 ? `${c.name} के ${Math.round(-c.balancePaise / 100)} रुपये जमा हैं` : `${c.name} का हिसाब साफ है`)
  const [on, listen] = useListen((t) => void handle(t))
  const need: Partial<Record<Ask['kind'], Permission>> = { credit: 'credit.create', goods: 'credit.create', job: 'service.manage', payment: 'credit.collect', expense: 'expense.create', balance: 'customer.manage', today: 'report.view', dues: 'report.view', sale: 'sale.create' }
  const barred = ask && need[ask.kind] && !can(need[ask.kind]!) && !(ask.kind === 'balance' && (can('credit.create') || can('credit.collect'))) || (ask?.kind === 'goods' && !can('sale.create'))
  const again = () => { setAsk(null); setHeard(''); setWho(null) }
  const save = (fn: () => Promise<unknown>, done: string) => async () => { if (await run(fn, done)) { speak('लिख दिया'); again() } }

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={listen} aria-pressed={on} className={cn('mx-auto flex size-28 items-center justify-center rounded-full', on ? 'animate-pulse bg-destructive text-destructive-foreground' : 'bg-primary text-primary-foreground')} aria-label={on ? 'सुन रहे हैं, रोकें' : 'दबाकर बोलें'}><Mic className="size-14" aria-hidden="true" /></button>
      <p aria-live="polite" className="text-center text-xl font-semibold">{on ? 'सुन रहे हैं…' : heard ? `"${heard}"` : 'दबाएँ और बोलें'}</p>
      {!ask && <ul className="flex flex-col gap-1 text-center text-lg text-muted-foreground"><li>"रमेश के खाते में 200 उधार लिखो"</li><li>"महिपाल के खाते में 5 किलो चीनी जोड़ो"</li><li>"सीता ने 500 रुपये दिए"</li><li>"रमेश का कितना बाकी है"</li><li>"चीनी कितनी बची है"</li><li>"सरसों का तेल दिखाओ"</li><li>"2 किलो चीनी बेचो"</li><li>"महिपाल का पैन कार्ड का काम जोड़ो"</li><li>"बिजली का 1200 रुपये खर्च"</li></ul>}
      {barred && <Note bad>इस काम की अनुमति आपके पास नहीं है</Note>}
      {ask && !barred && (
        <>
          {(ask.kind === 'credit' || ask.kind === 'payment') && (
            <>
              {!who && <p className="text-lg font-semibold">कौन से ग्राहक?</p>}
              {(who ? [who] : ask.customers.slice(0, 6)).map((c) => <Row key={c.uuid} title={c.name} sub={[c.village, c.mobile].filter(Boolean).join(' · ')} right={rupees(ask.paise)} rightSub={ask.kind === 'credit' ? 'उधार' : `मिले, ${METHOD[ask.method]}`} tone={ask.kind === 'credit' ? 'bad' : 'good'} onClick={who ? undefined : () => setWho(c)} />)}
              {who && <BigButton variant={ask.kind === 'credit' ? 'danger' : 'primary'} disabled={busy} onClick={save(() => (ask.kind === 'credit' ? addCredit(who.uuid, ask.paise) : receivePayment(who.uuid, { method: ask.method, paise: ask.paise })), 'सेव हो गया')}>हाँ, {rupees(ask.paise)} {ask.kind === 'credit' ? 'उधार लिखें' : 'मिले'}</BigButton>}
            </>
          )}
          {ask.kind === 'goods' && <GoodsOnCredit key={heard} customers={ask.customers} items={ask.items} onLeave={onClose} onSaved={() => { speak('लिख दिया'); again() }} />}
          {ask.kind === 'expense' && <><Row title={ask.category} sub="नकद से" right={rupees(ask.paise)} /><BigButton disabled={busy} onClick={save(() => addExpense({ category: ask.category, tender: { method: 'cash', paise: ask.paise }, kind: shop?.expenseCategories.find((c) => c.name === ask.category)?.personal ? 'personal' : 'business', note: ask.note }), 'खर्च लिख लिया')}>हाँ, खर्च लिखें</BigButton></>}
          {ask.kind === 'balance' && ask.customers.slice(0, 8).map((c) => <Row key={c.uuid} title={c.name} sub={c.village} right={rupees(Math.abs(c.balancePaise))} rightSub={c.balancePaise < 0 ? 'जमा' : 'बाकी'} tone={c.balancePaise > 0 ? 'bad' : 'good'} onClick={() => leave({ name: 'customer', id: c.uuid })} />)}
          {ask.kind === 'stock' && ask.products.slice(0, 8).map((p) => <Row key={p.uuid} title={p.nameHi} sub={`${rupees(p.pricePaise)} / ${priceUnit(p)}`} right={qtyLabel(p, p.stock)} />)}
          {ask.kind === 'today' && s && <Row title="आज की बिक्री" right={rupees(s.salesPaise)} onClick={() => leave({ name: 'today' })} />}
          {ask.kind === 'dues' && s && <Row title="ग्राहकों से लेना" right={rupees(s.outstandingPaise)} tone="bad" onClick={() => leave({ name: 'khata' })} />}
          {ask.kind === 'lowstock' && s && <Row title="कम माल" right={`${s.lowStock} सामान`} onClick={() => leave({ name: 'stock' })} />}
          {ask.kind === 'unknown' && <Note>समझ नहीं आया। थोड़ा धीरे और साफ बोलें, या नीचे लिखें।</Note>}
        </>
      )}
      {ask && <BigButton variant="outline" onClick={again}>{['credit', 'goods', 'payment', 'expense'].includes(ask.kind) ? 'नहीं, रहने दें' : 'कुछ और पूछें'}</BigButton>}
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { void handle(typed); setTyped('') } }}><div className="flex-1"><Text label="या यहाँ लिखें" value={typed} onChange={setTyped} /></div><BigButton type="submit" variant="outline">ठीक</BigButton></form>
    </div>
  )
}
