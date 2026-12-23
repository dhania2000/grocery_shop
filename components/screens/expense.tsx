'use client'

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Expense } from '@/lib/db'
import { addExpense, type Method } from '@/lib/actions'
import { dateHi, rupees, timeHi, toPaise } from '@/lib/money'
import { post, useShop } from '@/lib/sync'
import { Chips, Confirm, Empty, METHOD, MethodPicker, More, Page, PhotoButton, Row, Text, useRun } from '../kit'
import { useMe } from '../me'
import { BigButton, Numpad, ScreenHeader, Sheet } from '../shared'

const KIND: Record<string, string> = { business: 'दुकान', personal: 'घर', capital: 'मशीन / सामान' }
export function ExpenseScreen() {
  const shop = useShop()
  const { can } = useMe()
  const list = useLiveQuery(() => db.expenses.orderBy('createdAt').reverse().toArray(), [])
  const [cat, setCat] = useState<string | null>(null)
  const [kind, setKind] = useState<Expense['kind']>('business')
  const [amount, setAmount] = useState('')
  const [m, setM] = useState<Method>({ method: 'cash' })
  const [vendor, setVendor] = useState('')
  const [note, setNote] = useState('')
  const [again, setAgain] = useState<'none' | 'monthly' | 'yearly'>('none')
  const [bill, setBill] = useState<number | undefined>()
  const [undo, setUndo] = useState<Expense | null>(null)
  const [busy, run] = useRun()
  const pick = (c: { name: string; personal: boolean }) => { setCat(c.name); setKind(c.personal ? 'personal' : 'business'); setAmount(''); setVendor(''); setNote(''); setAgain('none'); setBill(undefined) }
  return (
    <div>
      <ScreenHeader title="खर्च लिखें" back={{ name: 'home' }} />
      <Page>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{shop?.expenseCategories.map((c) => <button key={c.name} type="button" onClick={() => pick(c)} className="min-h-16 rounded-2xl bg-card p-3 text-lg font-bold shadow-sm">{c.name}</button>)}</div>
        <h2 className="font-heading text-xl font-bold">लिखे हुए खर्च</h2>
        <More list={list ?? []} step={20}>{(e) => <Row key={e.uuid} title={e.category} sub={[timeHi(e.createdAt), METHOD[e.method] ?? e.method, e.kind !== 'business' && KIND[e.kind], e.vendor, e.note, e.nextDue && `अगला ${dateHi(e.nextDue)}`].filter(Boolean).join(' · ')} right={rupees(e.amountPaise)} rightSub={can('cash.approve') || can('accounting.manage') ? 'हटाएँ' : undefined} onClick={can('cash.approve') || can('accounting.manage') ? () => setUndo(e) : undefined} />}</More>
        {list && !list.length && <Empty>अभी कोई खर्च नहीं लिखा</Empty>}
      </Page>
      <Sheet open={!!cat} onClose={() => setCat(null)} title={cat ?? ''}>
        <div className="flex flex-col gap-4">
          <Numpad label="कितना खर्च" value={amount} onChange={setAmount} />
          <Chips label="किसका खर्च" options={[['business', 'दुकान का'], ['personal', 'घर का'], ['capital', 'मशीन / फर्नीचर']]} value={kind} onChange={setKind} />
          <MethodPicker value={m} onChange={setM} />
          <Text label="नोट" value={note} onChange={setNote} mic />
          <details className="rounded-2xl border-2 p-3"><summary className="min-h-10 cursor-pointer text-lg font-semibold">और जानकारी</summary><div className="mt-3 flex flex-col gap-4"><Text label="किसको दिए" value={vendor} onChange={setVendor} mic /><Chips label="बार-बार" options={[['none', 'एक बार'], ['monthly', 'हर महीने'], ['yearly', 'हर साल']]} value={again} onChange={setAgain} /><PhotoButton kind="bill" pdf label={bill ? 'बिल जुड़ गया' : 'बिल की फोटो'} onDone={(f) => setBill(f.id)} /></div></details>
          {kind !== 'business' && <p className="text-muted-foreground">यह दुकान की कमाई से नहीं घटेगा।</p>}
          <BigButton disabled={busy || toPaise(amount) <= 0} onClick={async () => { if (await run(() => addExpense({ category: cat!, tender: { ...m, paise: toPaise(amount) }, kind, vendor, note, recurrence: again, attachmentId: bill }), 'खर्च लिख लिया')) setCat(null) }}>{rupees(toPaise(amount))} सेव करें</BigButton>
        </div>
      </Sheet>
      <Confirm open={!!undo} onClose={() => setUndo(null)} title="खर्च हटाएँ?" danger reason yes="हाँ, हटाएँ" onYes={(reason) => post('expense.reverse', { expenseUuid: undo!.uuid, reason })}><p className="text-lg">{undo?.category} · {rupees(undo?.amountPaise ?? 0)}। पैसा वापस उसी जगह जुड़ जाएगा।</p></Confirm>
    </div>
  )
}
