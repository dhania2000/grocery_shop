'use client'

import { useEffect, useRef, useState } from 'react'
import { Mic } from 'lucide-react'
import { addCredit, addExpense, receivePayment } from '@/lib/actions'
import { db, type Customer } from '@/lib/db'
import { familyProducts, groupMap } from '@/lib/library-store'
import { rupees } from '@/lib/money'
import { canRoute, type Permission } from '@/lib/permissions'
import { useShop } from '@/lib/sync'
import { useTodaySummary } from '@/lib/use-today'
import { cn } from '@/lib/utils'
import { speak } from '@/lib/voice'
import { bestHearing, goodsOf, isNo, isYes, onlyNumber, type Ask, type Memory, type VoiceData } from '@/lib/voice-ask'
import { getLearned, learn } from '@/lib/voice-learned'
import { GoodsOnCredit, type MoreGoods } from './goods-on-credit'
import { CustomerPicker, METHOD, Note, Row, Text, useListen, useRun } from './kit'
import { useMe } from './me'
import { useNav, type Route } from './nav'
import { BigButton, Sheet } from './shared'
import { BestSellers, Contact, Examples, History, LowStock, NewCustomer, PaySupplier, PeriodAnswer, Quote, SetPrice, StockAnswer, StockIn, TopDues } from './voice-answers'
import { YesButton, YesContext } from './voice-yes'

const NEED: Partial<Record<Ask['kind'], Permission[]>> = {
  credit: ['credit.create'], goods: ['credit.create'], job: ['service.manage'], payment: ['credit.collect'], expense: ['expense.create'], sale: ['sale.create'],
  balance: ['customer.manage', 'credit.create', 'credit.collect'], history: ['customer.manage', 'credit.create', 'credit.collect'], call: ['customer.manage', 'credit.create', 'credit.collect'], remind: ['customer.manage'],
  dues: ['report.view'], topdues: ['customer.manage', 'credit.create', 'credit.collect'], period: ['report.view'], cash: ['cash.open_close', 'report.view'], best: ['report.view', 'product.manage'],
  newcustomer: ['customer.manage'], setprice: ['product.manage'], instock: ['purchase.manage'], paysupplier: ['supplier.pay'], withdraw: ['banking.manage'],
}
/** These wait for a yes. */
const SAVES: Ask['kind'][] = ['credit', 'goods', 'payment', 'expense', 'newcustomer', 'setprice', 'instock', 'paysupplier']
/** "उसके खाते में…" means the one spoken of a moment ago, not the one from this morning. */
let memory: Memory & { at: number } = { at: 0 }
const remember = (m: Memory) => { memory = { ...(Date.now() - memory.at < 300000 ? memory : {}), ...m, at: Date.now() } }
const recent = (): Memory => (Date.now() - memory.at < 300000 ? memory : {})
const inWords = (paise: number) => `${Math.round(Math.abs(paise) / 100)} रुपये`

/** Speak a question or a task. Anything that changes the books is shown first and saved only after a yes: a tap, or the microphone and "हाँ". */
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
  const [turn, setTurn] = useState(0)
  const [who, setWho] = useState<Customer | null>(null)
  const [more, setMore] = useState<MoreGoods>()
  const [busy, run] = useRun()
  const yes = useRef<(() => void) | null>(null)

  const allowed = (a: Ask) => !NEED[a.kind] || NEED[a.kind]!.some(can)
  const barred = !!ask && (!allowed(ask) || (ask.kind === 'goods' && !can('sale.create')) || (ask.kind === 'period' && ask.what === 'profit' && !can('report.profit')))
  const leave = (r: Route) => { onClose(); go(r) }
  const again = () => { setAsk(null); setHeard(''); setWho(null); setMore(undefined) }
  const waiting = !!ask && !barred && (SAVES.includes(ask.kind) || ask.kind === 'remind')

  const handle = async (first: string, all: string[] = [first]) => {
    if (busy) return
    // An answer to what is on the screen, before anything new.
    if (waiting) {
      if (all.some(isNo) && !all.some((t) => onlyNumber(t))) { again(); return speak('ठीक है, नहीं लिखा') }
      if (all.some(isYes)) return yes.current ? yes.current() : speak('पहले जो बाकी है वह भरें')
      const n = all.map(onlyNumber).find(Boolean)
      if (n && ask.kind === 'goods') { setHeard(first); setMore({ n: (more?.n ?? 0) + 1, qty: n.spoken }); return speak('बदल दिया, देखकर हाँ बोलें') }
      if (n && n.num > 0 && !n.unit && 'paise' in ask && ask.kind !== 'instock') { setHeard(first); setAsk({ ...ask, paise: Math.round(n.num * 100) } as Ask); return speak(`${n.num} रुपये, सही है?`) }
    }
    const groups = [...(await groupMap()).values()].filter((g) => g.active).sort((x, y) => Number(x.level === 'type') - Number(y.level === 'type'))
    const data: VoiceData = { products: (await familyProducts()).filter((p) => p.active), groups, customers: await db.customers.toArray(), suppliers: await db.suppliers.toArray(), expenseCategories: shop?.expenseCategories.map((c) => c.name) ?? [], services: shop?.services, learned: await getLearned() }
    const { text, ask: a } = bestHearing(all, data, recent())
    // "और 2 किलो चावल" or "चीनी हटा दो" while a bill is open belongs to that bill.
    if (ask?.kind === 'goods' && !barred && (a.kind === 'sale' || a.kind === 'stock' || a.kind === 'unknown' || (a.kind === 'goods' && !a.customers.length))) {
      const items = goodsOf(text, data.products, data.learned)
      if (items.some((i) => i.matches.length)) {
        const off = /हटा|निकाल|मत|hata/.test(text)
        setHeard(text)
        setMore({ n: (more?.n ?? 0) + 1, ...(off ? { drop: items.flatMap((i) => i.matches.map((p) => p.uuid)) } : { add: items }) })
        return speak(off ? 'हटा दिया' : 'जोड़ दिया, देखकर हाँ बोलें')
      }
    }
    setHeard(text)
    setTurn((n) => n + 1)
    setMore(undefined)
    setAsk(a)
    const person = 'customers' in a && a.customers.length === 1 ? a.customers[0] : null
    setWho(person)
    if (person) remember({ customer: person.name })
    const item = 'products' in a && a.products.length === 1 ? a.products[0] : 'items' in a && a.items.length === 1 && a.items[0].matches.length === 1 ? a.items[0].matches[0] : null
    if (item) remember({ product: item.nameHi })
    if (!allowed(a)) return speak('इस काम की अनुमति आपके पास नहीं है')

    if (a.kind === 'sale') return leave({ name: 'pos', say: text })
    if (a.kind === 'withdraw') return leave({ name: 'banking', withdraw: a.paise })
    if (a.kind === 'library') {
      const g = a.group
      const r: Route = !a.add || !g ? { name: 'library', q: a.q } : g.level === 'type' ? { name: 'library', parent: g.parentUuid ?? undefined, type: g.uuid, add: 'variant' } : { name: 'library', parent: g.uuid, add: 'type' }
      if (me && canRoute(me, r)) return leave(r)
    }
    if (a.kind === 'job') return leave({ name: 'services', write: { service: a.service, q: a.q, customerUuid: a.customerUuid } })
    if (a.kind === 'open') { const r = { name: a.screen } as Route; if (me && canRoute(me, r)) return leave(r) }
    if (a.kind === 'balance' && person) speak(person.balancePaise > 0 ? `${person.name} से ${inWords(person.balancePaise)} लेना है` : person.balancePaise < 0 ? `${person.name} के ${inWords(person.balancePaise)} जमा हैं` : `${person.name} का हिसाब साफ है`)
    if (a.kind === 'dues' && s) speak(`ग्राहकों से कुल ${inWords(s.outstandingPaise)} लेना है`)
    if (a.kind === 'cash' && s) speak(s.cashNowPaise === null ? 'गल्ला खोलने के बाद दिखेगा' : `गल्ले में ${inWords(s.cashNowPaise)} होने चाहिए`)
    if (a.kind === 'credit' || a.kind === 'payment') speak(person ? `${person.name}${a.kind === 'credit' ? ' को' : ' से'} ${inWords(a.paise)} ${a.kind === 'credit' ? 'उधार' : 'मिले'}, सही है?` : 'कौन से ग्राहक?')
    else if (SAVES.includes(a.kind)) speak('देखकर हाँ बोलें या दबाएँ')
    if (a.kind === 'unknown') speak('समझ नहीं आया, फिर से बोलें')
  }
  const [on, listen, part, start] = useListen((t, all) => void handle(t, all))
  // The microphone button was tapped to get here, so it listens at once. If it cannot, the big button says why.
  const begun = useRef(false)
  useEffect(() => { if (!begun.current) { begun.current = true; start(true) } })

  const save = (fn: () => Promise<unknown>, done: string, say = 'लिख दिया') => async () => { if (await run(fn, done)) { speak(say); again() } }
  const pick = (c: Customer) => { setWho(c); remember({ customer: c.name }); if (ask && 'name' in ask && ask.kind !== 'newcustomer') void learn('c', ask.name, c.uuid) }

  return (
    <YesContext.Provider value={yes}>
    <div className="flex flex-col gap-4">
      <button type="button" onClick={listen} aria-pressed={on} className={cn('mx-auto flex items-center justify-center rounded-full', ask ? 'size-20' : 'size-28', on ? 'animate-pulse bg-destructive text-destructive-foreground' : 'bg-primary text-primary-foreground')} aria-label={on ? 'सुन रहे हैं, रोकें' : 'दबाकर बोलें'}><Mic className={ask ? 'size-10' : 'size-14'} aria-hidden="true" /></button>
      <p aria-live="polite" className="text-center text-xl font-semibold">{on ? part || 'सुन रहे हैं…' : heard ? `"${heard}"` : 'दबाएँ और बोलें'}</p>
      {!ask && <Examples />}
      {barred && <Note bad>इस काम की अनुमति आपके पास नहीं है</Note>}
      {ask && !barred && (
        <div key={turn} className="flex flex-col gap-4">
          {(ask.kind === 'credit' || ask.kind === 'payment') && (
            <>
              {!who && !ask.customers.length && <><Note>{ask.name ? `"${ask.name}" नाम का ग्राहक नहीं मिला` : 'ग्राहक नहीं मिला'}। सूची से चुनें{can('customer.manage') ? ' या नया जोड़ें' : ''}।</Note><CustomerPicker allowNew={can('customer.manage')} heard={ask.name} onPick={pick} /></>}
              {!who && ask.customers.length > 0 && <p className="text-lg font-semibold">कौन से ग्राहक?</p>}
              {(who ? [who] : ask.customers.slice(0, 6)).map((c) => <Row key={c.uuid} title={c.name} sub={[c.village, c.mobile, who && c.balancePaise ? `${c.balancePaise < 0 ? 'जमा' : 'पहले से बाकी'} ${rupees(Math.abs(c.balancePaise))}` : ''].filter(Boolean).join(' · ')} right={rupees(ask.paise)} rightSub={ask.kind === 'credit' ? 'उधार' : `मिले, ${METHOD[ask.method]}`} tone={ask.kind === 'credit' ? 'bad' : 'good'} onClick={who ? undefined : () => pick(c)} />)}
              {who && <YesButton variant={ask.kind === 'credit' ? 'danger' : 'primary'} disabled={busy} onClick={save(() => (ask.kind === 'credit' ? addCredit(who.uuid, ask.paise) : receivePayment(who.uuid, { method: ask.method, paise: ask.paise })), 'सेव हो गया', after(who.balancePaise + (ask.kind === 'credit' ? ask.paise : -ask.paise)))}>हाँ, {rupees(ask.paise)} {ask.kind === 'credit' ? 'उधार लिखें' : 'मिले'}</YesButton>}
              {who && <BigButton variant="outline" onClick={() => setAsk({ ...ask, kind: ask.kind === 'credit' ? 'payment' : 'credit' })}>{ask.kind === 'credit' ? 'उधार नहीं, पैसे मिले' : 'पैसे नहीं मिले, उधार दिया'}</BigButton>}
            </>
          )}
          {ask.kind === 'goods' && <GoodsOnCredit customers={ask.customers} items={ask.items} heard={ask.name} paidPaise={ask.paidPaise} method={ask.method} more={more} onSaved={(c, due) => { remember({ customer: c.name }); speak(after(due)); again() }} />}
          {ask.kind === 'expense' && <><Row title={ask.category} sub="नकद से" right={rupees(ask.paise)} /><YesButton disabled={busy} onClick={save(() => addExpense({ category: ask.category, tender: { method: 'cash', paise: ask.paise }, kind: shop?.expenseCategories.find((c) => c.name === ask.category)?.personal ? 'personal' : 'business', note: ask.note }), 'खर्च लिख लिया')}>हाँ, खर्च लिखें</YesButton></>}
          {ask.kind === 'newcustomer' && <NewCustomer ask={ask} busy={busy} save={save} onAdded={(name) => remember({ customer: name })} />}
          {ask.kind === 'setprice' && <SetPrice products={ask.products} paise={ask.paise} busy={busy} save={save} />}
          {ask.kind === 'instock' && <StockIn ask={ask} busy={busy} save={save} />}
          {ask.kind === 'paysupplier' && <PaySupplier ask={ask} busy={busy} save={save} />}
          {ask.kind === 'balance' && ask.customers.slice(0, 8).map((c) => <Row key={c.uuid} title={c.name} sub={c.village} right={rupees(Math.abs(c.balancePaise))} rightSub={c.balancePaise < 0 ? 'जमा' : 'बाकी'} tone={c.balancePaise > 0 ? 'bad' : 'good'} onClick={() => leave({ name: 'customer', id: c.uuid })} />)}
          {(ask.kind === 'history' || ask.kind === 'call' || ask.kind === 'remind') && (!who ? <><p className="text-lg font-semibold">कौन से ग्राहक?</p>{ask.customers.slice(0, 8).map((c) => <Row key={c.uuid} title={c.name} sub={[c.village, c.mobile].filter(Boolean).join(' · ')} onClick={() => pick(c)} />)}</> : ask.kind === 'history' ? <History c={who} leave={leave} /> : <Contact kind={ask.kind} c={who} />)}
          {ask.kind === 'stock' && <StockAnswer products={ask.products} />}
          {ask.kind === 'quote' && <Quote items={ask.items} onBill={can('sale.create') && ask.items.every((i) => i.matches.length) ? () => leave({ name: 'pos', say: ask.items.map((i) => i.spoken).join(' और ') }) : undefined} />}
          {ask.kind === 'period' && <PeriodAnswer period={ask.period} what={ask.what} leave={leave} />}
          {ask.kind === 'cash' && s && (s.cashNowPaise === null ? <Note>गल्ला खोलने के बाद दिखेगा</Note> : <Row title="गल्ले में होना चाहिए" right={rupees(s.cashNowPaise)} onClick={() => leave({ name: 'galla' })} />)}
          {ask.kind === 'dues' && s && <Row title="ग्राहकों से लेना" right={rupees(s.outstandingPaise)} tone="bad" onClick={() => leave({ name: 'khata' })} />}
          {ask.kind === 'topdues' && <TopDues leave={leave} />}
          {ask.kind === 'best' && <BestSellers />}
          {ask.kind === 'lowstock' && <LowStock leave={leave} />}
          {ask.kind === 'help' && <Examples all />}
          {ask.kind === 'unknown' && <><Note>समझ नहीं आया। थोड़ा धीरे और साफ बोलें, या नीचे लिखें।</Note><Examples /></>}
        </div>
      )}
      {ask && <BigButton variant="outline" onClick={again}>{SAVES.includes(ask.kind) ? 'नहीं, रहने दें' : 'कुछ और पूछें'}</BigButton>}
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { void handle(typed); setTyped('') } }}><div className="flex-1"><Text label="या यहाँ लिखें" value={typed} onChange={setTyped} /></div><BigButton type="submit" variant="outline">ठीक</BigButton></form>
    </div>
    </YesContext.Provider>
  )
}
const after = (duePaise: number) => `लिख दिया। अब कुल ${inWords(duePaise)} ${duePaise < 0 ? 'जमा हैं' : 'बाकी'}`
