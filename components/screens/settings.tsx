'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLiveQuery } from 'dexie-react-hooks'
import { addEmail, changePassword, endSession, logoutOthers } from '@/app/actions/account'
import { emailOf } from '@/lib/email'
import { fromPaise, rupees, timeHi, toPaise } from '@/lib/money'
import { install, useInstall } from '@/lib/install'
import { readLegacy } from '@/lib/legacy'
import { clearPin, getPin, setPin } from '@/lib/pin'
import { setPrefs, usePrefs } from '@/lib/prefs'
import { forgetDevice, getJson, post, useShop } from '@/lib/sync'
import { Card, Check, Chips, Confirm, Empty, Mobile, Note, Page, PhotoButton, Pic, Row, Rs, Text, useRun } from '../kit'
import { useMe } from '../me'
import { BigButton, ScreenHeader } from '../shared'

type Tab = 'shop' | 'receipt' | 'rules' | 'look' | 'safety' | 'backup' | 'import' | 'install' | 'logout'
export function SettingsScreen() {
  const { me, can } = useMe()
  const shop = useShop()
  const [tab, setTab] = useState<Tab | null>(null)
  const own = can('settings.manage')
  const list: [Tab, string, string, boolean][] = [
    ['shop', 'दुकान की जानकारी', 'नाम, पता, मोबाइल, UPI', own], ['receipt', 'रसीद', 'कागज़ की चौड़ाई, लोगो, लिखावट', own], ['rules', 'हिसाब के नियम', 'उधार की सीमा, GST, गोल रकम', own],
    ['look', 'दिखावट', 'बड़े अक्षर, सारे काम होम पर', true], ['safety', 'PIN और पासवर्ड', 'फ़ोन पर ताला, दूसरे फ़ोन से निकलें', true], ['backup', 'बैकअप', 'हिसाब की सुरक्षित कॉपी', can('backup.manage')],
    ['import', 'पुराने फ़ोन का हिसाब चढ़ाएँ', 'पहले वाले ऐप का माल और बाकी', own], ['install', 'फ़ोन में ऐप लगाएँ', 'होम स्क्रीन पर आइकन', true], ['logout', 'बाहर निकलें', me?.name ?? '', true],
  ]
  const t = list.find((x) => x[0] === tab)
  if (!t) return <div><ScreenHeader title="सेटिंग" back={{ name: 'home' }} /><Page>{me && <MyPhoto name={me.name} role={me.roleHi} email={me.email} photo={me.photo} />}{list.filter((x) => x[3]).map(([k, l, h]) => <Row key={k} title={l} sub={h} onClick={() => setTab(k)} />)}</Page></div>
  const back = () => setTab(null)
  return (
    <div>
      <ScreenHeader title={t[1]} action={<BigButton variant="outline" onClick={back}>वापस</BigButton>} />
      <Page>
        {!shop && <Note>जानकारी आ रही है…</Note>}
        {shop && tab === 'shop' && <Shop onDone={back} />}
        {shop && tab === 'receipt' && <ReceiptSet onDone={back} />}
        {shop && tab === 'rules' && <Rules onDone={back} />}
        {tab === 'look' && <Look />}{tab === 'safety' && <Safety />}{tab === 'backup' && <Backup />}{tab === 'import' && <Import onDone={back} />}{tab === 'install' && <Install />}{tab === 'logout' && <Logout />}
      </Page>
    </div>
  )
}

function Shop({ onDone }: { onDone: () => void }) {
  const shop = useShop()!
  const s = shop.shop
  const [f, setF] = useState({ nameHi: s.nameHi ?? '', name: s.name ?? '', mobile: s.mobile ?? '', address: s.address ?? '', village: s.village ?? '', district: s.district ?? '', pincode: s.pincode ?? '', gstin: s.gstin ?? '', cscId: s.cscId ?? '', emitraCode: s.emitraCode ?? '', upi: shop.settings.upi_id ?? '' })
  const [busy, run] = useRun()
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v })
  const { upi, ...data } = f
  return (
    <>
      <Text label="दुकान का नाम" value={f.nameHi} onChange={set('nameHi')} mic /><Text label="अंग्रेज़ी में नाम" value={f.name} onChange={set('name')} />
      <Mobile value={f.mobile} onChange={set('mobile')} /><Text label="UPI ID (बाकी की याद में जाएगी)" value={f.upi} onChange={(v) => set('upi')(v.trim())} placeholder="dukaan@upi" />
      <Text label="पता" value={f.address} onChange={set('address')} mic />
      <div className="grid grid-cols-2 gap-3"><Text label="गाँव / शहर" value={f.village} onChange={set('village')} /><Text label="ज़िला" value={f.district} onChange={set('district')} /><Text label="पिनकोड" inputMode="numeric" value={f.pincode} onChange={(v) => set('pincode')(v.replace(/\D/g, '').slice(0, 6))} /><Text label="GSTIN" value={f.gstin} onChange={(v) => set('gstin')(v.toUpperCase().slice(0, 15))} /><Text label="CSC ID" value={f.cscId} onChange={set('cscId')} /><Text label="ई-मित्र कियोस्क कोड" value={f.emitraCode} onChange={set('emitraCode')} /></div>
      <BigButton disabled={busy || !(f.name || f.nameHi)} onClick={async () => { if (await run(() => post('settings.save', { shop: { ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v || null])), name: f.name || f.nameHi }, settings: { upi_id: upi, setup_done: '1' } }), 'सेव हो गया')) onDone() }}>सेव करें</BigButton>
    </>
  )
}
function useSettings(onDone: () => void) {
  const [busy, run] = useRun()
  return [busy, async (settings: Record<string, string>) => { if (await run(() => post('settings.save', { settings }), 'सेव हो गया')) onDone() }] as const
}
function ReceiptSet({ onDone }: { onDone: () => void }) {
  const s = useShop()!.settings
  const [f, setF] = useState({ receipt_width: s.receipt_width || '58', receipt_header: s.receipt_header ?? '', receipt_footer: s.receipt_footer ?? '', logo: s.logo ?? '' })
  const [busy, save] = useSettings(onDone)
  return <><Chips label="कागज़" options={[['58', '58 mm (छोटा)'], ['80', '80 mm (बड़ा)']]} value={f.receipt_width} onChange={(v) => setF({ ...f, receipt_width: v })} /><Text label="सबसे ऊपर लिखें" value={f.receipt_header} onChange={(v) => setF({ ...f, receipt_header: v })} /><Text label="सबसे नीचे लिखें" value={f.receipt_footer} onChange={(v) => setF({ ...f, receipt_footer: v })} placeholder="धन्यवाद, फिर आइए" /><div className="flex items-center gap-3">{f.logo && <Pic src={f.logo} alt="लोगो" className="size-20" />}<PhotoButton kind="logo" label="लोगो चुनें" onDone={(x) => setF({ ...f, logo: x.url })} />{f.logo && <BigButton variant="outline" onClick={() => setF({ ...f, logo: '' })}>हटाएँ</BigButton>}</div><BigButton disabled={busy} onClick={() => void save(f)}>सेव करें</BigButton></>
}
function Rules({ onDone }: { onDone: () => void }) {
  const s = useShop()!.settings
  const { can } = useMe()
  const [f, setF] = useState({ limit: fromPaise(Number(s.default_credit_limit_paise ?? 200000)), cash: fromPaise(Number(s.cash_approval_limit_paise ?? 0)), exp: s.expiry_warning_days ?? '30', doc: s.document_retention_days ?? '90', keep: s.backup_keep ?? '14', prec: s.weighing_precision_g || '5', round: s.round_bill_to_rupee !== '0', gst: s.gst_enabled === '1' })
  const [busy, save] = useSettings(onDone)
  const set = (k: keyof typeof f) => (v: any) => setF({ ...f, [k]: v })
  const n = (k: 'exp' | 'doc' | 'keep') => (v: string) => set(k)(v.replace(/\D/g, '').slice(0, 4))
  return (
    <>
      <Rs label="नए ग्राहक की उधार सीमा" value={f.limit} onChange={set('limit')} />
      <Rs label="गल्ले में इतने तक का फर्क अपने-आप मान लें" value={f.cash} onChange={set('cash')} />
      <Text label="तारीख निकलने से कितने दिन पहले बताएँ" inputMode="numeric" value={f.exp} onChange={n('exp')} />
      <Text label="ग्राहक के दस्तावेज कितने दिन रखें" inputMode="numeric" value={f.doc} onChange={n('doc')} />
      {can('backup.manage') && <Text label="कितने पुराने बैकअप रखें" inputMode="numeric" value={f.keep} onChange={n('keep')} />}
      <p className="-mb-2 font-semibold">तराज़ू कितने ग्राम तक</p><Chips label="तराज़ू" options={[['1', '1 ग्राम'], ['5', '5 ग्राम'], ['10', '10 ग्राम'], ['50', '50 ग्राम']]} value={f.prec} onChange={set('prec')} />
      <Check label="बिल पूरे रुपये में करें" checked={f.round} onChange={set('round')} />
      <Check label="GST वाला बिल बनाएँ" checked={f.gst} onChange={set('gst')} />
      {f.gst && <Note>GST तभी चालू करें जब आपका GST नंबर हो। अपने टैक्स सलाहकार से पक्का करें।</Note>}
      <BigButton disabled={busy || !f.exp || !f.doc || !f.keep} onClick={() => void save({ default_credit_limit_paise: String(toPaise(f.limit)), cash_approval_limit_paise: String(toPaise(f.cash)), expiry_warning_days: f.exp, document_retention_days: f.doc, backup_keep: f.keep, weighing_precision_g: f.prec, round_bill_to_rupee: f.round ? '1' : '0', gst_enabled: f.gst ? '1' : '0' })}>सेव करें</BigButton>
    </>
  )
}
function Look() {
  const p = usePrefs()
  return <><p className="text-lg">यह सिर्फ इसी फ़ोन पर बदलेगा।</p><Chips label="अक्षर" options={[['normal', 'सामान्य'], ['big', 'बड़े अक्षर'], ['huge', 'बहुत बड़े']]} value={p.size} onChange={(size) => setPrefs({ size })} /><Check label="होम पर सारे काम दिखाएँ" checked={p.advanced} onChange={(advanced) => setPrefs({ advanced })} /><Check label="गहरे रंग (धूप में साफ दिखे)" checked={p.contrast} onChange={(contrast) => setPrefs({ contrast })} /><Check label="हिलना-डुलना कम करें" checked={p.still} onChange={(still) => setPrefs({ still })} /></>
}
/** Shown only to accounts that still sign in with a mobile number. */
function AddEmail() {
  const [f, setF] = useState({ email: '', password: '' })
  const [busy, run] = useRun()
  const { refresh } = useRouter()
  return <Card title="लॉगिन के लिए ईमेल जोड़ें"><p>अभी आप मोबाइल नंबर से लॉगिन करते हैं। ईमेल जोड़ने के बाद ईमेल से लॉगिन होगा।</p><Text label="ईमेल" type="email" autoComplete="email" placeholder="naam@gmail.com" value={f.email} onChange={(email) => setF({ ...f, email })} /><Text label="आपका पासवर्ड" type="password" autoComplete="current-password" value={f.password} onChange={(password) => setF({ ...f, password })} /><BigButton disabled={busy || !emailOf(f.email) || !f.password} onClick={() => void run(async () => { const r = await addEmail(f.email, f.password); if (!r.ok) throw new Error(r.error); refresh() }, 'ईमेल जुड़ गया। अब ईमेल से लॉगिन करें।')}>ईमेल जोड़ें</BigButton></Card>
}
function Safety() {
  const { me } = useMe()
  const pin = useLiveQuery(async () => !!(await getPin()), [])
  const [a, setA] = useState('')
  const [pw, setPw] = useState({ now: '', next: '', again: '' })
  const [devices, setDevices] = useState<{ id: number; agent: string | null; ip: string | null; at: string }[] | null>(null)
  const [busy, run] = useRun()
  const load = useCallback(() => { getJson('/api/query?kind=devices').then(setDevices, () => {}) }, [])
  useEffect(load, [load])
  const name = (u: string | null) => `${/Android/.test(u ?? '') ? 'Android' : /iPhone|iPad/.test(u ?? '') ? 'iPhone' : /Windows/.test(u ?? '') ? 'Windows' : 'दूसरा'} · ${/Edg/.test(u ?? '') ? 'Edge' : /Chrome/.test(u ?? '') ? 'Chrome' : /Safari/.test(u ?? '') ? 'Safari' : 'ब्राउज़र'}`
  return (
    <>
      {me && !me.email && <AddEmail />}
      <Card title="इस फ़ोन का PIN"><p>PIN लगाने पर ऐप खोलते समय पूछेगा। 5 बार गलत होने पर पासवर्ड माँगेगा।</p>{pin ? <BigButton variant="danger" onClick={() => void run(clearPin, 'PIN हट गया')}>PIN हटाएँ</BigButton> : <><Text label="4 से 6 अंक" type="password" inputMode="numeric" autoComplete="off" value={a} onChange={(v) => setA(v.replace(/\D/g, '').slice(0, 6))} /><BigButton disabled={busy || a.length < 4} onClick={() => void run(async () => { await setPin(a); setA('') }, 'PIN लग गया')}>PIN लगाएँ</BigButton></>}</Card>
      <Card title="पासवर्ड बदलें"><Text label="अभी का पासवर्ड" type="password" autoComplete="current-password" value={pw.now} onChange={(now) => setPw({ ...pw, now })} /><Text label="नया पासवर्ड" type="password" autoComplete="new-password" value={pw.next} onChange={(next) => setPw({ ...pw, next })} /><Text label="नया फिर से" type="password" autoComplete="new-password" value={pw.again} onChange={(again) => setPw({ ...pw, again })} /><BigButton disabled={busy || pw.next.length < 8 || pw.next !== pw.again} onClick={() => void run(async () => { const r = await changePassword(pw.now, pw.next); if (!r.ok) throw new Error(r.error); setPw({ now: '', next: '', again: '' }); load() }, 'पासवर्ड बदल गया, बाकी फ़ोन से निकल गए')}>बदलें</BigButton></Card>
      <Card title="कहाँ-कहाँ लॉगिन है">{devices?.map((d) => <Row key={d.id} title={name(d.agent)} sub={timeHi(+new Date(d.at))} />)}<BigButton variant="outline" disabled={busy || (devices?.length ?? 0) < 2} onClick={() => void run(async () => { const r = await logoutOthers(); if (!r.ok) throw new Error(r.error); load() }, 'बाकी सब फ़ोन से निकल गए')}>बाकी सब से निकलें</BigButton></Card>
    </>
  )
}
function MyPhoto({ name, role, email, photo }: { name: string; role: string; email?: string; photo?: string }) {
  const [src, setSrc] = useState(photo)
  const { refresh } = useRouter()
  return <Card><div className="flex items-center gap-4"><Pic src={src} alt={name} className="size-20 rounded-full" /><p className="min-w-0 flex-1"><span className="block font-heading text-2xl font-bold">{name}</span><span className="text-lg">{role}</span>{email && <span className="block break-all text-muted-foreground">{email}</span>}</p><PhotoButton kind="person" label={src ? 'फोटो बदलें' : 'फोटो लगाएँ'} onDone={(f) => { setSrc(f.url); refresh() }} /></div></Card>
}
function Backup() {
  const [list, setList] = useState<{ id: number; type: string; size: number; encrypted: number; status: string; at: string }[] | null>(null)
  const [busy, run] = useRun()
  const load = useCallback(() => { getJson('/api/query?kind=backups').then(setList, () => setList([])) }, [])
  useEffect(load, [load])
  return (
    <>
      <p className="text-lg">रोज़ एक बैकअप सर्वर पर अपने-आप बनता है। हफ्ते में एक बार डाउनलोड करके दूसरी जगह भी रखें।</p>
      <BigButton disabled={busy} onClick={() => void run(async () => { const r = await fetch('/api/backup', { method: 'POST' }); if (!r.ok) throw new Error((await r.json()).error); load() }, 'बैकअप बन गया')}>अभी बैकअप लें</BigButton>
      {list?.map((b) => <Row key={b.id} title={timeHi(+new Date(b.at))} sub={`${Math.max(1, Math.round((b.size ?? 0) / 1024))} KB · ${b.encrypted ? 'ताला लगा' : 'बिना ताले'}`} right={b.status === 'completed' ? <a href={`/api/backup?id=${b.id}`} download className="text-base text-primary underline">डाउनलोड</a> : <span className="text-base text-destructive">नहीं बना</span>} />)}
      {list && !list.length && <Empty>अभी कोई बैकअप नहीं</Empty>}
      <Note>वापस लाने का काम सर्वर पर होता है। तरीका docs/DEPLOYMENT.md में है।</Note>
    </>
  )
}
function Import({ onDone }: { onDone: () => void }) {
  const [d, setD] = useState<Awaited<ReturnType<typeof readLegacy>> | undefined>(undefined)
  const [on, setOn] = useState({ products: true, customers: true, suppliers: true })
  const [sure, setSure] = useState(false)
  useEffect(() => { readLegacy().then(setD, () => setD(null)) }, [])
  if (d === undefined) return null
  if (!d) return <Empty>इस फ़ोन में पुराने ऐप का हिसाब नहीं है। जिस फ़ोन में था, उसमें यह पन्ना खोलें।</Empty>
  const sum = (l: { balancePaise: number }[]) => rupees(l.reduce((s, x) => s + x.balancePaise, 0))
  return (
    <>
      <p className="text-lg">पुराने ऐप का माल और बाकी नए हिसाब में शुरुआती रकम बनकर जाएगा। पुराने बिल नहीं जाएँगे। यह सिर्फ एक बार हो सकता है।</p>
      <Check label={`${d.products.length} सामान और उनका स्टॉक`} checked={on.products} onChange={(products) => setOn({ ...on, products })} />
      <Check label={`${d.customers.length} ग्राहक, कुल बाकी ${sum(d.customers)}`} checked={on.customers} onChange={(customers) => setOn({ ...on, customers })} />
      <Check label={`${d.suppliers.length} सप्लायर, कुल देना ${sum(d.suppliers)}`} checked={on.suppliers} onChange={(suppliers) => setOn({ ...on, suppliers })} />
      <Note>पुराने ऐप में कुछ नमूने का सामान और ग्राहक पहले से भरे थे। अगर वे असली नहीं हैं तो उनका निशान हटा दें।</Note>
      <BigButton disabled={!on.products && !on.customers && !on.suppliers} onClick={() => setSure(true)}>चढ़ाएँ</BigButton>
      <Confirm open={sure} onClose={() => setSure(false)} title="पक्का चढ़ाएँ?" yes="हाँ, चढ़ाएँ" onYes={async () => { await post('legacy.import', { products: on.products ? d.products : [], customers: on.customers ? d.customers : [], suppliers: on.suppliers ? d.suppliers : [] }); onDone() }}><p className="text-lg">दोबारा नहीं चढ़ा सकेंगे।</p></Confirm>
    </>
  )
}
function Install() {
  const can = useInstall()
  return <>{can && <BigButton onClick={() => void install()}>अभी लगाएँ</BigButton>}<Card title="Android (Chrome)"><p className="text-lg">ऊपर तीन बिंदु ⋮ दबाएँ, फिर "ऐप इंस्टॉल करें" या "होम स्क्रीन पर जोड़ें" चुनें।</p></Card><Card title="iPhone (Safari)"><p className="text-lg">नीचे शेयर बटन दबाएँ, फिर "Add to Home Screen" चुनें।</p></Card><Card title="कंप्यूटर (Chrome / Edge)"><p className="text-lg">पते की पट्टी में दाईं तरफ इंस्टॉल का निशान दबाएँ।</p></Card><Note>ऐप खोलकर एक बार इंटरनेट से चलाएँ, उसके बाद बिल बिना इंटरनेट भी बनेंगे।</Note></>
}
function Logout() {
  const [sure, setSure] = useState(false)
  return <><p className="text-lg">निकलने पर इस फ़ोन से दुकान का सारा हिसाब हट जाता है। सर्वर पर सब सुरक्षित रहता है।</p><BigButton variant="danger" onClick={() => setSure(true)}>बाहर निकलें</BigButton><Confirm open={sure} onClose={() => setSure(false)} title="बाहर निकलें?" danger yes="हाँ, निकलें" onYes={async () => { await forgetDevice(); const r = await endSession(); if (!r.ok) throw new Error(r.error); window.location.href = '/login' }} /></>
}
