import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import type { Me } from '@/lib/permissions'
import { setup, type T } from './helpers'

const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => jar.set(k, v), delete: (k: string) => jar.delete(k) }),
  headers: async () => ({ get: () => null }),
}))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw Object.assign(new Error(to), { digest: `NEXT_REDIRECT;${to}` }) } }))
vi.mock('next/server', async (real) => ({ ...(await real<object>()), after: () => {} }))

let t: T
let b: Me
let dir: string
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const form = (o: Record<string, string | File>) => { const f = new FormData(); for (const k in o) f.set(k, o[k]); return f }
const person = (shop: string, email: string, extra = {}) => form({ shop, name: `${shop} मालिक`, email, password: 'lambaPass12', confirm: 'lambaPass12', ...extra })
const signup = async (f: FormData) => (await import('@/app/actions/auth')).signup({}, f)
const now = async () => (await import('@/lib/server/auth')).getMe()
const as = async (me: Me) => { jar.clear(); await (await import('@/lib/server/auth')).createSession(me.id) }
const get = (url: string) => new Request(`https://shop.test${url}`, { headers: { host: 'shop.test' } })
const read = async (route: string, url: string) => { const r = await (await import(`../app/api/${route}/route.ts`)).GET(get(url)); return [r.status, await r.json()] as [number, any] }

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'ad-shops-'))
  Object.assign(process.env, { STORAGE_DIR: path.join(dir, 'files'), BACKUP_DIR: path.join(dir, 'backups'), BACKUP_KEY: 'only-for-this-test-0123' })
  t = await setup('shops')
}, 60000)
afterAll(async () => { await t.pool.end(); await rm(dir, { recursive: true, force: true }) })

test('sign-up makes a separate shop, keeps the photo, and one number is one account', async () => {
  await expect(signup(person('दूसरी दुकान', 'u9811111111@test.in', { photo: new File([PNG], 'me.png', { type: 'image/png' }) }))).rejects.toThrow('/')
  b = (await now())!
  expect(b).toMatchObject({ name: 'दूसरी दुकान मालिक', role: 'owner' })
  expect(b.shopId).not.toBe(1)
  expect(b.photo).toMatch(/^\/api\/files\/\d+$/)
  expect(b.permissions).toContain('user.manage')
  expect(b.permissions).not.toContain('backup.manage') // a backup holds every shop
  expect((await signup(person('नकल', 'u9811111111@test.in'))).error).toMatch(/पहले से/)
  // A photo that is not a photo never blocks the account.
  await expect(signup(person('तीसरी दुकान', 'u9822222222@test.in', { photo: new File(['<script>'], 'x.jpg', { type: 'image/jpeg' }) }))).rejects.toThrow('/')
  expect((await now())!.photo).toBeUndefined()
  // Two people at the same moment with one number: one shop.
  const twins = await Promise.allSettled([signup(person('क', 'u9833333333@test.in')), signup(person('ख', 'u9833333333@test.in'))])
  expect(twins.filter((x) => x.status === 'rejected').length).toBe(1)
  expect((await t.q(`SELECT COUNT(*) n FROM users WHERE email='u9833333333@test.in'`))[0].n).toBe(1)
})

test('a new shop starts with the same lists as the first one', async () => {
  const start = async (s: number) => Promise.all([
    'SELECT name, gst_rate_bp, is_active FROM tax_configurations WHERE shop_id=? ORDER BY id',
    'SELECT name_hi, name_en, sort_order FROM product_categories WHERE shop_id=? ORDER BY id',
    `SELECT p.name_hi, p.name_en, p.selling_price_paise, p.purchase_price_paise, p.sell_mode, p.base_unit_code, p.sale_unit_id, p.min_stock, p.is_favorite, c.name_hi cat, x.name tax, i.url, b.qty_on_hand q, b.value_paise v, GROUP_CONCAT(a.alias ORDER BY a.id) al FROM products p
      JOIN product_categories c ON c.id=p.category_id AND c.shop_id=p.shop_id JOIN tax_configurations x ON x.id=p.tax_config_id AND x.shop_id=p.shop_id JOIN product_images i ON i.product_id=p.id JOIN inventory_balances b ON b.product_id=p.id AND b.shop_id=p.shop_id JOIN product_aliases a ON a.product_id=p.id WHERE p.shop_id=? GROUP BY p.id, i.url ORDER BY p.id`,
    'SELECT name_hi, name_en, business_segment, is_personal, account_code FROM expense_categories WHERE shop_id=? ORDER BY id',
    'SELECT name, is_active FROM cash_registers WHERE shop_id=?',
    `SELECT s.name_hi, s.name_en, s.required_documents, s.typical_days, s.requires_followup, c.name_en cat, c.portal, p.govt_fee_paise, p.portal_charge_paise, p.service_charge_paise, p.valid_from FROM service_catalog s JOIN service_categories c ON c.id=s.category_id AND c.shop_id=s.shop_id JOIN service_pricing p ON p.service_id=s.id WHERE s.shop_id=? ORDER BY s.id`,
    'SELECT p.name, p.provider_type, w.name wallet FROM banking_providers p JOIN wallet_accounts w ON w.provider_id=p.id AND w.shop_id=p.shop_id WHERE p.shop_id=? ORDER BY p.id',
    'SELECT code, name_en, name_hi, account_type, is_system FROM financial_accounts WHERE shop_id=? ORDER BY code',
    'SELECT setting_key, setting_value FROM shop_settings WHERE shop_id=? ORDER BY setting_key',
  ].map((sql) => t.q(sql, [s])))
  const [first, second] = [await start(1), await start(b.shopId)]
  expect(second).toEqual(first)
  expect(first.map((l) => l.length)).toEqual([5, 21, 10, 14, 1, 22, 5, 42, 17])
})

const day = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)
/** Everything the second owner can read. */
async function everything(ids: Record<string, number>) {
  await as(b)
  const { pull } = await import('@/lib/server/pull')
  const { REPORTS, runReport } = await import('@/lib/server/reports')
  const p = (await pull(b)) as Record<string, unknown>
  delete p.now
  const out: Record<string, unknown> = { pull: p }
  for (const [k, r] of Object.entries(REPORTS)) if (b.permissions.includes(r.perm)) out[k] = await runReport(b, k, { from: '2026-01-01', to: '2030-01-01', id: ids[r.needs ?? ''] })
  for (const kind of ['integrity', 'accounts', 'periods', 'roles']) out[kind] = (await read('query', `/api/query?kind=${kind}`))[1]
  return JSON.stringify(out)
}

test('whatever the first shop does, the second shop sees nothing of it', async () => {
  const a = { ...t, id: async (sql: string) => Number((await t.q(sql))[0].id) }
  const cust = await t.customer('पड़ोसी ग्राहक')
  const ids = {
    customer: await a.id('SELECT MAX(id) id FROM customers'), supplier: 1, wallet: await a.id('SELECT MIN(id) id FROM wallet_accounts WHERE shop_id=1'),
    bank: Number((await t.ok('account.save', { kind: 'bank', name: 'पड़ोसी बैंक', openingPaise: 500000 })).data?.id ?? (await a.id('SELECT MAX(id) id FROM bank_accounts'))), account: await a.id(`SELECT id FROM financial_accounts WHERE shop_id=1 AND code='1000'`),
  }
  const before = await everything(ids)
  expect(before).not.toContain('पड़ोसी')

  const wallet = ids.wallet
  const provider = await a.id('SELECT MIN(id) id FROM banking_providers WHERE shop_id=1')
  await t.ok('cash.open', { openingPaise: 1000000 })
  const sup = (await t.ok('supplier.save', { name: 'पड़ोसी थोक', openingPaise: 5000 })).id
  expect(await a.id('SELECT MAX(id) id FROM suppliers')).toBe(ids.supplier)
  const p = await t.product('पड़ोसी दाल', 12000, 9000, 1000)
  await t.ok('product.save', { uuid: p, nameHi: 'पड़ोसी दाल', mode: 'weight', pricePaise: 13000, costPaise: 9000, minStock: 90000 })
  await t.ok('product.offer', { productUuid: p, pricePaise: 12500, until: '2029-12-31' })
  await t.ok('customer.price', { customerUuid: cust, productUuid: p, pricePaise: 11000 })
  const buy = await t.ok('purchase.create', { supplierUuid: sup, lines: [{ productUuid: p, qtyBase: 5000, linePaise: 45000, expiryDate: '2026-12-25', batchNo: 'P1' }], payments: [t.cash(5000)], dueDate: day })
  await t.ok('purchase.return', { purchaseUuid: buy.id, productUuid: p, qtyBase: 100, amountPaise: 900, refund: { method: 'khata' }, reason: 'पड़ोसी' })
  await t.ok('order.create', { supplierUuid: sup, items: [{ productUuid: p, qtyBase: 1000 }] })
  const sale = await t.ok('sale.create', { lines: [t.line(p, 1000, 11000)], customerUuid: cust, payments: [t.upi(1000)], dueDate: day })
  await t.ok('sale.return', { saleUuid: sale.id, items: [{ index: 0, qtyBase: 100 }], refund: { method: 'khata' }, reason: 'पड़ोसी' })
  await t.ok('credit.add', { customerUuid: cust, paise: 7000 })
  await t.ok('credit.collect', { customerUuid: cust, tender: t.cash(2000) })
  await t.ok('stock.adjust', { productUuid: p, change: -50, reason: 'damage', note: 'पड़ोसी' })
  await t.ok('expense.create', { category: 'इंटरनेट', tender: t.cash(3000), note: 'पड़ोसी' })
  const svc = await a.id('SELECT MIN(id) id FROM service_catalog WHERE shop_id=1')
  const job = await t.ok('job.create', { serviceId: svc, applicant: 'पड़ोसी आवेदक', govtFeePaise: 1000, chargePaise: 5000, payments: [t.cash(1000)], documents: [{ name: 'आधार', received: true }] })
  const txn = await t.ok('banking.create', { type: 'aeps_withdrawal', providerId: provider, amountPaise: 50000, chargePaise: 1000, commissionPaise: 300, status: 'success', customerName: 'पड़ोसी' })
  await t.ok('banking.create', { type: 'recharge', providerId: provider, walletId: wallet, amountPaise: 1000, status: 'pending', customerName: 'पड़ोसी' })
  await t.ok('statement.import', { kind: 'bank', accountId: ids.bank, lines: [{ date: day, paise: 777, ref: 'पड़ोसी' }] })
  await t.ok('rate.save', { providerId: provider, txnType: 'recharge', rateBp: 30, validFrom: '2026-01-01' })
  await t.ok('role.save', { nameHi: 'पड़ोसी काम', permissions: ['sale.create'] })
  await t.ok('cash.close', { countedPaise: 1, reason: 'पड़ोसी फर्क' })
  await t.user('salesman')
  await t.run('stock.adjust', { productUuid: p, change: -1, reason: 'damage' }, await t.user('salesman')) // a refused try is logged

  // Money rows, counts and names: not one letter of the second shop's books changed.
  expect(await everything(ids)).toBe(before)
  const mine = await t.q('SELECT x.id FROM cash_reconciliation x JOIN cash_sessions s ON s.id=x.cash_session_id')

  // And nothing of the first shop can be used or changed with its ids.
  await as(b)
  const session = (await t.q('SELECT uuid FROM cash_sessions'))[0].uuid
  const [own] = await t.q('SELECT MIN(id) id FROM banking_providers WHERE shop_id=?', [b.shopId])
  const [ownSvc] = await t.q('SELECT MIN(id) id, MIN(category_id) cat FROM service_catalog WHERE shop_id=?', [b.shopId])
  const taxA = await a.id('SELECT MAX(id) id FROM tax_configurations WHERE shop_id=1')
  const books = async () => JSON.stringify(await Promise.all(['products', 'customers', 'suppliers', 'sales', 'service_catalog', 'service_pricing', 'service_requests', 'banking_transactions', 'banking_providers', 'commission_rates', 'cash_sessions', 'cash_reconciliation', 'bank_accounts', 'wallet_accounts', 'statement_lines', 'roles', 'expenses', 'journal_lines'].map((x) => t.q(`SELECT * FROM ${x} ORDER BY 1`))))
  const was = await books()
  for (const [type, payload] of [
    ['product.save', { uuid: p, nameHi: 'x', mode: 'weight', pricePaise: 1 }], ['product.save', { nameHi: 'x', mode: 'weight', pricePaise: 1, taxConfigId: taxA }], ['sale.create', { lines: [t.line(p, 1000, 11000)], payments: [t.cash(11000)] }], ['sale.void', { saleUuid: sale.id, reason: 'कोशिश' }],
    ['credit.collect', { customerUuid: cust, tender: t.cash(100) }], ['customer.save', { uuid: cust, name: 'x' }], ['supplier.pay', { supplierUuid: sup, tender: t.cash(100) }], ['cash.approve', { id: mine[0].id }], ['cash.reopen', { sessionUuid: session, reason: 'कोशिश' }],
    ['money.transfer', { from: { method: 'bank', accountId: ids.bank }, to: { method: 'cash' }, paise: 100 }], ['money.owner', { direction: 'out', tender: { method: 'wallet', accountId: wallet, paise: 100 } }], ['account.save', { kind: 'bank', id: ids.bank, name: 'x' }],
    ['account.save', { kind: 'wallet', name: 'x', providerId: provider }], ['statement.import', { kind: 'bank', accountId: ids.bank, lines: [{ date: day, paise: 1 }] }], ['job.status', { jobUuid: job.id, status: 'prepared' }], ['job.create', { serviceId: svc, applicant: 'x', govtFeePaise: 0, chargePaise: 100 }],
    ['job.create', { serviceId: ownSvc.id, applicant: 'x', govtFeePaise: 0, chargePaise: 100, assignedTo: t.owner.id }], ['service.save', { id: svc, nameHi: 'x', categoryId: ownSvc.cat, govtFeePaise: 0, chargePaise: 0 }], ['service.save', { nameHi: 'x', categoryId: (await t.q('SELECT category_id c FROM service_catalog WHERE id=?', [svc]))[0].c, govtFeePaise: 0, chargePaise: 0 }],
    ['banking.create', { type: 'recharge', providerId: provider, amountPaise: 100, status: 'pending' }], ['banking.create', { type: 'recharge', providerId: own.id, walletId: wallet, amountPaise: 100, status: 'pending' }], ['banking.status', { txnUuid: txn.id, status: 'disputed' }],
    ['rate.save', { providerId: provider, txnType: 'recharge', validFrom: day }], ['commission.receive', { providerId: provider, tender: t.cash(100) }],
  ] as const) expect((await t.run(type, payload, b)).ok, `${type} ${JSON.stringify(payload).slice(0, 80)}`).toBe(false)
  await t.run('provider.save', { id: provider, name: 'हैक', type: 'aeps' }, b)
  expect(await books()).toBe(was)
  expect((await read('query', `/api/query?kind=job&uuid=${job.id}`))[0]).toBe(400)
  expect((await read('report', `/api/report?key=customer_statement&uuid=${cust}`))[1].rows.length).toBe(2) // only "before" and "now", both zero

  const { openFile, saveFile } = await import('@/lib/server/files')
  const pic = await saveFile(t.owner, 'product', new File([PNG], 'a.png'))
  await expect(openFile(b, pic.id)).rejects.toThrow('नहीं मिली')
  await expect(saveFile(b, 'document', new File([PNG], 'a.png'), { uuid: job.id, name: 'x' })).rejects.toThrow('नहीं मिला')
  expect((await read('query', '/api/query?kind=backups'))[0]).toBe(403)
})

test('the second shop runs its own books, bill numbers, roles and staff', async () => {
  const p = (await t.ok('product.save', { nameHi: 'पड़ोसी दाल', mode: 'weight', pricePaise: 10000, costPaise: 8000, openingStock: 5000 }, b)).id // the same name is fine in another shop
  await t.ok('cash.open', { openingPaise: 20000 }, b)
  const s = await t.ok('sale.create', { lines: [t.line(p, 1000, 10000)], payments: [t.cash(10000)] }, b)
  expect(s.invoiceNo).toMatch(/-00001$/)
  const [print] = await t.q(`SELECT s.id FROM service_catalog s WHERE s.shop_id=? AND s.name_en='Photocopy'`, [b.shopId])
  const j = await t.ok('job.create', { serviceId: print.id, applicant: 'गीता', govtFeePaise: 0, chargePaise: 200, payments: [t.cash(200)] }, b)
  expect((await t.q('SELECT income_account a FROM service_requests WHERE uuid=?', [j.id]))[0].a).toBe('4130')
  await t.ok('legacy.import', { products: [{ nameHi: 'पुराना', category: 'नई श्रेणी', mode: 'packed', pricePaise: 100, costPaise: 50, stock: 2, minStock: 0 }], customers: [], suppliers: [] }, b)
  const { checkIntegrity } = await import('@/lib/server/integrity')
  for (const shop of [1, b.shopId]) expect((await checkIntegrity(t.pool, shop)).filter((c) => !c.ok), `shop ${shop}`).toEqual([])

  // Changing a built-in role changes it here only.
  const { createStaff, listStaff, resetStaffPassword, setStaffActive } = await import('@/app/actions/staff')
  const perms = async (shop: number) => (await t.q(`SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=(SELECT id FROM roles WHERE code='salesman' AND (shop_id=? OR shop_id IS NULL) ORDER BY shop_id DESC LIMIT 1) ORDER BY 1`, [shop])).map((r) => r.code)
  const first = await perms(1)
  await as(b)
  expect(await createStaff({ name: 'सोहन', email: 'u9844444444@test.in', password: 'lambaPass12', role: 'salesman' })).toEqual({ ok: true })
  await t.ok('role.save', { code: 'salesman', nameHi: 'सेल्सवाला', permissions: ['sale.create', 'expense.create'] }, b)
  await t.ok('role.save', { code: 'salesman', nameHi: 'सेल्सवाला', permissions: ['sale.create'] }, b)
  expect([await perms(1), await perms(b.shopId)]).toEqual([first, ['sale.create']])
  const [, r] = await read('query', '/api/query?kind=roles')
  expect(r.roles.filter((x: { code: string }) => x.code === 'salesman')).toMatchObject([{ name: 'सेल्सवाला', permissions: 'sale.create' }])
  const staff = await listStaff()
  expect(staff.map((x) => x.name).sort()).toEqual(['दूसरी दुकान मालिक', 'सोहन'].sort())
  await as({ ...b, id: staff.find((x) => x.name === 'सोहन')!.id })
  expect(await now()).toMatchObject({ shopId: b.shopId, permissions: ['sale.create'], roleHi: 'सेल्सवाला' })

  await as(b)
  const [other] = await t.q(`SELECT u.id, u.status, u.password_hash h FROM users u JOIN role_assignments a ON a.user_id=u.id JOIN roles r ON r.id=a.role_id WHERE a.shop_id=1 AND r.code='salesman' LIMIT 1`)
  expect((await setStaffActive(other.id, false)).ok).toBe(false)
  expect((await resetStaffPassword(other.id, 'lambaPass99')).ok).toBe(false)
  expect(await t.q('SELECT id, status, password_hash h FROM users WHERE id=?', [other.id])).toEqual([other])
  expect(await createStaff({ name: 'x', email: 'u9822222222@test.in', password: 'lambaPass12', role: 'salesman' })).toMatchObject({ ok: false }) // owner of the third shop
})

test('daily reminders go to the shop they are about', async () => {
  const { runDaily } = await import('@/lib/server/daily')
  expect(await runDaily()).toMatchObject({ ran: true })
  expect(await runDaily()).toEqual({ ran: false })
  const notes = await t.q(`SELECT shop_id s, CONCAT(title_hi, ' ', COALESCE(body_hi,'')) x FROM notifications WHERE kind IN ('low_stock','expiry','credit_due','supplier_due')`)
  expect(notes.filter((n) => n.s === 1).length).toBeGreaterThanOrEqual(4)
  expect(notes.filter((n) => n.s !== 1 && n.x.includes('पड़ोसी'))).toEqual([])
})

test('every report is tied to a shop, and the number of sign-ups is limited', async () => {
  const { REPORTS } = await import('@/lib/server/reports')
  for (const [k, r] of Object.entries(REPORTS)) if (r.sql) expect(r.sql, k).toContain('{shop}')
  let last = ''
  for (let n = 0; n < 12 && !/घंटे/.test(last); n++) last = await signup(person('भीड़', 'u9811111111@test.in')).then((r) => r.error ?? '', () => '')
  expect(last).toMatch(/एक घंटे/)
})
