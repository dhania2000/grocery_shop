'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { istDate } from '@/lib/core'
import { db, type Customer } from '@/lib/db'
import { dateHi, rupees, timeHi, toPaise } from '@/lib/money'
import { getJson, post, useShop } from '@/lib/sync'
import { cn } from '@/lib/utils'
import { Card, Chips, CustomerPicker, Empty, Note, Page, Row, Rs, SearchBox, Select, Spin, Text, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { openWhatsApp, printArea } from '../pos/receipt'
import { BigButton, Field, ScreenHeader, Sheet, inputClass } from '../shared'

type Item = { key: string; title: string; group: string; needs: string | null; dated: boolean }
type Data = { title: string; note?: string; columns: { key: string; label: string; type?: string }[]; rows: Record<string, any>[]; totals?: Record<string, number> }

export function ReportsScreen({ open, uuid }: { open?: string; uuid?: string }) {
  const { can } = useMe()
  const [list, setList] = useState<Item[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [key, setKey] = useState(open)
  const [books, setBooks] = useState(false)
  useEffect(() => { getJson('/api/report').then((r) => setList(r.reports), (e) => setError(e.message)) }, [])
  const one = list?.find((r) => r.key === key)
  if (one) return <View item={one} uuid={key === open ? uuid : undefined} onBack={() => setKey(undefined)} />
  if (books) return <Books onBack={() => setBooks(false)} />
  const shown = list?.filter((r) => !q || r.title.includes(q) || r.group.includes(q)) ?? []
  return (
    <div>
      <ScreenHeader title="रिपोर्ट" back={{ name: 'home' }} />
      <Page>
        {error && <Note bad>{error}। रिपोर्ट के लिए इंटरनेट चाहिए।</Note>}
        {!list && !error && <Spin />}
        {list && <SearchBox value={q} onChange={setQ} placeholder="रिपोर्ट खोजें" />}
        {[...new Set(shown.map((r) => r.group))].map((g) => <Card key={g} title={g}><div className="grid gap-2 sm:grid-cols-2">{shown.filter((r) => r.group === g).map((r) => <button key={r.key} type="button" onClick={() => setKey(r.key)} className="min-h-14 rounded-2xl border-2 px-4 text-left text-lg font-semibold">{r.title}</button>)}</div></Card>)}
        {list && can('accounting.manage') && <BigButton variant="outline" onClick={() => setBooks(true)}>हिसाब की जाँच और महीना बंद करना</BigButton>}
      </Page>
    </div>
  )
}

const day = (n: number) => istDate(Date.now() - n * 86400000)
function range(k: string): [string, string] {
  const t = day(0)
  if (k === 'yesterday') return [day(1), day(1)]
  if (k === 'week') return [day(6), t]
  if (k === 'month') return [`${t.slice(0, 7)}-01`, t]
  if (k === 'last') { const e = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, 0)).toISOString().slice(0, 10); return [`${e.slice(0, 7)}-01`, e] }
  if (k === 'year') return [`${+t.slice(5, 7) >= 4 ? t.slice(0, 4) : +t.slice(0, 4) - 1}-04-01`, t]
  return [t, t]
}
function View({ item, uuid, onBack }: { item: Item; uuid?: string; onBack: () => void }) {
  const shop = useShop()
  const { can } = useMe()
  const { go } = useNav()
  const [preset, setPreset] = useState(uuid ? 'month' : 'today')
  const [[from, to], setDates] = useState(range(preset))
  const [who, setWho] = useState(uuid ?? '')
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(false)
  const [busy, run] = useRun()
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [])
  const customer = useLiveQuery(async () => (item.needs === 'customer' && who ? db.customers.get(who) : undefined), [who, item.needs]) as Customer | undefined
  const [accounts, setAccounts] = useState<{ id: number; code: string; name: string }[]>([])
  useEffect(() => { if (item.needs === 'account') getJson('/api/query?kind=accounts').then(setAccounts, () => {}) }, [item.needs])
  const url = `/api/report?key=${item.key}&from=${from}&to=${to}${who ? `&${item.needs === 'customer' || item.needs === 'supplier' ? 'uuid' : 'id'}=${who}` : ''}`
  const ready = !item.needs || !!who
  const load = useCallback(() => { if (!ready || !from || !to) return; setData(null); setError(''); getJson(url).then(setData, (e) => setError(e.message)) }, [url, ready, from, to])
  useEffect(load, [load])
  const pick = (k: string) => { setPreset(k); if (k !== 'custom') setDates(range(k)) }
  const show = (c: Data['columns'][number], v: any) => (v === null || v === undefined || v === '' ? '' : c.type === 'money' ? rupees(Number(v)) : c.type === 'num' ? Number(v).toLocaleString('en-IN') : c.type === 'date' ? dateHi(v) : c.type === 'time' ? timeHi(+new Date(v)) : String(v))
  const num = (c: Data['columns'][number]) => c.type === 'money' || c.type === 'num'
  const list = item.needs === 'wallet' ? shop?.wallets : item.needs === 'bank' ? shop?.banks : item.needs === 'account' ? accounts : null
  const last = data?.rows[data.rows.length - 1]
  return (
    <div>
      <ScreenHeader title={item.title} action={<BigButton variant="outline" onClick={onBack}>वापस</BigButton>} />
      <Page>
        {item.needs === 'customer' && <BigButton variant="outline" onClick={() => setPicking(true)}>{customer ? customer.name : 'ग्राहक चुनें'}</BigButton>}
        {item.needs === 'supplier' && <Select label="सप्लायर" value={who} onChange={setWho}><option value="">चुनें</option>{suppliers?.map((s) => <option key={s.uuid} value={s.uuid}>{s.name}</option>)}</Select>}
        {list && <Select label="खाता" value={who} onChange={setWho}><option value="">चुनें</option>{list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}
        {item.dated && <Chips label="कब का" options={[['today', 'आज'], ['yesterday', 'कल'], ['week', '7 दिन'], ['month', 'यह महीना'], ['last', 'पिछला महीना'], ['year', 'यह साल'], ['custom', 'तारीख चुनें']]} value={preset} onChange={pick} />}
        {item.dated && preset === 'custom' && <div className="grid grid-cols-2 gap-3"><Field label="से"><input type="date" value={from} max={to} onChange={(e) => setDates([e.target.value, to])} className={inputClass} /></Field><Field label="तक"><input type="date" value={to} min={from} onChange={(e) => setDates([from, e.target.value])} className={inputClass} /></Field></div>}
        {error && <Note bad>{error} <button type="button" className="underline" onClick={load}>फिर से</button></Note>}
        {ready && !data && !error && <Spin />}
        {data && (
          <>
            <section className="print-area rounded-3xl bg-card p-4">
              <h2 className="font-heading text-xl font-bold">{shop?.shop.nameHi || shop?.shop.name} · {data.title}{customer && ` · ${customer.name}`}</h2>
              {item.dated && <p className="text-muted-foreground">{dateHi(from)}{to !== from && ` से ${dateHi(to)}`}</p>}
              {data.note && <p className="mt-1 text-base">{data.note}</p>}
              {data.rows.length ? (
                <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={data.title}>
                  <table className="w-full border-collapse text-base">
                    <thead><tr>{data.columns.map((c) => <th key={c.key} scope="col" className={cn('whitespace-nowrap border-b-2 p-2 text-left', num(c) && 'text-right')}>{c.label}</th>)}</tr></thead>
                    <tbody>{data.rows.slice(0, 1000).map((r, i) => <tr key={i} className={cn('border-b', r.bold && 'font-bold')}>{data.columns.map((c) => <td key={c.key} className={cn('p-2 align-top', num(c) && 'whitespace-nowrap text-right tabular', num(c) && Number(r[c.key]) < 0 && 'text-destructive')}>{show(c, r[c.key])}</td>)}</tr>)}</tbody>
                    {data.totals && Object.keys(data.totals).length > 0 && data.rows.length > 1 && <tfoot><tr className="border-t-2 font-bold">{data.columns.map((c, i) => <td key={c.key} className={cn('p-2', num(c) && 'whitespace-nowrap text-right tabular')}>{data.totals![c.key] !== undefined ? rupees(data.totals![c.key]) : i === 0 ? 'कुल' : ''}</td>)}</tr></tfoot>}
                  </table>
                </div>
              ) : <Empty>इस समय का कुछ नहीं मिला</Empty>}
              {data.rows.length > 1000 && <Note>पहली 1000 लाइनें दिख रही हैं, पूरी सूची Excel में डाउनलोड करें</Note>}
            </section>
            <div className="grid grid-cols-2 gap-3">
              <BigButton variant="outline" onClick={() => printArea('A4')}>छापें / PDF</BigButton>
              {can('data.export') && <><a href={`${url}&format=xlsx`} download className="flex min-h-14 items-center justify-center rounded-2xl border-2 bg-card font-heading text-xl font-bold">Excel</a><a href={`${url}&format=csv`} download className="flex min-h-14 items-center justify-center rounded-2xl border-2 bg-card font-heading text-xl font-bold">CSV</a></>}
              {item.key === 'customer_statement' && customer && <BigButton variant="outline" onClick={() => openWhatsApp(`${shop?.shop.nameHi || shop?.shop.name}\n${customer.name} जी का हिसाब (${dateHi(from)} से ${dateHi(to)})\n${data.rows.map((r) => `${r.t ? `${dateHi(istDate(+new Date(r.t)))} ` : ''}${r.what} ${r.plus ? `+${rupees(r.plus)}` : r.minus ? `-${rupees(r.minus)}` : rupees(r.balance)}`).slice(-40).join('\n')}\nअब बाकी: ${rupees(last?.balance ?? 0)}`, customer.mobile, { customerUuid: customer.uuid, template: 'statement' })}>WhatsApp</BigButton>}
              {item.key === 'customer_statement' && customer?.type === 'monthly' && can('customer.manage') && <BigButton variant="outline" disabled={busy} onClick={() => void run(() => post('statement.close', { customerUuid: customer.uuid, from, to }), 'यह महीना पक्का कर दिया')}>महीने का हिसाब पक्का करें</BigButton>}
              {customer && <BigButton variant="outline" onClick={() => go({ name: 'customer', id: customer.uuid })}>खाता खोलें</BigButton>}
            </div>
          </>
        )}
      </Page>
      <Sheet open={picking} onClose={() => setPicking(false)} title="ग्राहक चुनें"><CustomerPicker allowNew={false} onPick={(c) => { setWho(c.uuid); setPicking(false) }} /></Sheet>
    </div>
  )
}

function Books({ onBack }: { onBack: () => void }) {
  const [checks, setChecks] = useState<{ name: string; ok: boolean; detail?: string }[] | null>(null)
  const [periods, setPeriods] = useState<{ start: string; status: string }[]>([])
  const [accounts, setAccounts] = useState<{ id: number; code: string; name: string }[]>([])
  const [month, setMonth] = useState(range('last')[0].slice(0, 7))
  const [reason, setReason] = useState('')
  const [j, setJ] = useState({ debit: '', credit: '', amount: '', reason: '' })
  const [busy, run] = useRun()
  const load = useCallback(() => { getJson('/api/query?kind=periods').then(setPeriods, () => {}); getJson('/api/query?kind=accounts').then(setAccounts, () => {}) }, [])
  useEffect(load, [load])
  const closed = periods.find((p) => String(p.start).slice(0, 7) === month)?.status === 'closed'
  const options = accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)
  return (
    <div>
      <ScreenHeader title="हिसाब की जाँच" action={<BigButton variant="outline" onClick={onBack}>वापस</BigButton>} />
      <Page>
        <Card title="सारा हिसाब मिलाएँ">
          <p className="text-lg">जाँचता है कि ग्राहक, माल, गल्ला, बैंक और किताब सब बराबर हैं।</p>
          <BigButton disabled={busy} onClick={() => void run(async () => setChecks(await getJson('/api/query?kind=integrity')))}>जाँच करें</BigButton>
          {checks?.map((c) => <Row key={c.name} title={c.name} sub={c.detail} right={c.ok ? '✓' : '✗'} tone={c.ok ? 'good' : 'bad'} />)}
        </Card>
        <Card title="महीना बंद करें">
          <p className="text-lg">बंद महीने में कोई नई एंट्री नहीं जा सकती।</p>
          <Field label="महीना"><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputClass} /></Field>
          {closed && <Text label="फिर खोलने का कारण" value={reason} onChange={setReason} />}
          <BigButton variant={closed ? 'danger' : 'primary'} disabled={busy || !month || (closed && reason.trim().length < 3)} onClick={() => void run(async () => { await post('period.set', { month, status: closed ? 'open' : 'closed', reason: reason || null }); load() }, 'हो गया')}>{closed ? 'फिर से खोलें' : 'बंद करें'}</BigButton>
        </Card>
        <Card title="हाथ से एंट्री (मुनीम के लिए)">
          <Select label="नाम (Debit)" value={j.debit} onChange={(debit) => setJ({ ...j, debit })}><option value="">चुनें</option>{options}</Select>
          <Select label="जमा (Credit)" value={j.credit} onChange={(credit) => setJ({ ...j, credit })}><option value="">चुनें</option>{options}</Select>
          <Rs label="रकम" value={j.amount} onChange={(amount) => setJ({ ...j, amount })} />
          <Text label="कारण" value={j.reason} onChange={(x) => setJ({ ...j, reason: x })} />
          <BigButton disabled={busy || !j.debit || !j.credit || j.debit === j.credit || toPaise(j.amount) <= 0 || j.reason.trim().length < 3} onClick={async () => { if (await run(() => post('journal.adjust', { debit: j.debit, credit: j.credit, paise: toPaise(j.amount), reason: j.reason }), 'एंट्री हो गई')) setJ({ debit: '', credit: '', amount: '', reason: '' }) }}>एंट्री करें</BigButton>
        </Card>
      </Page>
    </div>
  )
}
