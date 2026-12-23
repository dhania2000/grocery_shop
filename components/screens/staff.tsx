'use client'

import { useCallback, useEffect, useState } from 'react'
import { createStaff, deleteStaff, listStaff, resetStaffPassword, setStaffActive, type ActionResult, type StaffRow } from '@/app/actions/staff'
import { emailOf } from '@/lib/email'
import { timeHi } from '@/lib/money'
import { getJson, post } from '@/lib/sync'
import { Card, Check, Note, Page, Row, Select, Spin, Text, useRun } from '../kit'
import { RemoveButton } from '../remove'
import { BigButton, ScreenHeader, Sheet } from '../shared'

type Role = { code: string; name: string; fixed: number; permissions: string | null }
type Perm = { code: string; name: string; module: string; sensitive: number }
const must = async (p: Promise<ActionResult>) => { const r = await p; if (!r.ok) throw new Error(r.error) }
const OWNER_ONLY = ['user.manage', 'settings.manage', 'backup.manage']
export function StaffScreen() {
  const [staff, setStaff] = useState<StaffRow[] | null>(null)
  const [roles, setRoles] = useState<Role[]>([])
  const [perms, setPerms] = useState<Perm[]>([])
  const [error, setError] = useState('')
  const [open, setOpen] = useState<StaffRow | 'new' | null>(null)
  const [role, setRole] = useState<Role | 'new' | null>(null)
  const load = useCallback(() => { listStaff().then(setStaff, () => setError('इंटरनेट चालू करके फिर खोलें')); getJson('/api/query?kind=roles').then((r) => { setRoles(r.roles); setPerms(r.permissions) }, () => {}) }, [])
  useEffect(load, [load])
  return (
    <div>
      <ScreenHeader title="कर्मचारी" back={{ name: 'home' }} />
      <Page>
        {error && <Note bad>{error}</Note>}
        {!staff && !error && <Spin />}
        <BigButton onClick={() => setOpen('new')}>+ नया कर्मचारी</BigButton>
        {staff?.map((s) => <Row key={s.id} title={`${s.name}${s.isSelf ? ' (आप)' : ''}`} sub={`${s.roleHi} · ${s.login} · ${s.lastLoginAt ? timeHi(+new Date(s.lastLoginAt)) : 'अभी तक लॉगिन नहीं किया'}`} right={<span className="text-base">{s.status === 'active' ? 'चालू' : 'बंद'}</span>} tone={s.status === 'active' ? 'good' : 'bad'} onClick={s.isSelf || s.role === 'owner' ? undefined : () => setOpen(s)} />)}
        <Card title="किस काम वाले को क्या करने दें">
          {roles.filter((r) => r.code !== 'owner').map((r) => <Row key={r.code} title={r.name} sub={`${r.permissions?.split(',').length ?? 0} काम चालू`} onClick={() => setRole(r)} />)}
          <BigButton variant="outline" onClick={() => setRole('new')}>+ अपनी तरफ से नया</BigButton>
        </Card>
      </Page>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open === 'new' ? 'नया कर्मचारी' : open?.name ?? ''}>{open === 'new' ? <Add roles={roles} onDone={() => { setOpen(null); load() }} /> : open && <Change s={open} onDone={() => { setOpen(null); load() }} />}</Sheet>
      <Sheet open={!!role} onClose={() => setRole(null)} title={role === 'new' ? 'नया काम' : role?.name ?? ''}>{role && <RoleForm key={role === 'new' ? 'new' : role.code} r={role === 'new' ? undefined : role} perms={perms} onDone={() => { setRole(null); load() }} />}</Sheet>
    </div>
  )
}
function Add({ roles, onDone }: { roles: Role[]; onDone: () => void }) {
  const [f, setF] = useState({ name: '', email: '', password: '', role: '' })
  const [busy, run] = useRun()
  return <div className="flex flex-col gap-4"><Text label="नाम" value={f.name} onChange={(name) => setF({ ...f, name })} mic /><Text label="ईमेल" type="email" autoComplete="off" placeholder="naam@gmail.com" value={f.email} onChange={(email) => setF({ ...f, email })} /><Select label="काम" value={f.role} onChange={(role) => setF({ ...f, role })}><option value="">चुनें</option>{roles.filter((r) => r.code !== 'owner').map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</Select><Text label="पासवर्ड (कम से कम 8 अक्षर)" type="password" autoComplete="new-password" value={f.password} onChange={(password) => setF({ ...f, password })} /><BigButton disabled={busy || !f.name || !f.role || !emailOf(f.email) || f.password.length < 8} onClick={async () => { if (await run(() => must(createStaff(f)), 'कर्मचारी जुड़ गया')) onDone() }}>जोड़ें</BigButton></div>
}
function Change({ s, onDone }: { s: StaffRow; onDone: () => void }) {
  const [pw, setPw] = useState('')
  const [busy, run] = useRun()
  const on = s.status === 'active'
  return <div className="flex flex-col gap-4"><p className="text-lg">{s.roleHi} · {s.login}</p><Text label="नया पासवर्ड दें" type="password" autoComplete="new-password" value={pw} onChange={setPw} /><BigButton disabled={busy || pw.length < 8} onClick={async () => { if (await run(() => must(resetStaffPassword(s.id, pw)), 'पासवर्ड बदल गया')) onDone() }}>पासवर्ड बदलें</BigButton><BigButton variant={on ? 'danger' : 'primary'} disabled={busy} onClick={async () => { if (await run(() => must(setStaffActive(s.id, !on)), on ? 'खाता बंद कर दिया' : 'खाता चालू कर दिया')) onDone() }}>{on ? 'खाता बंद करें (हर फ़ोन से निकल जाएगा)' : 'खाता चालू करें'}</BigButton><RemoveButton label="कर्मचारी हटाएँ" title={`${s.name} को हटाएँ?`} onYes={() => must(deleteStaff(s.id))} onDone={onDone}><p className="text-lg">हर फ़ोन से निकल जाएगा और दोबारा लॉगिन नहीं कर पाएगा। इनके बनाए बिल वैसे ही रहेंगे।</p></RemoveButton></div>
}
const MODULE: Record<string, string> = { sales: 'बिक्री', credit: 'उधार', customers: 'ग्राहक', products: 'सामान', inventory: 'माल', purchase: 'खरीद', suppliers: 'सप्लायर', services: 'ऑनलाइन काम', banking: 'बैंक सेवा', cash: 'गल्ला', expenses: 'खर्च', reports: 'रिपोर्ट', settings: 'सेटिंग', users: 'कर्मचारी' }
function RoleForm({ r, perms, onDone }: { r?: Role; perms: Perm[]; onDone: () => void }) {
  const [name, setName] = useState(r?.name ?? '')
  const [on, setOn] = useState(new Set(r?.permissions?.split(',') ?? []))
  const [busy, run] = useRun()
  const list = perms.filter((p) => !OWNER_ONLY.includes(p.code))
  return (
    <div className="flex flex-col gap-4">
      <Text label="काम का नाम" value={name} onChange={setName} />
      {[...new Set(list.map((p) => p.module))].map((m) => <fieldset key={m} className="rounded-2xl border-2 p-3"><legend className="px-2 font-bold">{MODULE[m] ?? m}</legend>{list.filter((p) => p.module === m).map((p) => <Check key={p.code} label={`${p.name}${p.sensitive ? ' (सोचकर दें)' : ''}`} checked={on.has(p.code)} onChange={(v) => { const n = new Set(on); if (v) n.add(p.code); else n.delete(p.code); setOn(n) }} />)}</fieldset>)}
      <BigButton disabled={busy || !name.trim()} onClick={async () => { if (await run(() => post('role.save', { code: r?.code ?? null, nameHi: name, permissions: [...on] }), 'सेव हो गया')) onDone() }}>सेव करें</BigButton>
      {r && !r.fixed && <RemoveButton label="यह काम हटाएँ" title={`${r.name} हटाएँ?`} onYes={() => post('role.delete', { code: r.code })} onDone={onDone} />}
    </div>
  )
}
