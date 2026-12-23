'use client'

import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { commissionFor, istDate } from '@/lib/core'
import { BANK_NEXT, BANK_STATUS, BANK_TYPES, db, type BankTxn, type BankTxnType } from '@/lib/db'
import { addBankTxn, type Method } from '@/lib/actions'
import { dateHi, fromPaise, rupees, timeHi, toPaise } from '@/lib/money'
import { search } from '@/lib/search'
import { post, useShop } from '@/lib/sync'
import { Card, Check, Chips, Confirm, Empty, MethodPicker, Mobile, More, Note, Page, Row, Rs, SearchBox, Select, Text, useRun } from '../kit'
import { useMe } from '../me'
import { toast } from 'sonner'
import { RemoveButton } from '../remove'
import { BigButton, Numpad, ScreenHeader, Sheet } from '../shared'

const waits = (t: BankTxn) => t.status === 'success' && ['aeps_withdrawal', 'micro_atm'].includes(t.type) && t.settledPaise < t.principalPaise
type Tab = 'today' | 'stuck' | 'wait' | 'all'

export function BankingScreen({ withdraw }: { withdraw?: number }) {
  const list = useLiveQuery(() => db.bankTxns.orderBy('createdAt').reverse().toArray(), [])
  const { can } = useMe()
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<Tab>('today')
  const [view, setView] = useState<'new' | 'settle' | 'rates' | null>(withdraw !== undefined && can('banking.manage') ? 'new' : null)
  const [open, setOpen] = useState<string | null>(null)
  const today = istDate(Date.now())
  const shown = useMemo(() => search((list ?? []).filter((t) => q || tab === 'all' || (tab === 'today' ? istDate(t.createdAt) === today : tab === 'stuck' ? ['pending', 'disputed', 'refund_pending'].includes(t.status) : waits(t))), q, (t) => [t.txnNo, t.rrn, t.customerName, t.mobile, t.refLast4]), [list, q, tab, today])
  const due = (list ?? []).filter(waits).reduce((s, t) => s + t.principalPaise - t.settledPaise, 0)
  const one = list?.find((t) => t.uuid === open)
  return (
    <div>
      <ScreenHeader title="पैसे निकालें / बैंक" back={{ name: 'home' }} />
      <Page>
        <Note>पैसे का असली लेन-देन कंपनी के पोर्टल पर करें। यहाँ सिर्फ उसका हिसाब लिखें।</Note>
        {can('banking.manage') && <BigButton onClick={() => setView('new')}>+ लेन-देन लिखें</BigButton>}
        {can('settlement.manage') && <section className="flex items-center justify-between gap-3 rounded-3xl bg-card p-4 shadow-sm"><div><p className="text-muted-foreground">कंपनी से आना बाकी</p><p className="font-heading text-3xl font-extrabold tabular">{rupees(due)}</p></div><BigButton variant="accent" disabled={!due} onClick={() => setView('settle')}>पैसा आ गया</BigButton></section>}
        <SearchBox value={q} onChange={setQ} placeholder="नाम, RRN या नंबर" />
        <Chips label="कौन से" options={[['today', 'आज'], ['stuck', 'रुके / शिकायत'], ['wait', 'पैसा आना बाकी'], ['all', 'सब']]} value={tab} onChange={setTab} />
        <More list={shown}>{(t) => <Row key={t.uuid} title={BANK_TYPES[t.type].label} sub={[t.txnNo ?? 'भेजना बाकी', t.customerName, t.refLast4 && `••${t.refLast4}`, timeHi(t.createdAt)].filter(Boolean).join(' · ')} right={rupees(t.principalPaise)} rightSub={`${BANK_STATUS[t.status]}${waits(t) ? ' · पैसा बाकी' : ''}`} tone={['failed', 'disputed', 'refund_pending'].includes(t.status) ? 'bad' : undefined} onClick={() => setOpen(t.uuid)} />}</More>
        {list && !shown.length && <Empty>यहाँ कोई लेन-देन नहीं</Empty>}
        {can('settlement.manage') && <BigButton variant="outline" onClick={() => setView('rates')}>कंपनियाँ और कमीशन</BigButton>}
      </Page>
      <Sheet open={view === 'new'} onClose={() => setView(null)} title="लेन-देन लिखें">{view === 'new' && <New paise={withdraw} onDone={() => setView(null)} />}</Sheet>
      <Sheet open={view === 'settle'} onClose={() => setView(null)} title="कंपनी से पैसा आया">{view === 'settle' && <Settle list={(list ?? []).filter((t) => waits(t) && t.txnNo)} onDone={() => setView(null)} />}</Sheet>
      <Sheet open={view === 'rates'} onClose={() => setView(null)} title="कंपनियाँ और कमीशन">{view === 'rates' && <Rates />}</Sheet>
      <Sheet open={!!one} onClose={() => setOpen(null)} title={one ? BANK_TYPES[one.type].label : ''}>{one && <Detail t={one} />}</Sheet>
    </div>
  )
}

function New({ onDone, paise }: { onDone: () => void; paise?: number }) {
  const shop = useShop()
  const [type, setType] = useState<BankTxnType>('aeps_withdrawal')
  const [amount, setAmount] = useState(fromPaise(paise))
  const [typed, setCharge] = useState<string | null>(null)
  const [com, setCom] = useState<string | null>(null)
  const [prov, setProv] = useState('')
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [last4, setLast4] = useState('')
  const [rrn, setRrn] = useState('')
  const [status, setStatus] = useState<'success' | 'pending' | 'failed'>('success')
  const [via, setVia] = useState<'cash' | 'upi'>('cash')
  const [busy, run] = useRun()
  const providers = (shop?.providers ?? []).filter((p) => p.active)
  const best = [...providers].sort((a, b) => { const o = (x: { type: string }) => { const i = BANK_TYPES[type].providers.indexOf(x.type); return i < 0 ? 99 : i }; return o(a) - o(b) })
  const provider = providers.find((p) => String(p.id) === prov) ?? best[0]
  const p = toPaise(amount)
  const auto = provider && shop ? commissionFor(shop.rates, provider.id, type, p, istDate(Date.now())) : null
  const commission = com !== null ? toPaise(com) : auto ?? 0
  const dir = BANK_TYPES[type].cash
  // 1% on a withdrawal unless the shopkeeper writes his own, 0 included; one that failed earns nothing.
  const onePercent = dir === 'out' && status !== 'failed' ? fromPaise(Math.round(p / 100)) : ''
  const charge = typed || onePercent
  if (shop && !provider) return <Empty>पहले "कंपनियाँ और कमीशन" में कंपनी जोड़ें</Empty>
  return (
    <div className="flex flex-col gap-4">
      <Chips label="क्या काम" options={(Object.keys(BANK_TYPES) as BankTxnType[]).map((t) => [t, BANK_TYPES[t].label] as const)} value={type} onChange={(t) => { setType(t); setProv('') }} />
      {type !== 'aeps_balance' && <Numpad label="रकम" value={amount} onChange={setAmount} />}
      <Chips label="हुआ या नहीं" options={[['success', 'हो गया'], ['pending', 'रुका हुआ'], ['failed', 'फेल']]} value={status} onChange={setStatus} />
      <Text lang="en" label="RRN / रसीद नंबर" value={rrn} onChange={(v) => setRrn(v.replace(/[^A-Za-z0-9-]/g, '').slice(0, 40))} />
      <Text label="आधार / खाते के आखिरी 4 अंक" inputMode="numeric" value={last4} onChange={(v) => setLast4(v.replace(/\D/g, '').slice(0, 4))} />
      <Rs label={`ग्राहक से फीस ली${!typed && charge ? ' (1%)' : ''}`} value={typed ?? onePercent} placeholder={onePercent || '0'} onChange={setCharge} />
      <details className="rounded-2xl border-2 p-3"><summary className="min-h-10 cursor-pointer text-lg font-semibold">और जानकारी</summary><div className="mt-3 flex flex-col gap-4">
        <Select label="कंपनी" value={String(provider?.id ?? '')} onChange={setProv}>{best.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <Rs label={`कमीशन (अंदाज़ा${auto !== null ? ', रेट से' : ''})`} value={com ?? fromPaise(auto)} onChange={setCom} />
        <Text label="ग्राहक का नाम" value={name} onChange={setName} mic /><Mobile value={mobile} onChange={setMobile} />
        {dir !== 'none' && <Chips label="ग्राहक ने पैसे" options={[['cash', 'नकद'], ['upi', 'UPI']]} value={via} onChange={setVia} />}
      </div></details>
      {status === 'success' && p > 0 && <p className="text-lg">{dir === 'out' ? `गल्ले से ${rupees(p)} जाएगा और कंपनी से वापस आएगा।${toPaise(charge) ? ` ग्राहक से फीस ${rupees(toPaise(charge))}।` : ''}` : dir === 'in' ? `ग्राहक से ${rupees(p + toPaise(charge))} मिलेगा, ${rupees(p)} वॉलेट से घटेगा।` : ''} कमाई सिर्फ फीस और कमीशन है।</p>}
      <p className="text-sm text-muted-foreground">OTP, PIN, अंगूठे का निशान या पूरा आधार नंबर कभी न लिखें।</p>
      <BigButton disabled={busy || (type !== 'aeps_balance' && p <= 0)} onClick={async () => { if (await run(() => addBankTxn({ type, providerId: provider!.id, provider: provider!.name, customerName: name, mobile, refLast4: last4, rrn, principalPaise: p, chargePaise: toPaise(charge), expectedCommissionPaise: commission, status, paidVia: via }), 'लिख लिया')) onDone() }}>सेव करें</BigButton>
    </div>
  )
}

const WORD = { success: 'हो गया', failed: 'फेल हुआ', reversed: 'पैसा वापस आ गया (रिवर्स)', disputed: 'शिकायत दर्ज की', refunded: 'ग्राहक को लौटा दिया' } as const
function Detail({ t }: { t: BankTxn }) {
  const [to, setTo] = useState<keyof typeof WORD | null>(null)
  const [note, setNote] = useState('')
  const next = BANK_NEXT[t.status] as (keyof typeof WORD)[]
  return (
    <div className="flex flex-col gap-3">
      <p className="font-heading text-4xl font-extrabold tabular">{rupees(t.principalPaise)}</p>
      <p className="text-lg">{BANK_STATUS[t.status]} · {t.provider} · {timeHi(t.createdAt)}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-lg"><dt>नंबर</dt><dd className="text-right">{t.txnNo ?? 'भेजना बाकी'}</dd>{t.rrn && <><dt>RRN</dt><dd className="break-all text-right">{t.rrn}</dd></>}<dt>ग्राहक फीस</dt><dd className="text-right">{rupees(t.chargePaise)}</dd><dt>कमीशन (अंदाज़ा)</dt><dd className="text-right">{rupees(t.expectedCommissionPaise)}</dd><dt>कमीशन मिला</dt><dd className="text-right">{t.actualCommissionPaise === null ? 'अभी नहीं' : rupees(t.actualCommissionPaise)}</dd>{waits(t) && <><dt>पैसा आना बाकी</dt><dd className="text-right font-bold">{rupees(t.principalPaise - t.settledPaise)}</dd></>}</dl>
      {t.note && <Note>{t.note}</Note>}
      <p className="text-sm text-muted-foreground">यह कर्मचारी का लिखा हुआ है, कंपनी से अपने-आप जाँचा हुआ नहीं।</p>
      {t.txnNo && next.map((s) => <BigButton key={s} variant={s === 'success' ? 'primary' : 'outline'} onClick={() => setTo(s)}>{WORD[s]}</BigButton>)}
      <Confirm open={!!to} onClose={() => setTo(null)} title={to ? WORD[to] : ''} yes="हाँ, पक्का" onYes={() => post('banking.status', { txnUuid: t.uuid, status: to!, note: note || null })}><Text label="नोट (शिकायत नंबर आदि)" value={note} onChange={setNote} /></Confirm>
    </div>
  )
}

function Settle({ list, onDone }: { list: BankTxn[]; onDone: () => void }) {
  const providers = [...new Map(list.map((t) => [t.providerId, t.provider]))]
  const [pick, setProv] = useState('')
  // The entry may reach the list only after this sheet is open, so the first company is worked out each time.
  const prov = pick || String(providers[0]?.[0] ?? '')
  const mine = list.filter((t) => String(t.providerId) === prov)
  const [off, setOff] = useState<Record<string, boolean>>({})
  const [paid, setPaid] = useState<Record<string, string>>({})
  const [m, setM] = useState<Method>({ method: 'upi' })
  const [com, setCom] = useState<string | null>(null)
  const [tds, setTds] = useState('')
  const [cut, setCut] = useState('')
  const [ref, setRef] = useState('')
  const [busy, run] = useRun()
  const chosen = mine.filter((t) => !off[t.uuid])
  const principal = (t: BankTxn) => (paid[t.uuid] === undefined ? t.principalPaise - t.settledPaise : Math.min(toPaise(paid[t.uuid]), t.principalPaise - t.settledPaise))
  const expected = chosen.reduce((s, t) => s + (t.actualCommissionPaise ? 0 : t.expectedCommissionPaise), 0)
  const commission = com === null ? expected : toPaise(com)
  const total = chosen.reduce((s, t) => s + principal(t), 0) + commission - toPaise(tds) - toPaise(cut)
  /** Commission arrives as one sum; share it by expected amounts so every record knows its own part. */
  const items = () => { let left = commission; return chosen.map((t, i) => { const c = i === chosen.length - 1 ? left : Math.min(left, Math.floor(expected ? (commission * (t.actualCommissionPaise ? 0 : t.expectedCommissionPaise)) / expected : commission / chosen.length)); left -= c; return { txnUuid: t.uuid, principalPaise: principal(t), commissionPaise: c } }) }
  return (
    <div className="flex flex-col gap-4">
      {providers.length > 1 && <Chips label="कंपनी" options={providers.map(([i, n]) => [String(i), n] as const)} value={prov} onChange={setProv} />}
      <p className="text-lg">जिनका पैसा आया, उन पर निशान रखें।</p>
      {mine.map((t) => <div key={t.uuid} className="rounded-2xl border-2 p-3"><Check label={`${t.txnNo} · ${dateHi(t.createdAt)} · ${rupees(t.principalPaise - t.settledPaise)}`} checked={!off[t.uuid]} onChange={(v) => setOff({ ...off, [t.uuid]: !v })} />{!off[t.uuid] && <Rs label="इसमें से आया" value={paid[t.uuid] ?? fromPaise(t.principalPaise - t.settledPaise)} onChange={(v) => setPaid({ ...paid, [t.uuid]: v })} />}</div>)}
      <div className="grid grid-cols-2 gap-3"><Rs label="कमीशन मिला" value={com ?? fromPaise(expected)} onChange={setCom} /><Rs label="TDS कटा" value={tds} onChange={setTds} /><Rs label="दूसरा कटा" value={cut} onChange={setCut} /></div>
      <MethodPicker label="कहाँ आया" value={m} onChange={setM} only={['upi', 'bank', 'wallet']} />
      <Text lang="en" label="UTR / रेफरेंस" value={ref} onChange={setRef} />
      <p className="flex justify-between font-heading text-2xl font-bold"><span>खाते में आया</span><span className="tabular">{rupees(total)}</span></p>
      <BigButton disabled={busy || !chosen.length || total < 0} onClick={async () => { if (await run(() => post('banking.settle', { items: items(), account: m as Method & { method: 'upi' | 'bank' | 'wallet' }, chargesPaise: toPaise(cut), tdsPaise: toPaise(tds), referenceNo: ref || null }), 'हिसाब हो गया')) onDone() }}>हाँ, इतना आ गया</BigButton>
    </div>
  )
}

type PType = 'aeps' | 'dmt' | 'micro_atm' | 'bill_pay' | 'recharge' | 'csc_wallet' | 'emitra_wallet' | 'other'
const PTYPE: Record<string, string> = { aeps: 'AEPS', dmt: 'पैसे भेजना', micro_atm: 'माइक्रो ATM', bill_pay: 'बिल', recharge: 'रिचार्ज', csc_wallet: 'CSC वॉलेट', emitra_wallet: 'ई-मित्र वॉलेट', other: 'दूसरा' }
function Rates() {
  const shop = useShop()
  const [name, setName] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [type, setType] = useState('aeps')
  const [r, setR] = useState({ prov: '', type: 'aeps_withdrawal', min: '', max: '', fixed: '', pct: '', cap: '' })
  const [busy, run] = useRun()
  const set = (k: keyof typeof r) => (v: string) => setR({ ...r, [k]: v })
  const names = new Map(shop?.providers.map((p) => [p.id, p.name]))
  const prov = shop?.providers.find((p) => p.id === open)
  const [rate, setRate] = useState<number | null>(null)
  const today = istDate(Date.now())
  return (
    <div className="flex flex-col gap-4">
      <Card title="कंपनियाँ">{shop?.providers.map((p) => <Row key={p.id} title={p.name} sub={PTYPE[p.type]} right={<span className="text-base">{p.active ? 'चालू' : 'बंद'}</span>} onClick={() => setOpen(p.id)} />)}
        <Text label="नई कंपनी" value={name} onChange={setName} /><Select label="किस काम की" value={type} onChange={setType}>{Object.entries(PTYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><BigButton variant="outline" disabled={busy || !name.trim()} onClick={async () => { if (await run(() => post('provider.save', { name, type: type as PType }), 'जुड़ गई')) setName('') }}>जोड़ें</BigButton></Card>
      <Sheet open={!!prov} onClose={() => setOpen(null)} title={prov?.name ?? ''}>{prov && <div className="flex flex-col gap-3"><BigButton variant="outline" disabled={busy} onClick={async () => { if (await run(() => post('provider.save', { id: prov.id, name: prov.name, type: prov.type as PType, active: !prov.active }), 'बदल गया')) setOpen(null) }}>{prov.active ? 'बंद करें' : 'चालू करें'}</BigButton><RemoveButton label="कंपनी हटाएँ" title={`${prov.name} हटाएँ?`} onYes={async () => { const r = await post('provider.delete', { id: prov.id }); if (r.kept) toast.info('इससे पुराना लेन-देन जुड़ा है, इसलिए कंपनी बंद कर दी गई।') }} onDone={() => setOpen(null)}><p className="text-lg">इसका वॉलेट और रेट भी हट जाएँगे। पुराना लेन-देन हो तो कंपनी सिर्फ बंद होगी।</p></RemoveButton></div>}</Sheet>
      <Confirm open={!!rate} onClose={() => setRate(null)} title="यह रेट हटाएँ?" danger yes="हाँ, हटाएँ" onYes={() => post('rate.delete', { id: rate! })}><p className="text-lg">पुराना कमीशन वैसे ही रहेगा। आगे से यह रेट नहीं लगेगा।</p></Confirm>
      <Card title="कमीशन के रेट">
        {shop?.rates.filter((x) => !x.validTo || x.validTo >= today).map((x) => <Row key={x.id} title={`${names.get(x.providerId)} · ${BANK_TYPES[x.txnType as BankTxnType]?.label ?? x.txnType}`} sub={`${rupees(x.minPaise)} से ${x.maxPaise ? rupees(x.maxPaise) : 'ऊपर'} · ${dateHi(x.validFrom)} से`} right={[x.fixedPaise ? rupees(x.fixedPaise) : '', x.rateBp ? `${x.rateBp / 100}%` : ''].filter(Boolean).join(' + ')} rightSub={x.capPaise ? `${rupees(x.capPaise)} तक` : undefined} onClick={() => setRate(x.id)} />)}
        <Select label="कंपनी" value={r.prov} onChange={set('prov')}><option value="">चुनें</option>{shop?.providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        <Select label="काम" value={r.type} onChange={set('type')}>{Object.entries(BANK_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
        <div className="grid grid-cols-2 gap-3"><Rs label="कम से कम रकम" value={r.min} onChange={set('min')} /><Rs label="ज़्यादा से ज़्यादा" value={r.max} onChange={set('max')} placeholder="कोई सीमा नहीं" /><Rs label="हर बार" value={r.fixed} onChange={set('fixed')} /><Text label="प्रतिशत %" inputMode="decimal" value={r.pct} onChange={(v) => set('pct')(v.replace(/[^\d.]/g, ''))} /><Rs label="अधिकतम कमीशन" value={r.cap} onChange={set('cap')} placeholder="कोई सीमा नहीं" /></div>
        <BigButton disabled={busy || !r.prov || (!toPaise(r.fixed) && !Number(r.pct))} onClick={async () => { if (await run(() => post('rate.save', { providerId: Number(r.prov), txnType: r.type, minPaise: toPaise(r.min), maxPaise: toPaise(r.max) || null, fixedPaise: toPaise(r.fixed), rateBp: Math.round(Number(r.pct || 0) * 100), capPaise: toPaise(r.cap) || null, validFrom: today }), 'रेट सेव हो गया')) setR({ ...r, min: '', max: '', fixed: '', pct: '', cap: '' }) }}>रेट जोड़ें</BigButton>
      </Card>
    </div>
  )
}
