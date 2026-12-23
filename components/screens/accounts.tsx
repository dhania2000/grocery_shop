'use client'

import { useRef, useState } from 'react'
import { fromPaise, rupees, toPaise } from '@/lib/money'
import { amount as num, readTable } from '@/lib/sheet'
import { post, useShop } from '@/lib/sync'
import type { Method } from '@/lib/actions'
import { Card, Check, Chips, Empty, MethodPicker, Note, Page, Row, Rs, Select, Text, useRun } from '../kit'
import { useMe } from '../me'
import { useNav } from '../nav'
import { toast } from 'sonner'
import { RemoveButton } from '../remove'
import { BigButton, ScreenHeader, Sheet } from '../shared'

type Acc = NonNullable<ReturnType<typeof useShop>>['banks'][number]
type View = { kind: 'bank' | 'wallet'; a?: Acc } | 'move' | 'owner' | null
export function AccountsScreen() {
  const shop = useShop()
  const { can } = useMe()
  const { go } = useNav()
  const [view, setView] = useState<View>(null)
  const [file, setFile] = useState<{ kind: 'bank' | 'wallet'; a: Acc } | null>(null)
  const done = () => setView(null)
  const list = (kind: 'bank' | 'wallet', l: Acc[] | undefined) => l?.map((a) => <Row key={a.id} title={a.name} sub={[a.bankName, a.last4 && `••${a.last4}`, !a.active && 'बंद'].filter(Boolean).join(' · ')} right={rupees(a.balancePaise ?? 0)} tone={kind === 'wallet' && (a.balancePaise ?? 0) < (a.lowPaise ?? 0) ? 'bad' : undefined} rightSub={kind === 'wallet' && (a.balancePaise ?? 0) < (a.lowPaise ?? 0) ? 'कम है' : undefined} onClick={() => setView({ kind, a })} />)
  return (
    <div>
      <ScreenHeader title="बैंक और वॉलेट" back={{ name: 'home' }} />
      <Page>
        <div className="grid grid-cols-2 gap-3"><BigButton onClick={() => setView('move')}>पैसे इधर-उधर</BigButton><BigButton variant="accent" onClick={() => setView('owner')}>घर से / घर को</BigButton></div>
        <Card title="बैंक खाते">{list('bank', shop?.banks)}{shop && !shop.banks.length && <Empty>कोई बैंक खाता नहीं</Empty>}<BigButton variant="outline" onClick={() => setView({ kind: 'bank' })}>+ बैंक खाता</BigButton></Card>
        <Card title="वॉलेट (CSC, ई-मित्र, AEPS)">{list('wallet', shop?.wallets)}{shop && !shop.wallets.length && <Empty>कोई वॉलेट नहीं</Empty>}<BigButton variant="outline" onClick={() => setView({ kind: 'wallet' })}>+ वॉलेट</BigButton></Card>
        {can('settlement.manage') && <BigButton variant="outline" onClick={() => go({ name: 'reports', key: 'unmatched' })}>बिना मिलान की एंट्री</BigButton>}
      </Page>
      <Sheet open={view === 'move'} onClose={done} title="पैसे इधर-उधर">{view === 'move' && <Move onDone={done} />}</Sheet>
      <Sheet open={view === 'owner'} onClose={done} title="घर से / घर को">{view === 'owner' && <Owner onDone={done} />}</Sheet>
      <Sheet open={!!view && typeof view === 'object'} onClose={done} title={typeof view === 'object' && view?.a ? view.a.name : 'नया खाता'}>{view && typeof view === 'object' && <Edit {...view} onDone={done} onFile={() => { setFile({ kind: view.kind, a: view.a! }); done() }} />}</Sheet>
      <Sheet open={!!file} onClose={() => setFile(null)} title="स्टेटमेंट से मिलाएँ">{file && <Statement {...file} onDone={() => setFile(null)} />}</Sheet>
    </div>
  )
}

function Move({ onDone }: { onDone: () => void }) {
  const [from, setFrom] = useState<Method>({ method: 'cash' })
  const [to, setTo] = useState<Method>({ method: 'upi' })
  const [amount, setAmount] = useState('')
  const [ref, setRef] = useState('')
  const [busy, run] = useRun()
  return <div className="flex flex-col gap-4"><p className="text-lg">जैसे गल्ले से बैंक में जमा, या बैंक से वॉलेट भरना। यह कमाई या खर्च नहीं है।</p><p className="font-semibold">कहाँ से</p><MethodPicker label="कहाँ से" value={from} onChange={setFrom} /><p className="font-semibold">कहाँ</p><MethodPicker label="कहाँ" value={to} onChange={setTo} /><Rs label="रकम" value={amount} onChange={setAmount} /><Text label="रेफरेंस / नोट" value={ref} onChange={setRef} /><BigButton disabled={busy || toPaise(amount) <= 0} onClick={async () => { if (await run(() => post('money.transfer', { from, to, paise: toPaise(amount), referenceNo: ref || null }), 'हो गया')) onDone() }}>{rupees(toPaise(amount))} भेजें</BigButton></div>
}
function Owner({ onDone }: { onDone: () => void }) {
  const [direction, setDirection] = useState<'in' | 'out'>('out')
  const [m, setM] = useState<Method>({ method: 'cash' })
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [busy, run] = useRun()
  return <div className="flex flex-col gap-4"><Chips label="क्या हुआ" options={[['out', 'दुकान से घर ले गए'], ['in', 'घर से दुकान में डाले']]} value={direction} onChange={setDirection} /><MethodPicker value={m} onChange={setM} /><Rs label="रकम" value={amount} onChange={setAmount} /><Text label="नोट" value={note} onChange={setNote} mic /><p className="text-muted-foreground">यह दुकान की कमाई या खर्च में नहीं जुड़ता।</p><BigButton disabled={busy || toPaise(amount) <= 0} onClick={async () => { if (await run(() => post('money.owner', { direction, tender: { ...m, paise: toPaise(amount) }, note: note || null }), 'सेव हो गया')) onDone() }}>सेव करें</BigButton></div>
}
function Edit({ kind, a, onDone, onFile }: { kind: 'bank' | 'wallet'; a?: Acc; onDone: () => void; onFile: () => void }) {
  const shop = useShop()
  const { go } = useNav()
  const [f, setF] = useState({ name: a?.name ?? '', bank: a?.bankName ?? '', last4: a?.last4 ?? '', prov: String(a?.providerId ?? ''), open: '', low: fromPaise(a?.lowPaise), active: a?.active ?? true })
  const [fix, setFix] = useState({ amount: '', kind: 'charge' as 'charge' | 'plus' | 'minus', reason: '' })
  const [busy, run] = useRun()
  const set = (k: keyof typeof f) => (v: any) => setF({ ...f, [k]: v })
  return (
    <div className="flex flex-col gap-4">
      {a && <p className="font-heading text-4xl font-extrabold tabular">{rupees(a.balancePaise ?? 0)}</p>}
      <Text label="नाम (जो ऐप में दिखे)" value={f.name} onChange={set('name')} />
      {kind === 'bank' ? <><Text label="बैंक" value={f.bank} onChange={set('bank')} /><Text label="खाते के आखिरी 4 अंक" inputMode="numeric" value={f.last4} onChange={(v) => set('last4')(v.replace(/\D/g, '').slice(0, 4))} /></> : <><Select label="कंपनी" value={f.prov} onChange={set('prov')}><option value="">चुनें</option>{shop?.providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select><Rs label="इतने से कम हो तो बताएँ" value={f.low} onChange={set('low')} /></>}
      {!a && <Rs label="अभी कितने पैसे हैं" value={f.open} onChange={set('open')} />}
      {a && <Check label="यह खाता चालू है" checked={f.active} onChange={set('active')} />}
      <BigButton disabled={busy || !f.name.trim() || (kind === 'wallet' && !f.prov)} onClick={async () => { if (await run(() => post('account.save', { kind, id: a?.id ?? null, name: f.name, bankName: f.bank || null, last4: f.last4 || null, providerId: Number(f.prov) || null, openingPaise: toPaise(f.open), lowAlertPaise: toPaise(f.low), active: f.active }), 'सेव हो गया')) onDone() }}>सेव करें</BigButton>
      {a && ((a.balancePaise ?? 0) ? <p className="text-muted-foreground">खाता हटाने के लिए पहले इसके पैसे दूसरी जगह भेजें।</p> : <RemoveButton label="खाता हटाएँ" title={`${a.name} हटाएँ?`} onYes={async () => { const r = await post('account.delete', { kind, id: a.id }); if (r.kept) toast.info('इसमें पुराना लेन-देन है, इसलिए खाता बंद कर दिया गया।') }} onDone={onDone}><p className="text-lg">पुराना लेन-देन वैसे ही रहेगा। लेन-देन हो तो खाता सिर्फ बंद होगा।</p></RemoveButton>)}
      {a && <>
        <BigButton variant="outline" onClick={() => go({ name: 'reports', key: `${kind}_book`, uuid: String(a.id) })}>सारा लेन-देन</BigButton>
        <BigButton variant="outline" onClick={onFile}>स्टेटमेंट फ़ाइल से मिलाएँ</BigButton>
        <details className="rounded-2xl border-2 p-3"><summary className="min-h-10 cursor-pointer text-lg font-semibold">चार्ज कटा या फर्क है</summary><div className="mt-3 flex flex-col gap-3"><Chips label="क्या" options={[['charge', 'चार्ज कटा'], ['plus', 'ज़्यादा है'], ['minus', 'कम है']]} value={fix.kind} onChange={(k) => setFix({ ...fix, kind: k })} /><Rs label="रकम" value={fix.amount} onChange={(amount) => setFix({ ...fix, amount })} /><Text label="कारण" value={fix.reason} onChange={(reason) => setFix({ ...fix, reason })} /><BigButton disabled={busy || toPaise(fix.amount) <= 0 || fix.reason.trim().length < 3} onClick={async () => { if (await run(() => post('money.adjust', { account: { method: kind, accountId: a.id }, change: toPaise(fix.amount) * (fix.kind === 'plus' ? 1 : -1), kind: fix.kind === 'charge' ? 'charge' : 'correction', reason: fix.reason }), 'सेव हो गया')) onDone() }}>सेव करें</BigButton></div></details>
      </>}
    </div>
  )
}

/** Accepts 2026-04-05, 05/04/2026, 05-Apr-26 and similar; day first, as Indian banks print it. */
export function dateOf(s: string): string | null {
  const t = s.trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = /^(\d{1,2})[/\-. ](\d{1,2}|[A-Za-z]{3,})[/\-. ,]+(\d{2,4})/.exec(t)
  if (!m) return null
  const mon = /^\d/.test(m[2]) ? Number(m[2]) : ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].slice(0, 3).toLowerCase()) + 1
  if (mon < 1 || mon > 12 || Number(m[1]) < 1 || Number(m[1]) > 31) return null
  return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${String(mon).padStart(2, '0')}-${m[1].padStart(2, '0')}`
}
function Statement({ kind, a, onDone }: { kind: 'bank' | 'wallet'; a: Acc; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [t, setT] = useState<string[][] | null>(null)
  const [c, setC] = useState({ date: -1, plus: -1, minus: -1, ref: -1, text: -1 })
  const [result, setResult] = useState<Record<string, number> | null>(null)
  const [busy, run] = useRun()
  const read = (f: File) => run(async () => {
    const rows = await readTable(f)
    const h = rows.findIndex((r) => r.some((x) => /date|तारीख/i.test(x)) && r.filter((x) => x.trim()).length > 2)
    if (h < 0) throw new Error('फ़ाइल में "Date" वाली लाइन नहीं मिली')
    const at = (re: RegExp) => rows[h].findIndex((x) => re.test(x))
    setC({ date: at(/date|तारीख/i), plus: at(/credit|deposit|जमा|amount/i), minus: at(/debit|withdraw|निकासी/i), ref: at(/ref|utr|rrn|txn ?id|cheque/i), text: at(/narration|description|particular|remark|विवरण/i) })
    setT(rows.slice(h))
  })
  const lines = t?.slice(1, 3001).flatMap((r) => { const date = dateOf(r[c.date] ?? ''); const paise = Math.round((Math.abs(num(r[c.plus] ?? '')) * (c.minus < 0 && num(r[c.plus] ?? '') < 0 ? -1 : 1) - (c.minus >= 0 ? Math.abs(num(r[c.minus] ?? '')) : 0)) * 100); return date && paise ? [{ date, paise, ref: (r[c.ref] ?? '').trim().slice(0, 100), description: (r[c.text] ?? '').trim().slice(0, 255) || null }] : [] }) ?? []
  if (result) return <div className="flex flex-col gap-3"><Row title="मिल गईं" right={result.matched} tone="good" /><Row title="हमारे हिसाब में नहीं मिलीं" right={result.unmatched} tone={result.unmatched ? 'bad' : undefined} /><Row title="पहले से चढ़ी हुई" right={result.duplicate} /><p className="text-lg">जो नहीं मिलीं, वे रिपोर्ट "बिना मिलान की एंट्री" में हैं। इससे कोई पैसा अपने-आप नहीं बदला।</p><BigButton onClick={onDone}>ठीक है</BigButton></div>
  return (
    <div className="flex flex-col gap-4">
      <input ref={ref} type="file" accept=".csv,.xlsx" className="hidden" aria-label="स्टेटमेंट फ़ाइल" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} />
      <p className="text-lg">{a.name} का स्टेटमेंट (Excel या CSV) बैंक/पोर्टल से डाउनलोड करके यहाँ चुनें।</p>
      <BigButton variant={t ? 'outline' : 'primary'} disabled={busy} onClick={() => ref.current?.click()}>{t ? 'दूसरी फ़ाइल' : 'फ़ाइल चुनें'}</BigButton>
      {t && <>
        {([['date', 'तारीख'], ['plus', 'जमा / रकम'], ['minus', 'निकासी'], ['ref', 'रेफरेंस'], ['text', 'विवरण']] as const).map(([k, l]) => <Select key={k} label={l} value={c[k]} onChange={(v) => setC({ ...c, [k]: Number(v) })}><option value={-1}>नहीं है</option>{t[0].map((x, i) => <option key={i} value={i}>{x || `कॉलम ${i + 1}`}</option>)}</Select>)}
        {lines.slice(0, 3).map((l, i) => <Row key={i} title={l.date} sub={l.description ?? l.ref} right={`${l.paise < 0 ? '−' : '+'}${rupees(Math.abs(l.paise))}`} />)}
        {!lines.length && <Note bad>कोई सही लाइन नहीं मिली, ऊपर कॉलम ठीक चुनें</Note>}
        <BigButton disabled={busy || !lines.length} onClick={() => void run(async () => setResult(await post('statement.import', { kind, accountId: a.id, lines }) as Record<string, number>))}>{lines.length} लाइन मिलाएँ</BigButton>
      </>}
    </div>
  )
}
