'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { istDate, JOB_CLOSED, JOB_NEXT, JOB_STATUS, type JobStatus } from '@/lib/core'
import { db, type Customer, type JobDoc, type ServiceJob } from '@/lib/db'
import { addJob, collectJob, setJobStatus, type Method, type Tender } from '@/lib/actions'
import { dateHi, fromPaise, rupees, timeHi, toPaise } from '@/lib/money'
import { search } from '@/lib/search'
import { getJson, post, useShop } from '@/lib/sync'
import { Card, Check, Chips, CustomerPicker, Empty, METHOD, MethodPicker, Mobile, More, Note, Page, PhotoButton, Row, Rs, SearchBox, Select, TenderEditor, Text, useRun } from '../kit'
import { useMe } from '../me'
import { useNav, type Route } from '../nav'
import { openWhatsApp, printArea } from '../pos/receipt'
import { toast } from 'sonner'
import { RemoveButton } from '../remove'
import { BigButton, Field, ScreenHeader, Sheet, inputClass } from '../shared'

export const jobDue = (j: ServiceJob) => Math.max(0, j.totalPaise - j.paidPaise - j.khataPaise)
type Service = NonNullable<ReturnType<typeof useShop>>['services'][number]

type Write = Extract<Route, { name: 'services' }>['write']
export function ServicesScreen({ write }: { write?: Write }) {
  const { go } = useNav()
  const jobs = useLiveQuery(() => db.services.orderBy('createdAt').reverse().toArray(), [])
  const { can } = useMe()
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'open' | 'docs' | 'ready' | 'due' | 'late' | 'all'>('open')
  const [view, setView] = useState<'new' | 'list' | null>(write ? 'new' : null)
  const today = istDate(Date.now())
  const list = useMemo(() => search((jobs ?? []).filter((j) => { const closed = JOB_CLOSED.includes(j.status); return q || tab === 'all' || (tab === 'open' ? !closed : tab === 'docs' ? j.status === 'documents_pending' || j.status === 'objection' : tab === 'ready' ? ['ready', 'completed', 'approved'].includes(j.status) : tab === 'due' ? jobDue(j) > 0 && !['cancelled', 'refunded'].includes(j.status) : !closed && [j.expectedDate, j.followupDate].some((d) => d && d <= today)) }).sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.createdAt - a.createdAt), q, (j) => [j.applicant, j.jobNo, j.mobile, j.applicationNo, j.service]), [jobs, q, tab, today])
  if (view === 'new') return <NewJob start={write} onDone={(id) => { setView(null); if (id) go({ name: 'job', id }) }} />
  if (view === 'list') return <Catalogue onDone={() => setView(null)} />
  return (
    <div>
      <ScreenHeader title="ऑनलाइन काम" back={{ name: 'home' }} />
      <Page>
        <BigButton onClick={() => setView('new')}>+ नया काम लिखें</BigButton>
        <SearchBox value={q} onChange={setQ} placeholder="नाम, मोबाइल या काम नंबर" />
        <Chips label="कौन से काम" options={[['open', 'चालू'], ['late', 'आज देखें'], ['docs', 'दस्तावेज बाकी'], ['ready', 'तैयार'], ['due', 'पैसे बाकी'], ['all', 'सब']]} value={tab} onChange={setTab} />
        <More list={list}>{(j) => <Row key={j.uuid} title={<>{j.urgent && <span className="text-destructive">जल्दी · </span>}{j.applicant}</>} sub={`${j.service} · ${j.jobNo ?? 'भेजना बाकी'}${j.expectedDate ? ` · ${dateHi(j.expectedDate)}` : ''}`} right={<span className="text-base">{JOB_STATUS[j.status]}</span>} rightSub={jobDue(j) > 0 ? `${rupees(jobDue(j))} बाकी` : undefined} onClick={() => go({ name: 'job', id: j.uuid })} />}</More>
        {jobs && !list.length && <Empty>यहाँ कोई काम नहीं</Empty>}
        {can('settings.manage') && <BigButton variant="outline" onClick={() => setView('list')}>सेवाएँ और उनकी फीस बदलें</BigButton>}
      </Page>
    </div>
  )
}

function NewJob({ start, onDone }: { start?: Write; onDone: (id?: string) => void }) {
  const shop = useShop()
  const { can } = useMe()
  const [svc, setSvc] = useState<Service | null>(null)
  const [q, setQ] = useState(start?.q ?? '')
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [picking, setPicking] = useState(false)
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [fee, setFee] = useState({ govt: '', portal: '', charge: '', other: '' })
  const [docs, setDocs] = useState<JobDoc[]>([])
  const [pay, setPay] = useState<Tender[]>([])
  const [khata, setKhata] = useState(false)
  const [date, setDate] = useState('')
  const [urgent, setUrgent] = useState(false)
  const [who, setWho] = useState('')
  const [note, setNote] = useState('')
  const [busy, run] = useRun()
  const pick = (s: Service) => {
    setSvc(s)
    setFee({ govt: fromPaise(s.govtFeePaise), portal: fromPaise(s.portalPaise), charge: fromPaise(s.chargePaise), other: '' })
    setDocs(s.documents.split(/[,\n]/).map((d: string) => d.trim()).filter(Boolean).map((d: string) => ({ name: d, received: false })))
    setDate(s.days ? istDate(Date.now() + s.days * 86400000) : '')
  }
  const takeCustomer = (c: Customer) => { setCustomer(c); setName((n) => n || c.name); setMobile((m) => m || c.mobile || '') }
  // What was spoken is filled in once, when the lists are there.
  const filled = useRef(false)
  useEffect(() => {
    if (!start || !shop || filled.current) return
    filled.current = true
    const s = shop.services.find((x) => x.id === start.service && x.active)
    if (s) pick(s)
    if (start.customerUuid) void db.customers.get(start.customerUuid).then((c) => c && takeCustomer(c))
  })
  if (!svc) {
    const list = search((shop?.services ?? []).filter((s) => s.active), q, (s) => [s.name, s.nameEn, s.category])
    return <div><ScreenHeader title="कौन सा काम?" action={<BigButton variant="outline" onClick={() => onDone()}>वापस</BigButton>} /><Page><SearchBox value={q} onChange={setQ} placeholder="सेवा का नाम" />{list.map((s) => <Row key={s.id} title={s.name} sub={s.category} right={rupees(s.govtFeePaise + s.portalPaise + s.chargePaise)} onClick={() => pick(s)} />)}</Page></div>
  }
  const p = { govtFeePaise: toPaise(fee.govt), portalPaise: toPaise(fee.portal), chargePaise: toPaise(fee.charge), otherPaise: toPaise(fee.other) }
  const total = p.govtFeePaise + p.portalPaise + p.chargePaise + p.otherPaise
  const left = total - pay.reduce((s, x) => s + x.paise, 0)
  const set = (k: keyof typeof fee) => (v: string) => setFee({ ...fee, [k]: v })
  return (
    <div>
      <ScreenHeader title={svc.name} action={<BigButton variant="outline" onClick={() => setSvc(null)}>वापस</BigButton>} />
      <Page>
        <Text label="आवेदक का नाम" value={name} onChange={setName} mic />
        <Mobile value={mobile} onChange={setMobile} />
        {can('credit.create') && <BigButton variant="outline" onClick={() => setPicking(true)}>{customer ? `खाता: ${customer.name}` : 'ग्राहक खाते से जोड़ें (ज़रूरी नहीं)'}</BigButton>}
        <Card title="फीस">
          <div className="grid grid-cols-2 gap-3"><Rs label="सरकारी फीस" value={fee.govt} onChange={set('govt')} /><Rs label="पोर्टल चार्ज" value={fee.portal} onChange={set('portal')} /><Rs label="हमारा मेहनताना" value={fee.charge} onChange={set('charge')} /><Rs label="प्रिंट / दूसरा" value={fee.other} onChange={set('other')} /></div>
          <p className="flex justify-between font-heading text-2xl font-bold"><span>कुल</span><span>{rupees(total)}</span></p>
          <p className="text-muted-foreground">कमाई सिर्फ {rupees(p.chargePaise + p.otherPaise)} है। बाकी सरकार/पोर्टल को जाएगा।</p>
        </Card>
        <Card title="अभी कितने मिले"><TenderEditor value={pay} onChange={setPay} total={total} />{left > 0 && <p className="font-semibold text-destructive">{rupees(left)} बाकी</p>}{left < 0 && <p className="font-semibold text-destructive">पैसे कुल से {rupees(-left)} ज़्यादा हैं</p>}{left > 0 && customer && <Check label={`बाकी ${customer.name} के खाते में लिखें`} checked={khata} onChange={setKhata} />}</Card>
        <Card title="दस्तावेज"><Docs docs={docs} onChange={setDocs} /></Card>
        <Field label="कब तक होगा"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} /></Field>
        <Select label="कौन करेगा" value={who} onChange={setWho}><option value="">मैं</option>{shop?.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Check label="जल्दी का काम" checked={urgent} onChange={setUrgent} />
        <Text label="नोट" value={note} onChange={setNote} mic />
        <Note>OTP, पासवर्ड या पूरा आधार नंबर यहाँ कभी न लिखें।</Note>
        <BigButton disabled={busy} onClick={() => void run(async () => onDone(await addJob({ serviceId: svc.id, service: svc.name, applicant: name, mobile, customerUuid: customer?.uuid, ...p, payments: pay, toKhata: khata && !!customer, documents: docs, expectedDate: date || null, assignedTo: Number(who) || undefined, urgent, note, expectedCommissionPaise: svc.commissionPaise })), 'काम लिख लिया')}>काम सेव करें</BigButton>
      </Page>
      <Sheet open={picking} onClose={() => setPicking(false)} title="ग्राहक चुनें"><CustomerPicker allowNew={can('customer.manage')} onPick={(c) => { takeCustomer(c); setPicking(false) }} /></Sheet>
    </div>
  )
}
function Docs({ docs, onChange }: { docs: JobDoc[]; onChange: (d: JobDoc[]) => void }) {
  const [more, setMore] = useState('')
  return <>{docs.map((d, i) => <Check key={d.name} label={d.name} checked={d.received} onChange={(v) => onChange(docs.map((x, j) => (j === i ? { ...x, received: v } : x)))} />)}<div className="flex items-end gap-2"><div className="flex-1"><Text label="और दस्तावेज" value={more} onChange={setMore} /></div><BigButton variant="outline" disabled={!more.trim() || docs.some((d) => d.name === more.trim())} onClick={() => { onChange([...docs, { name: more.trim().slice(0, 80), received: true }]); setMore('') }}>+</BigButton></div></>
}

export function JobScreen({ id }: { id: string }) {
  const j = useLiveQuery(async () => (await db.services.get(id)) ?? null, [id])
  const customer = useLiveQuery(async () => (j?.customerUuid ? db.customers.get(j.customerUuid) : undefined), [j?.customerUuid])
  const shop = useShop()
  const { can } = useMe()
  const [view, setView] = useState<'collect' | 'fee' | 'refund' | 'edit' | 'status' | 'print' | null>(null)
  const [to, setTo] = useState<JobStatus | null>(null)
  const [note, setNote] = useState('')
  const [appNo, setAppNo] = useState('')
  const [history, setHistory] = useState<{ status: JobStatus; note: string | null; at: string; who: string | null }[] | null>(null)
  const [busy, run] = useRun()
  if (j === undefined) return null
  if (!j) return <div><ScreenHeader title="काम" back={{ name: 'services' }} /><Page><Empty>यह काम नहीं मिला</Empty></Page></div>
  const due = jobDue(j)
  const synced = !!j.jobNo
  const next = JOB_NEXT[j.status].filter((s) => (s === 'cancelled' ? j.paidPaise + j.khataPaise - j.refundedPaise === 0 : s === 'refund_pending' ? j.paidPaise + j.khataPaise > j.refundedPaise : true))
  const feeLeft = j.govtFeePaise + j.portalPaise - j.feePaidPaise
  const change = (s: JobStatus) => { setTo(s); setNote(''); setAppNo(j.applicationNo ?? ''); setView('status') }
  const msg = `नमस्ते ${j.applicant} जी,\nआपका "${j.service}" (${j.jobNo ?? ''}) अब: ${JOB_STATUS[j.status]}।${due > 0 ? `\nबाकी: ${rupees(due)}` : ''}\n${shop?.shop.nameHi || shop?.shop.name || ''}`
  return (
    <div>
      <ScreenHeader title={j.applicant} back={{ name: 'services' }} />
      <Page>
        <article className={view === 'print' ? 'print-area flex flex-col gap-1 rounded-3xl bg-white p-5 text-black' : 'flex flex-col gap-1 rounded-3xl bg-card p-5 shadow-sm'}>
          <p className="font-heading text-2xl font-bold">{j.service}</p>
          <p className="text-lg">{j.jobNo ?? 'नंबर इंटरनेट आने पर मिलेगा'} · {timeHi(j.createdAt)}</p>
          <p className="font-heading text-xl font-bold text-primary">{JOB_STATUS[j.status]}{j.urgent && ' · जल्दी'}</p>
          <p>{[j.mobile, j.applicationNo && `आवेदन नं. ${j.applicationNo}`, j.expectedDate && `${dateHi(j.expectedDate)} तक`, j.assignedName].filter(Boolean).join(' · ')}</p>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 border-t pt-2 text-lg"><dt>सरकारी / पोर्टल फीस</dt><dd className="text-right">{rupees(j.govtFeePaise + j.portalPaise)}</dd><dt>मेहनताना</dt><dd className="text-right">{rupees(j.chargePaise + j.otherPaise)}</dd><dt>मिले</dt><dd className="text-right">{rupees(j.paidPaise)}</dd>{j.khataPaise > 0 && <><dt>खाते में</dt><dd className="text-right">{rupees(j.khataPaise)}</dd></>}{j.refundedPaise > 0 && <><dt>लौटाए</dt><dd className="text-right">{rupees(j.refundedPaise)}</dd></>}<dt className="font-bold">बाकी</dt><dd className="text-right font-bold">{rupees(due)}</dd></dl>
          {j.note && <p className="text-muted-foreground">{j.note}</p>}
        </article>
        {!synced && <Note>यह काम अभी सर्वर पर नहीं गया। इंटरनेट आने पर फीस जमा और रिफंड चालू होंगे।</Note>}
        {next[0] && !['cancelled', 'refund_pending'].includes(next[0]) && <BigButton onClick={() => change(next[0])}>{JOB_STATUS[next[0]]}</BigButton>}
        <div className="grid grid-cols-2 gap-3">
          {next.length > 0 && <BigButton variant="outline" onClick={() => { setTo(null); setView('status') }}>स्थिति बदलें</BigButton>}
          {due > 0 && !['cancelled', 'refunded', 'refund_pending'].includes(j.status) && <BigButton variant="accent" onClick={() => setView('collect')}>{rupees(due)} लें</BigButton>}
          {feeLeft > 0 && synced && !JOB_CLOSED.includes(j.status) && <BigButton variant="outline" onClick={() => setView('fee')}>फीस पोर्टल पर भरी</BigButton>}
          {j.status === 'refund_pending' && synced && <BigButton variant="danger" onClick={() => setView('refund')}>पैसे लौटाएँ</BigButton>}
          {synced && <BigButton variant="outline" onClick={() => setView('edit')}>जानकारी बदलें</BigButton>}
          <BigButton variant="outline" onClick={() => openWhatsApp(msg, j.mobile, { customerUuid: customer?.uuid, template: 'job_status' })}>WhatsApp</BigButton>
          <BigButton variant="outline" onClick={() => { setView('print'); setTimeout(() => { printArea(shop?.settings.receipt_width || '58'); setView(null) }, 100) }}>पर्ची छापें</BigButton>
        </div>
        <Card title="दस्तावेज">
          {j.documents.map((d) => <div key={d.name} className="flex items-center gap-2"><span className="flex-1 text-lg">{d.received ? '✓' : '○'} {d.name}</span>{d.attachmentId && can('document.view') ? <a href={`/api/files/${d.attachmentId}`} target="_blank" rel="noreferrer" className="flex min-h-12 items-center rounded-xl border-2 px-4 font-semibold">देखें</a> : synced && !d.attachmentId && <PhotoButton kind="document" pdf job={j.uuid} name={d.name} label="जोड़ें" onDone={() => {}} />}</div>)}
          {!j.documents.length && <p className="text-muted-foreground">कोई दस्तावेज नहीं</p>}
          {synced && <PhotoButton kind="document" pdf job={j.uuid} name={`दस्तावेज ${j.documents.length + 1}`} label="नया दस्तावेज" onDone={() => {}} />}
          <p className="text-sm text-muted-foreground">दस्तावेज सुरक्षित जगह रखे जाते हैं और तय दिन बाद अपने-आप हट जाते हैं। पूरा आधार दिखे तो पहले 8 अंक ढक दें।</p>
        </Card>
        {synced && (history ? <Card title="क्या-क्या हुआ">{history.map((h, i) => <Row key={i} title={JOB_STATUS[h.status]} sub={[timeHi(+new Date(h.at)), h.who, h.note].filter(Boolean).join(' · ')} />)}</Card> : <BigButton variant="outline" onClick={() => void run(async () => setHistory(await getJson(`/api/query?kind=job&uuid=${j.uuid}`)))}>क्या-क्या हुआ देखें</BigButton>)}
      </Page>
      <Sheet open={view === 'status'} onClose={() => setView(null)} title={to ? JOB_STATUS[to] : 'स्थिति बदलें'}>
        {!to ? <div className="flex flex-col gap-2">{next.map((s) => <BigButton key={s} variant="outline" onClick={() => change(s)}>{JOB_STATUS[s]}</BigButton>)}</div> : (
          <div className="flex flex-col gap-4">
            {to === 'delivered' && due > 0 && <Note bad>{rupees(due)} बाकी हैं</Note>}
            {['submitted', 'in_progress', 'approved'].includes(to) && <Text lang="en" label="आवेदन / रसीद नंबर" value={appNo} onChange={setAppNo} />}
            <Text label="नोट (ज़रूरी नहीं)" value={note} onChange={setNote} mic />
            <BigButton disabled={busy} onClick={async () => { if (await run(() => setJobStatus(j, to, note, appNo), 'स्थिति बदल गई')) setView(null) }}>ठीक है</BigButton>
          </div>
        )}
      </Sheet>
      <Sheet open={view === 'collect'} onClose={() => setView(null)} title="पैसे लें">{view === 'collect' && <Take label="कितने मिले" max={due} yes="मिल गए" only={['cash', 'upi', 'bank']} onDone={() => setView(null)} run={(t) => collectJob(j, t)} />}</Sheet>
      <Sheet open={view === 'fee'} onClose={() => setView(null)} title="फीस किससे भरी">{view === 'fee' && <Take label="कितनी फीस भरी" max={feeLeft} yes="फीस भर दी" start="wallet" onDone={() => setView(null)} run={(t, ref) => post('job.pay_fee', { jobUuid: j.uuid, tender: t, referenceNo: ref || null })} askRef />}</Sheet>
      <Sheet open={view === 'refund'} onClose={() => setView(null)} title="पैसे लौटाएँ">{view === 'refund' && <Refund j={j} onDone={() => setView(null)} />}</Sheet>
      <Sheet open={view === 'edit'} onClose={() => setView(null)} title="जानकारी बदलें">{view === 'edit' && <Edit j={j} onDone={() => setView(null)} />}</Sheet>
    </div>
  )
}
export function Take({ label, max, yes, only, start = 'cash', run: act, onDone, askRef }: { label: string; max?: number; yes: string; only?: Method['method'][]; start?: Method['method']; run: (t: Tender, ref: string) => Promise<unknown>; onDone: () => void; askRef?: boolean }) {
  const shop = useShop()
  const w = shop?.wallets.find((x) => x.active)
  const [amount, setAmount] = useState(fromPaise(max))
  const [m, setM] = useState<Method>(start === 'wallet' && w ? { method: 'wallet', accountId: w.id } : { method: 'cash' })
  const [ref, setRef] = useState('')
  const [busy, run] = useRun()
  const p = toPaise(amount)
  return <div className="flex flex-col gap-4"><Rs label={label} value={amount} onChange={setAmount} /><MethodPicker value={m} onChange={setM} only={only} />{askRef && <Text lang="en" label="रसीद नंबर" value={ref} onChange={setRef} />}<BigButton disabled={busy || p <= 0 || (max !== undefined && p > max)} onClick={async () => { if (await run(() => act({ ...m, paise: p }, ref), 'सेव हो गया')) onDone() }}>{rupees(p)} {yes}</BigButton></div>
}
function Refund({ j, onDone }: { j: ServiceJob; onDone: () => void }) {
  const max = j.paidPaise + j.khataPaise - j.refundedPaise
  const [amount, setAmount] = useState(fromPaise(max))
  const [m, setM] = useState<Method | { method: 'khata' }>(j.khataPaise > 0 ? { method: 'khata' } : { method: 'cash' })
  const [reason, setReason] = useState('')
  const [busy, run] = useRun()
  return (
    <div className="flex flex-col gap-4">
      <p className="text-lg">ज़्यादा से ज़्यादा {rupees(max)} लौटा सकते हैं। जो नहीं लौटाया वह हमारे मेहनताने में रहेगा।</p>
      <Rs label="कितने लौटाएँ" value={amount} onChange={setAmount} />
      {j.customerUuid && <BigButton variant={m.method === 'khata' ? 'primary' : 'outline'} onClick={() => setM({ method: 'khata' })}>{METHOD.khata} घटाएँ</BigButton>}
      <MethodPicker value={m.method === 'khata' ? { method: 'bank', accountId: -1 } : m} onChange={setM} only={['cash', 'upi', 'bank']} />
      <Text label="कारण" value={reason} onChange={setReason} mic />
      <BigButton variant="danger" disabled={busy || toPaise(amount) > max || reason.trim().length < 3} onClick={async () => { if (await run(() => post('job.refund', { jobUuid: j.uuid, amountPaise: toPaise(amount), refund: m, reason }), 'पैसे लौटा दिए')) onDone() }}>लौटाएँ</BigButton>
    </div>
  )
}
function Edit({ j, onDone }: { j: ServiceJob; onDone: () => void }) {
  const shop = useShop()
  const [f, setF] = useState({ app: j.applicationNo ?? '', exp: j.expectedDate ?? '', follow: j.followupDate ?? '', note: j.note ?? '', who: String(j.assignedTo ?? ''), urgent: j.urgent })
  const [docs, setDocs] = useState(j.documents)
  const [busy, run] = useRun()
  return (
    <div className="flex flex-col gap-4">
      <Text lang="en" label="आवेदन नंबर" value={f.app} onChange={(app) => setF({ ...f, app })} />
      <Field label="कब तक होगा"><input type="date" value={f.exp} onChange={(e) => setF({ ...f, exp: e.target.value })} className={inputClass} /></Field>
      <Field label="कब फिर देखना है"><input type="date" value={f.follow} onChange={(e) => setF({ ...f, follow: e.target.value })} className={inputClass} /></Field>
      <Select label="कौन करेगा" value={f.who} onChange={(who) => setF({ ...f, who })}>{shop?.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
      <Check label="जल्दी का काम" checked={f.urgent} onChange={(urgent) => setF({ ...f, urgent })} />
      <Text label="नोट" value={f.note} onChange={(note) => setF({ ...f, note })} area />
      <Docs docs={docs} onChange={setDocs} />
      <BigButton disabled={busy} onClick={async () => { if (await run(() => post('job.update', { jobUuid: j.uuid, applicationNo: f.app || null, expectedDate: f.exp || null, followupDate: f.follow || null, note: f.note || null, assignedTo: Number(f.who) || null, urgent: f.urgent, documents: docs.map(({ name, received }) => ({ name, received })) }), 'सेव हो गया')) onDone() }}>सेव करें</BigButton>
    </div>
  )
}

function Catalogue({ onDone }: { onDone: () => void }) {
  const shop = useShop()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Service | 'new' | null>(null)
  return (
    <div>
      <ScreenHeader title="सेवाएँ और फीस" action={<BigButton variant="outline" onClick={onDone}>वापस</BigButton>} />
      <Page>
        <Note>सरकारी फीस बदलती रहती है। पोर्टल पर देखकर यहाँ ठीक रखें।</Note>
        <SearchBox value={q} onChange={setQ} placeholder="सेवा का नाम" />
        <BigButton variant="outline" onClick={() => setOpen('new')}>+ नई सेवा</BigButton>
        {search(shop?.services ?? [], q, (s) => [s.name, s.nameEn, s.category]).map((s) => <Row key={s.id} title={s.name} sub={`${s.category}${s.active ? '' : ' · बंद'}`} right={rupees(s.govtFeePaise + s.portalPaise + s.chargePaise)} onClick={() => setOpen(s)} />)}
      </Page>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open === 'new' ? 'नई सेवा' : open?.name ?? ''}>{open && <ServiceForm s={open === 'new' ? undefined : open} onDone={() => setOpen(null)} />}</Sheet>
    </div>
  )
}
function ServiceForm({ s, onDone }: { s?: Service; onDone: () => void }) {
  const shop = useShop()
  const [f, setF] = useState({ name: s?.name ?? '', cat: String(s?.categoryId ?? shop?.serviceCategories[0]?.id ?? ''), docs: s?.documents ?? '', days: s?.days ? String(s.days) : '', policy: s?.refundPolicy ?? '', govt: fromPaise(s?.govtFeePaise), portal: fromPaise(s?.portalPaise), charge: fromPaise(s?.chargePaise), com: fromPaise(s?.commissionPaise), active: s?.active ?? true })
  const [busy, run] = useRun()
  const set = (k: keyof typeof f) => (v: any) => setF({ ...f, [k]: v })
  return (
    <div className="flex flex-col gap-4">
      <Text label="सेवा का नाम" value={f.name} onChange={set('name')} mic />
      <Select label="किस तरह की" value={f.cat} onChange={set('cat')}>{shop?.serviceCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      <div className="grid grid-cols-2 gap-3"><Rs label="सरकारी फीस" value={f.govt} onChange={set('govt')} /><Rs label="पोर्टल चार्ज" value={f.portal} onChange={set('portal')} /><Rs label="मेहनताना" value={f.charge} onChange={set('charge')} /><Rs label="कमीशन (अंदाज़ा)" value={f.com} onChange={set('com')} /></div>
      <Text label="कौन से दस्तावेज (कॉमा लगाकर)" value={f.docs} onChange={set('docs')} area />
      <Text label="कितने दिन लगते हैं" inputMode="numeric" value={f.days} onChange={(v) => set('days')(v.replace(/\D/g, '').slice(0, 3))} />
      <Text label="रिफंड का नियम" value={f.policy} onChange={set('policy')} />
      <Check label="यह सेवा देते हैं" checked={f.active} onChange={set('active')} />
      <BigButton disabled={busy || !f.name.trim()} onClick={async () => { if (await run(() => post('service.save', { id: s?.id ?? null, nameHi: f.name, nameEn: s?.nameEn || null, categoryId: Number(f.cat), documents: f.docs || null, days: Number(f.days) || null, refundPolicy: f.policy || null, govtFeePaise: toPaise(f.govt), portalPaise: toPaise(f.portal), chargePaise: toPaise(f.charge), commissionPaise: toPaise(f.com), active: f.active }), 'सेव हो गया')) onDone() }}>सेव करें</BigButton>
      {s && <RemoveButton label="सेवा हटाएँ" title={`${s.name} हटाएँ?`} onYes={async () => { const r = await post('service.delete', { id: s.id }); if (r.kept) toast.info('इससे पुराने काम जुड़े हैं, इसलिए सेवा बंद कर दी गई।') }} onDone={onDone}><p className="text-lg">पुराने काम और रसीदें वैसे ही रहेंगी। काम जुड़े हों तो सेवा सिर्फ बंद होगी।</p></RemoveButton>}
    </div>
  )
}
