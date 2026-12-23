import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import mysql from 'mysql2/promise'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Me } from '@/lib/permissions'
import { setup, type T } from './helpers'

const jar = new Map<string, string>()
const head = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => jar.set(k, v), delete: (k: string) => jar.delete(k) }),
  headers: async () => ({ get: (k: string) => head.get(k.toLowerCase()) ?? null }),
}))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw Object.assign(new Error(to), { digest: `NEXT_REDIRECT;${to}` }) } }))
vi.mock('next/server', async (real) => ({ ...(await real<object>()), after: (f: () => unknown) => void f }))

let t: T
let dir: string
let salesman: Me
const HOST = 'https://shop.test'
const get = (url: string) => new Request(`${HOST}${url}`, { headers: { host: 'shop.test' } })
const send = (url: string, body: unknown, origin = HOST) => new Request(`${HOST}${url}`, { method: 'POST', body: JSON.stringify(body), headers: { host: 'shop.test', origin } })
const as = async (me: Me | null) => { jar.clear(); if (me) await (await import('@/lib/server/auth')).createSession(me.id) }

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'ad-'))
  Object.assign(process.env, { STORAGE_DIR: path.join(dir, 'files'), BACKUP_DIR: path.join(dir, 'backups'), BACKUP_KEY: 'only-for-this-test-0123', CRON_SECRET: 'only-for-this-test-4567' })
  t = await setup('access')
  salesman = await t.user('salesman')
})
beforeEach(() => as(null))
afterAll(async () => { await t.pool.end(); await rm(dir, { recursive: true, force: true }) })

test('16 a salesman cannot do or see what the role does not allow, whatever the phone sends', async () => {
  const p = await t.product('गुप्त दाल', 12000, 9000, 50000)
  await t.ok('sale.create', { lines: [t.line(p, 1000, 12000)], payments: [t.cash(12000)] })
  for (const [type, payload] of [
    ['product.save', { nameHi: 'x', mode: 'packed', pricePaise: 100 }], ['stock.adjust', { productUuid: p, change: -1, reason: 'damage' }], ['settings.save', { settings: { upi_id: 'a.b@upi' } }], ['role.save', { code: 'salesman', nameHi: 'x', permissions: ['report.profit'] }],
    ['money.owner', { direction: 'out', tender: t.cash(100) }], ['journal.adjust', { debit: '5160', credit: '3000', paise: 100, reason: 'कोशिश' }], ['cash.approve', { id: 1 }],
  ] as const) {
    const r = await t.run(type, payload, salesman)
    expect(r.ok, type).toBe(false)
    expect((r as { error: string }).error).toMatch(/अनुमति/)
  }
  expect(Number((await t.q(`SELECT COUNT(*) n FROM audit_logs WHERE action='permission_denied' AND user_id=?`, [salesman.id]))[0].n)).toBe(7)

  const { pull } = await import('@/lib/server/pull')
  const mine = await pull(salesman)
  if ('unchanged' in mine) throw new Error('first pull must bring data')
  expect(mine.products.find((x) => x.uuid === p)!.costPaise).toBe(0)
  expect(JSON.stringify(mine)).not.toMatch(/"(costPaise|lineCostPaise)":9000/)
  expect(mine.ref.profit).toBeNull()
  expect([mine.suppliers.length, mine.supplierLedger.length, mine.purchases.length, mine.bankTxns.length]).toEqual([0, 0, 0, 0])
  expect(mine.sales.length).toBe(0) // the bill is somebody else's
  const all = await pull(t.owner)
  if ('unchanged' in all) throw new Error('first pull must bring data')
  expect(all.products.find((x) => x.uuid === p)!.costPaise).toBe(9000)
  expect(all.sales[0].costPaise).toBe(9000)
  expect(await pull(t.owner, all.rev)).toEqual({ rev: all.rev, unchanged: true })
})

test('16 a salesman cannot lower the price or give a discount without the right', async () => {
  const p = await t.product('भाव वाली चीनी', 4500, 4000, 20000)
  const r = await t.run('sale.create', { lines: [t.line(p, 1000, 1000)], payments: [t.cash(1000)] }, salesman)
  const bill = r.ok ? (await t.q('SELECT total_paise FROM sales WHERE uuid=?', [r.id]))[0].total_paise : null
  expect(bill === null || bill === 4500).toBe(true)
})

test('16 API: login needed, other sites refused, reports and files follow the role', async () => {
  const report = (await import('@/app/api/report/route')).GET
  const command = (await import('@/app/api/command/route')).POST
  const query = (await import('@/app/api/query/route')).GET
  expect((await report(get('/api/report?key=pnl'))).status).toBe(401)
  await as(salesman)
  expect((await report(get('/api/report?key=pnl'))).status).toBe(403)
  expect((await report(get('/api/report?key=constructor'))).status).toBe(400)
  expect((await query(get('/api/query?kind=roles'))).status).toBe(403)
  expect((await query(get('/api/query?kind=backups'))).status).toBe(403)
  await as(t.owner)
  for (const kind of ['integrity', 'accounts', 'periods', 'roles', 'backups', 'devices']) expect((await query(get(`/api/query?kind=${kind}`))).status, kind).toBe(200)
  expect((await command(send('/api/command', { commands: [] }, 'https://evil.test'))).status).toBe(403)
  expect((await command(send('/api/command', { commands: 'x' }))).status).toBe(400)
  const made = await (await command(send('/api/command', { commands: [{ id: randomUUID(), type: 'customer.save', payload: { name: '=HYPERLINK("x")', type: 'udhar', openingPaise: 5000 }, at: Date.now() }] }))).json()
  expect(made.results[0].ok).toBe(true)
  const csv = await (await report(get('/api/report?key=dues&format=csv'))).text()
  expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
  const xlsx = await report(get('/api/report?key=dues&format=xlsx'))
  expect(Buffer.from(await xlsx.arrayBuffer()).subarray(0, 2).toString()).toBe('PK')
})

test('21 uploads: real type is checked and customer papers are for allowed people only', async () => {
  const { saveFile, openFile } = await import('@/lib/server/files')
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await expect(saveFile(t.owner, 'product', new File(['<script>'], 'a.png', { type: 'image/png' }))).rejects.toThrow()
  const pic = await saveFile(t.owner, 'product', new File([png], 'a.png', { type: 'image/png' }))
  expect((await openFile(salesman, pic.id)).data.length).toBeGreaterThan(20)
  const svc = (await t.q('SELECT id FROM service_catalog LIMIT 1'))[0].id
  const job = await t.ok('job.create', { serviceId: svc, applicant: 'गीता', govtFeePaise: 0, portalPaise: 0, chargePaise: 5000, otherPaise: 0 })
  const doc = await saveFile(t.owner, 'document', new File([png], 'aadhaar.png', { type: 'image/png' }), { uuid: job.id, name: 'आधार' })
  const operator = await t.user('csc_operator')
  const denied = async () => Number((await t.q(`SELECT COUNT(*) n FROM audit_logs WHERE action='permission_denied' AND entity_type='attachment' AND entity_id=?`, [doc.id]))[0].n)
  await expect(openFile(salesman, doc.id)).rejects.toThrow()
  await expect(openFile(operator, doc.id)).rejects.toThrow() // has the right to see papers, but this is not his work
  expect(await denied()).toBe(2)
  await t.ok('job.update', { jobUuid: job.id, assignedTo: operator.id })
  expect((await openFile(operator, doc.id)).type).toBe('image/png')
  expect((await openFile(t.owner, doc.id)).type).toBe('image/png')
  // Kept in the database, not in a folder that a new version of the app may wipe
  const { existsSync } = await import('node:fs')
  expect(existsSync(process.env.STORAGE_DIR!)).toBe(false)
  expect((await openFile(t.owner, doc.id)).data.equals(png)).toBe(true)
  const big = Buffer.concat([png, Buffer.alloc(1_500_000, 7)])
  const large = await saveFile(t.owner, 'person', new File([big], 'b.png', { type: 'image/png' }))
  expect((await openFile(salesman, large.id)).data.equals(big)).toBe(true)
  expect(Number((await t.q('SELECT COUNT(*) n FROM attachment_data WHERE attachment_id=?', [large.id]))[0].n)).toBeGreaterThan(1)
  // One from before the change is taken over from the folder; one whose file is gone says so
  await t.q('DELETE FROM attachment_data WHERE attachment_id=?', [pic.id])
  await expect(openFile(t.owner, pic.id)).rejects.toThrow('फिर से जोड़ें')
  const [row] = await t.q('SELECT * FROM attachments WHERE id=?', [pic.id])
  const old = path.join(process.env.STORAGE_DIR!, row.storage_key)
  await mkdir(path.dirname(old), { recursive: true })
  await writeFile(old, png)
  await openFile(t.owner, pic.id)
  await rm(old)
  expect((await openFile(t.owner, pic.id)).data.equals(png)).toBe(true)
})

test('login: wrong passwords lock the account, the right one opens it, logout ends it', async () => {
  const { login, logout } = await import('@/app/actions/auth')
  const { getMe } = await import('@/lib/server/auth')
  const { createStaff, resetStaffPassword, setStaffActive } = await import('@/app/actions/staff')
  const form = (o: Record<string, string>) => { const f = new FormData(); for (const k in o) f.set(k, o[k]); return f }
  expect(await createStaff({ name: 'क', email: 'u9812345678@test.in', password: 'lambaPass12', role: 'salesman' })).toMatchObject({ ok: false })
  await as(t.owner)
  expect(await createStaff({ name: 'मोहन', email: 'u9812345678@test.in', password: 'lambaPass12', role: 'salesman' })).toEqual({ ok: true })
  await as(null)
  await expect(login({}, form({ email: 'u9812345678@test.in', password: 'lambaPass12' }))).rejects.toThrow('/')
  const me = (await getMe())!
  expect(me).toMatchObject({ name: 'मोहन', email: 'u9812345678@test.in' })
  await expect(logout()).rejects.toThrow('/login')
  await expect(login({}, form({ email: '  U9812345678@Test.IN ', password: 'lambaPass12' }))).rejects.toThrow('/') // capitals and spaces do not matter
  await expect(logout()).rejects.toThrow('/login')
  for (let i = 0; i < 5; i++) expect((await login({}, form({ email: 'u9812345678@test.in', password: 'galat' }))).error).toMatch(/गलत/)
  expect((await login({}, form({ email: 'u9812345678@test.in', password: 'lambaPass12' }))).error).toMatch(/मिनट/)
  await as(t.owner)
  expect(await resetStaffPassword(me.id, 'nayaPass345')).toEqual({ ok: true })
  await as(me)
  expect((await getMe())!.id).toBe(me.id)
  const phone = jar.get('ad_session')!
  await as(t.owner)
  expect(await setStaffActive(me.id, false)).toEqual({ ok: true })
  jar.set('ad_session', phone)
  expect(await getMe()).toBeNull()
  expect(JSON.stringify(await t.q('SELECT * FROM users WHERE id=?', [me.id]))).not.toMatch(/Pass/)
})

test('old phone books come in once, as opening balances', async () => {
  const load = { products: [{ nameHi: 'पुराना आटा', category: 'अन्य सामान', mode: 'weight', pricePaise: 3500, costPaise: 3000, stock: 10000, minStock: 0 }], customers: [{ name: 'पुराने काका', type: 'monthly', balancePaise: 45000 }, { name: 'जमा वाले', type: 'udhar', balancePaise: -2000 }], suppliers: [{ name: 'पुराना थोक', balancePaise: 30000 }] }
  const sales = await t.gl('4000')
  await t.ok('legacy.import', load)
  expect((await t.run('legacy.import', load)).ok).toBe(false)
  expect((await t.q(`SELECT balance_paise b, monthly_balance_paise m FROM customers WHERE name='पुराने काका'`))[0]).toMatchObject({ b: 45000, m: 45000 })
  expect(await t.gl('4000')).toBe(sales)
  expect(await t.sound()).toEqual([])
})

test('daily work runs once a day and reminds; cron needs its secret', async () => {
  await t.ok('product.save', { nameHi: 'कम वाला', mode: 'packed', pricePaise: 1000, costPaise: 800, openingStock: 2, minStock: 5 })
  const { POST } = await import('@/app/api/cron/route')
  const call = (auth: string) => POST(new Request(`${HOST}/api/cron`, { method: 'POST', headers: { authorization: auth } }))
  expect((await call('Bearer nope')).status).toBe(401)
  const first = await (await call(`Bearer ${process.env.CRON_SECRET}`)).json()
  expect(first).toMatchObject({ ok: true, ran: true })
  expect(first.backup).toBeTruthy()
  expect(await (await call(`Bearer ${process.env.CRON_SECRET}`)).json()).toMatchObject({ ran: false })
  const notes = await t.q('SELECT kind FROM notifications')
  expect(notes.map((n) => n.kind)).toContain('low_stock')
  const { pull } = await import('@/lib/server/pull')
  const mine = await pull(salesman)
  expect('ref' in mine && !!mine.ref && mine.ref.notifications.some((n) => n.kind === 'low_stock')).toBe(salesman.permissions.includes('product.manage'))
})

test('24 a backup restores into an empty database with the same books, and refuses the wrong key or a damaged file', async () => {
  const { makeBackup } = await import('@/lib/server/daily')
  const { restore, verify } = await import('../scripts/backup-lib.mjs')
  const b = await makeBackup()
  const file = path.join(process.env.BACKUP_DIR!, b.name)
  expect(await verify(file, process.env.BACKUP_KEY!)).toBe(b.rows)
  await expect(verify(file, 'some-other-key-000000')).rejects.toThrow()
  expect((await readFile(file)).includes(Buffer.from('पुराने काका'))).toBe(false)
  const broken = `${file}.bad`
  const bytes = await readFile(file)
  bytes[bytes.length - 40] ^= 1
  await writeFile(broken, bytes)
  await expect(verify(broken, process.env.BACKUP_KEY!)).rejects.toThrow()

  const uri = t.uri.replace(/ad_test_access$/, 'ad_test_restored')
  const admin = await mysql.createConnection(process.env.TEST_DATABASE_URL!)
  await admin.query('DROP DATABASE IF EXISTS ad_test_restored')
  await admin.query('CREATE DATABASE ad_test_restored CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')
  await admin.end()
  await expect(restore({ uri: t.uri, secret: process.env.BACKUP_KEY!, file })).rejects.toThrow()
  await restore({ uri, secret: process.env.BACKUP_KEY!, file, storage: path.join(dir, 'files2') })
  const copy = mysql.createPool({ uri, timezone: 'Z', decimalNumbers: true, dateStrings: ['DATE'] })
  const { checkIntegrity } = await import('@/lib/server/integrity')
  expect((await checkIntegrity(copy, 1)).filter((c) => !c.ok)).toEqual([])
  const files = "SELECT COUNT(*) n, SUM(CRC32(data)) c FROM attachment_data"
  expect(((await copy.query(files)) as unknown as [unknown[]])[0][0]).toEqual((await t.q(files))[0])
  const sums = 'SELECT (SELECT SUM(total_paise) FROM sales) s, (SELECT SUM(balance_paise) FROM customers) c, (SELECT SUM(value_paise) FROM inventory_balances) i, (SELECT COUNT(*) FROM journal_lines) j, (SELECT COUNT(*) FROM audit_logs) a'
  const [old, now] = [(await t.q(sums))[0], ((await copy.query(sums)) as unknown as [Record<string, unknown>[]])[0][0]]
  expect({ ...now, a: 0 }).toEqual({ ...old, a: 0 })
  await copy.end()
})

test('taken off the selling screen: only there, for the owner to decide, and never in another shop', async () => {
  const { pull } = await import('@/lib/server/pull')
  const find = async (id: string) => { const p = await pull(t.owner); if ('unchanged' in p) throw new Error('x'); expect(p.ref.settings).not.toHaveProperty('pos_hidden'); return p.products.find((x) => x.uuid === id)! as Record<string, unknown> }
  const [a, b] = [await t.product('छुपा चावल', 6000, 5000, 9000), await t.product('दिखता चावल', 6000, 5000, 9000)]
  const before = await find(a)
  expect(before.offBill).toBeUndefined()
  expect(await t.run('product.offBill', { uuids: [a], off: true }, salesman)).toMatchObject({ ok: false })
  expect(await t.ok('product.offBill', { uuids: [a], off: true }, { ...t.owner, shopId: 999 }).catch(() => 'refused')).toBe('refused')
  await t.ok('product.offBill', { uuids: [a], off: true })
  expect(await find(a)).toEqual({ ...before, offBill: true }) // price, stock and everything else as before
  expect((await find(b)).offBill).toBeUndefined()
  await t.ok('sale.create', { lines: [t.line(a, 1000, 6000)], payments: [t.cash(6000)] }) // a bill already begun still goes through
  await t.ok('product.offBill', { uuids: [a, b], off: true })
  await t.ok('product.offBill', { uuids: [a, b], off: false })
  expect([(await find(a)).offBill, (await find(b)).offBill]).toEqual([undefined, undefined])
})

test('signed in until signing out: use moves the end forward, and an ended sign-in stays ended', async () => {
  const { GET } = await import('../app/api/pull/route')
  const { getMe, destroySession } = await import('@/lib/server/auth')
  await as(t.owner)
  const token = jar.get('ad_session')!
  const left = async () => Number((await t.q('SELECT TIMESTAMPDIFF(DAY, UTC_TIMESTAMP(), expires_at) d FROM user_sessions ORDER BY id DESC LIMIT 1'))[0].d)
  expect(await left()).toBeGreaterThan(395)
  // A sign-in from before this change, on its last day
  await t.q('UPDATE user_sessions SET expires_at=UTC_TIMESTAMP()+INTERVAL 1 DAY ORDER BY id DESC LIMIT 1')
  expect((await GET(get('/api/pull'))).status).toBe(200)
  expect(await left()).toBeGreaterThan(395)
  expect(jar.get('ad_session')).toBe(token)
  await destroySession()
  jar.set('ad_session', token)
  expect(await getMe()).toBeNull()
  expect((await GET(get('/api/pull'))).status).toBe(401)
  expect(Number((await t.q('SELECT revoked_at IS NOT NULL r FROM user_sessions ORDER BY id DESC LIMIT 1'))[0].r)).toBe(1)
})

test('23 books are sound after everything above', async () => expect(await t.sound()).toEqual([]))

test('an older account without an email opens with its mobile number until it adds one', async () => {
  const { login } = await import('@/app/actions/auth')
  const { addEmail } = await import('@/app/actions/account')
  const { createStaff } = await import('@/app/actions/staff')
  const { hashPassword } = await import('@/lib/server/password')
  const form = (email: string, password = 'lambaPass12') => { const f = new FormData(); f.set('email', email); f.set('password', password); return f }
  const old = await t.user('salesman')
  await t.q('UPDATE users SET mobile=?, password_hash=? WHERE id=?', ['9700000001', await hashPassword('lambaPass12'), old.id])
  await as(null)
  await expect(login({}, form('+91 97000 00001'))).rejects.toThrow('/')
  expect(await addEmail('galat', 'lambaPass12')).toMatchObject({ ok: false })
  expect(await addEmail('u9812345678@test.in', 'lambaPass12')).toMatchObject({ ok: false }) // someone else's
  expect(await addEmail('purana@test.in', 'galatPass')).toMatchObject({ ok: false })
  expect(await addEmail('purana@test.in', 'lambaPass12')).toEqual({ ok: true })
  expect(await addEmail('dusra@test.in', 'lambaPass12')).toMatchObject({ ok: false })
  await as(null)
  expect((await login({}, form('9700000001'))).error).toMatch(/गलत/)
  await expect(login({}, form('purana@test.in'))).rejects.toThrow('/')
  // The stand-in number of a new account opens nothing.
  await as(t.owner)
  expect(await createStaff({ name: 'नया', email: 'naya@test.in', password: 'lambaPass12', role: 'salesman' })).toEqual({ ok: true })
  const [n] = await t.q(`SELECT mobile FROM users WHERE email='naya@test.in'`)
  await as(null)
  expect((await login({}, form(n.mobile))).error).toMatch(/गलत/)
  for (const bad of ['', 'a@b', 'a b@c.in', 'é@test.in']) expect((await login({}, form(bad))).error, bad).toMatch(/गलत/)
})
