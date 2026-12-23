import { afterAll, beforeAll, expect, test } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { Me } from '@/lib/permissions'
import { setup, type T } from './helpers'

let t: T
let other: Me
const pull = async (me = t.owner) => (await import('@/lib/server/pull')).pull(me) as Promise<any>
const no = async (type: string, payload: unknown, why = '', me = t.owner) => expect(await t.run(type, payload, me)).toMatchObject({ ok: false, error: expect.stringContaining(why) })
const cash = async () => t.gl('1000')

beforeAll(async () => {
  t = await setup('remove')
  const { openShop } = await import('@/lib/server/new-shop')
  const conn = await t.pool.getConnection()
  const { shopId, userId } = await openShop(conn, { shopName: 'दूसरी', name: 'ख', email: 'kha3@test.in', hash: 'x' })
  conn.release()
  other = { ...t.owner, id: userId, shopId }
  await t.ok('cash.open', { openingPaise: 500000 })
}, 60000)
afterAll(() => t.pool.end())

test('an item with bills and stock leaves the shop; its bills, reports and accounts stay', async () => {
  const p = await t.product('हटने वाली चीनी', 5000, 4000, 10000)
  const bill = await t.ok('sale.create', { lines: [t.line(p, 2000, 5000)], payments: [t.cash(10000)] })
  const { runReport } = await import('@/lib/server/reports')
  const sold = async () => (await runReport(t.owner, 'product_profit', { from: '2026-01-01', to: '2030-01-01' })).rows as any[]
  const family = async () => (await runReport(t.owner, 'variant_report', { from: '2026-01-01', to: '2030-01-01' })).rows as any[]
  const before = await sold()
  await no('product.delete', { uuids: [p] }, 'माल बचा')
  await no('product.delete', { uuids: [p], writeOff: true }, '', other)
  await no('product.delete', { uuids: [p], writeOff: true }, '', await t.user('salesman'))
  await t.ok('product.delete', { uuids: [p], writeOff: true })
  const now = await pull()
  expect(now.products.some((x: any) => x.uuid === p)).toBe(false)
  expect(now.sales.find((s: any) => s.uuid === bill.id).items[0]).toMatchObject({ name: expect.any(String), qtyBase: 2000 })
  expect(await sold()).toEqual(before)
  expect((await family()).find((r) => r.name === 'हटने वाली चीनी')).toMatchObject({ total: 10000 })
  expect(await t.gl('1200')).toBe(0)
  expect(await t.sound()).toEqual([])
  await t.ok('product.delete', { uuids: [p] }) // asked twice: nothing more happens

  // A bill made without internet before the delete still gets in, and the item is not lost from sight.
  await t.ok('sale.create', { lines: [t.line(p, 1000, 5000)], payments: [t.cash(5000)] })
  expect((await pull()).products.find((x: any) => x.uuid === p)).toMatchObject({ active: false, stock: -1000 })
  await t.ok('product.delete', { uuids: [p], writeOff: true })
  expect(await t.sound()).toEqual([])

  await t.product('हटने वाली चीनी', 5000, 4000, 0)
  await no('item.restore', { kind: 'product', uuids: [p] }, 'पहले से है')
})

test('a customer who owes cannot be removed; with nothing due they go, and come back with their history', async () => {
  const c = await t.customer('हटने वाला ग्राहक')
  await t.ok('credit.add', { customerUuid: c, paise: 50000 })
  await no('customer.delete', { uuid: c }, 'उधार बाकी')
  await t.ok('credit.collect', { customerUuid: c, tender: t.cash(60000) })
  await no('customer.delete', { uuid: c }, 'जमा पैसा')
  await t.ok('credit.add', { customerUuid: c, paise: 10000 })
  await no('customer.delete', { uuid: c }, '', other)
  await t.ok('customer.delete', { uuid: c })
  let now = await pull()
  expect(now.customers.some((x: any) => x.uuid === c)).toBe(false)
  expect(now.ledger.some((x: any) => x.customerUuid === c)).toBe(false)
  await t.ok('item.restore', { kind: 'customer', uuids: [c] })
  now = await pull()
  expect(now.ledger.filter((x: any) => x.customerUuid === c).length).toBe(3)
  await t.ok('customer.delete', { uuid: c })
  // Credit written on a phone that was offline: the money must be seen, so the customer is back.
  await t.ok('credit.add', { customerUuid: c, paise: 7000 })
  expect((await pull()).customers.find((x: any) => x.uuid === c).balancePaise).toBe(7000)
  expect(await t.sound()).toEqual([])
})

test('a credit or a payment written by mistake is taken back once, with cash and books right', async () => {
  const c = await t.customer('गलत एंट्री')
  await t.ok('credit.add', { customerUuid: c, paise: 30000 })
  const wrong = await t.ok('credit.add', { customerUuid: c, paise: 90000 })
  const had = await cash()
  await t.ok('credit.collect', { customerUuid: c, tender: t.cash(20000) })
  const entry = async (type: string, paise: number) => (await pull()).ledger.find((x: any) => x.customerUuid === c && x.txnType === type && x.amountPaise === paise)
  const balance = async () => (await pull()).customers.find((x: any) => x.uuid === c).balancePaise
  await no('credit.reverse', { entryUuid: (await entry('quick_credit', 90000)).uuid, reason: 'गलती' }, '', await t.user('salesman'))
  await t.ok('credit.reverse', { entryUuid: (await entry('quick_credit', 90000)).uuid, reason: 'गलती से' })
  expect(await balance()).toBe(10000)
  expect((await entry('quick_credit', 90000)).undone).toBe(true)
  await no('credit.reverse', { entryUuid: (await entry('quick_credit', 90000)).uuid, reason: 'गलती से' }, 'पहले ही')
  await t.ok('credit.reverse', { entryUuid: (await entry('payment', 20000)).uuid, reason: 'गलती से' })
  expect([await balance(), await cash()]).toEqual([30000, had])
  await no('credit.reverse', { entryUuid: (await entry('payment', 20000)).uuid, reason: 'गलती से' }, 'पहले ही')
  expect(wrong.id).toBeTruthy()
  expect(await t.sound()).toEqual([])
})

test('the drawer: its sum can be set right by the owner, each time with the reason in the books', async () => {
  const set = async (d: number, why: string, reason: string | null = null) => { const b = await cash(); return { expectedPaise: b, actualPaise: b + d, why, reason } }
  await no('cash.correct', await set(100, 'owner'), '', await t.user('salesman'))
  await no('cash.correct', await set(100, 'owner'), 'पहले गल्ला खोलें', other)
  await no('cash.correct', await set(100, 'start'), 'पहले गल्ला खोलें', other)
  await no('cash.correct', { ...(await set(100, 'owner')), expectedPaise: 1 }, 'बदल गया')
  await no('cash.correct', await set(0, 'owner'), 'इतने ही')
  await no('cash.correct', await set(-500, 'difference'), 'ज़रूरी')
  const at = async () => Promise.all(['1000', '3900', '3000', '3010', '5300', '4900'].map((c) => t.gl(c)))
  const a = await at()
  await t.ok('cash.correct', await set(20000, 'start'))
  await t.ok('cash.correct', await set(3000, 'owner'))
  await t.ok('cash.correct', await set(-1000, 'owner'))
  await t.ok('cash.correct', await set(-500, 'difference', 'नोट फट गया'))
  await t.ok('cash.correct', await set(200, 'difference', 'छुट्टे मिले'))
  const b = await at()
  expect(b.map((x, n) => Math.abs(x - a[n]))).toEqual([21700, 20000, 3000, 1000, 500, 200])
  const [s] = await t.q('SELECT opening_paise FROM cash_sessions')
  expect(s.opening_paise).toBe(520000)
  expect(await t.sound()).toEqual([])
})

test('a sum typed by mistake is taken out on any day, open or closed, and is no gain, loss or withdrawal', async () => {
  const { openShop } = await import('@/lib/server/new-shop')
  const conn = await t.pool.getConnection()
  const { shopId, userId } = await openShop(conn, { shopName: 'तीसरी', name: 'ग', email: 'ga@test.in', hash: 'x' })
  conn.release()
  const me = { ...t.owner, id: userId, shopId }
  const gl = async (c: string) => Number((await t.q(`SELECT COALESCE(SUM(jl.debit_paise-jl.credit_paise),0) n FROM journal_lines jl JOIN financial_accounts f ON f.id=jl.account_id WHERE f.shop_id=? AND f.code=?`, [shopId, c]))[0].n)
  const all = () => Promise.all(['1000', '1190', '3900', '4900', '5300', '3010'].map(gl))
  const zero = async () => t.ok('cash.correct', { expectedPaise: await gl('1000'), actualPaise: 0, why: 'start', reason: null }, me)
  const session = async () => (await pull(me)).cashSessions[0]
  const none = [0, 0, 0, 0, 0, 0]
  const WRONG = 25000000
  // First day
  await t.ok('cash.open', { openingPaise: WRONG }, me)
  await zero()
  expect([await all(), (await session()).openingPaise]).toEqual([none, 0])
  // As "too much, nobody knows why"
  await t.ok('cash.correct', { expectedPaise: 0, actualPaise: WRONG, why: 'difference', reason: 'गलती' }, me)
  expect(await gl('4900')).toBe(-WRONG)
  await zero()
  expect(await all()).toEqual(none)
  // Counted wrong in the evening, not yet looked at; and after it was accepted
  for (const accept of [false, true]) {
    await t.ok('cash.close', { countedPaise: WRONG, reason: 'गलत गिना' }, me)
    if (accept) await t.ok('cash.approve', { id: (await pull(me)).ref.reviews[0].id }, me)
    await zero()
    expect(await all()).toEqual(none)
    expect(await session()).toMatchObject({ countedPaise: 0, expectedPaise: 0, differencePaise: 0 })
    expect((await pull(me)).ref.reviews).toEqual([])
    await t.ok('cash.reopen', { sessionUuid: (await session()).uuid, reason: 'फिर से' }, me)
    expect(await all()).toEqual(none)
  }
  // Typed on a later morning; a real sale since then
  await t.ok('cash.close', { countedPaise: 0 }, me)
  await t.q('UPDATE cash_sessions s JOIN cash_registers g ON g.id=s.cash_register_id SET s.business_date=DATE_SUB(s.business_date, INTERVAL 1 DAY) WHERE g.shop_id=?', [shopId])
  await t.ok('cash.open', { openingPaise: WRONG, reason: 'गलत लिखा' }, me)
  await t.ok('money.owner', { direction: 'in', tender: t.cash(5000) }, me)
  await t.ok('cash.correct', { expectedPaise: WRONG + 5000, actualPaise: 5000, why: 'start', reason: null }, me)
  expect(await all()).toEqual([5000, 0, 0, 0, 0, 0])
  expect((await pull(me)).ref.reviews).toEqual([])
  const { checkIntegrity } = await import('@/lib/server/integrity')
  expect((await checkIntegrity(t.pool as any, shopId) as any[]).filter((x) => x.ok === false)).toEqual([])
})

test('a supplier: a wrong payment is taken back, and only a clear account can be removed', async () => {
  const s = (await t.ok('supplier.save', { name: 'हटने वाला सप्लायर', openingPaise: 40000 })).id
  const had = await cash()
  await t.ok('supplier.pay', { supplierUuid: s, tender: t.cash(40000) })
  const pay = (await pull()).supplierLedger.find((x: any) => x.supplierUuid === s && x.kind === 'payment')
  await t.ok('supplier.reverse', { entryUuid: pay.uuid, reason: 'गलती से' })
  expect(await cash()).toBe(had)
  await no('supplier.reverse', { entryUuid: pay.uuid, reason: 'गलती से' }, 'पहले ही')
  await no('supplier.delete', { uuid: s }, 'देने बाकी')
  await t.ok('supplier.pay', { supplierUuid: s, tender: t.cash(40000) })
  await t.ok('supplier.delete', { uuid: s })
  expect((await pull()).suppliers.some((x: any) => x.uuid === s)).toBe(false)
  await t.ok('item.restore', { kind: 'supplier', uuids: [s] })
  expect((await pull()).suppliers.some((x: any) => x.uuid === s)).toBe(true)
  expect(await t.sound()).toEqual([])
})

test('own kinds go for good, shared ones do not; full ones are refused', async () => {
  const parent = (await t.ok('group.save', { level: 'parent', nameHi: 'अपना कुछ', category: 'अन्य सामान' })).id
  const type = (await t.ok('group.save', { level: 'type', parentUuid: parent, nameHi: 'अपना प्रकार' })).id
  const p = (await t.ok('product.save', { nameHi: 'अपना माल', mode: 'packed', pricePaise: 100, groupUuid: type })).id
  await no('group.delete', { uuid: parent }, 'सामान है')
  await no('group.delete', { uuid: parent }, '', other)
  await t.ok('product.delete', { uuids: [p] })
  await t.ok('group.delete', { uuid: parent })
  expect((await pull()).groups.some((g: any) => g.uuid === parent || g.uuid === type)).toBe(false)
  await t.ok('item.restore', { kind: 'product', uuids: [p] })
  const [{ uuid }] = await t.q(`SELECT uuid FROM catalog_groups WHERE shop_id IS NULL LIMIT 1`)
  await no('group.delete', { uuid }, 'अपना बनाया')
})

test('services, companies, accounts, rates and job titles: gone if unused, switched off if old work needs them', async () => {
  const ref = async () => (await pull()).ref
  const cat = (await ref()).serviceCategories[0].id
  const fee = { categoryId: cat, govtFeePaise: 0, chargePaise: 5000 }
  const [idle, used] = [(await t.ok('service.save', { nameHi: 'खाली सेवा', ...fee })).id, (await t.ok('service.save', { nameHi: 'चली हुई सेवा', ...fee })).id]
  const svc = async (n: string) => (await ref()).services.find((x: any) => x.name === n)
  expect(idle && used).toBeTruthy()
  await t.ok('job.create', { serviceId: (await svc('चली हुई सेवा')).id, applicant: 'क', govtFeePaise: 0, portalPaise: 0, chargePaise: 5000, otherPaise: 0, payments: [t.cash(5000)] })
  await no('service.delete', { id: (await svc('खाली सेवा')).id }, '', other)
  expect((await t.ok('service.delete', { id: (await svc('खाली सेवा')).id })).kept).toBe(false)
  expect((await t.ok('service.delete', { id: (await svc('चली हुई सेवा')).id })).kept).toBe(true)
  expect([await svc('खाली सेवा'), (await svc('चली हुई सेवा')).active]).toEqual([undefined, false])

  await t.ok('provider.save', { name: 'खाली कंपनी', type: 'aeps' })
  const prov = (await ref()).providers.find((x: any) => x.name === 'खाली कंपनी')
  await t.ok('rate.save', { providerId: prov.id, txnType: 'aeps_withdrawal', fixedPaise: 500, validFrom: '2026-01-01' })
  const rate = (await ref()).rates.find((x: any) => x.providerId === prov.id)
  await no('rate.delete', { id: rate.id }, '', other)
  await t.ok('rate.delete', { id: rate.id })
  expect((await t.ok('provider.delete', { id: prov.id })).kept).toBe(false)

  await t.ok('account.save', { kind: 'bank', name: 'भरा खाता', openingPaise: 10000 })
  await t.ok('account.save', { kind: 'bank', name: 'खाली खाता' })
  const bank = async (n: string) => (await ref()).banks.find((x: any) => x.name === n)
  await no('account.delete', { kind: 'bank', id: (await bank('भरा खाता')).id }, 'पैसे हैं')
  expect((await t.ok('account.delete', { kind: 'bank', id: (await bank('खाली खाता')).id })).kept).toBe(false)
  await t.ok('money.transfer', { from: { method: 'bank', accountId: (await bank('भरा खाता')).id }, to: { method: 'cash' }, paise: 10000 })
  expect((await t.ok('account.delete', { kind: 'bank', id: (await bank('भरा खाता')).id })).kept).toBe(true)

  await t.ok('role.save', { nameHi: 'रात का काम', permissions: ['sale.create'] })
  const [{ code }] = await t.q(`SELECT code FROM roles WHERE name_hi='रात का काम'`)
  await no('role.delete', { code: 'salesman' })
  await no('role.delete', { code }, '', other)
  await t.ok('role.delete', { code })
  expect(await t.sound()).toEqual([])
})

test('deleted things can be listed by the shop they belong to only', async () => {
  const p = await t.product('गायब माल', 100, 50, 0)
  await t.ok('product.delete', { uuids: [p] }, t.owner, randomUUID())
  const [mine] = await t.q('SELECT COUNT(*) n FROM products WHERE shop_id=1 AND deleted_at IS NOT NULL')
  expect(mine.n).toBeGreaterThan(0)
  await no('item.restore', { kind: 'product', uuids: [p] }, '', other)
  await no('item.restore', { kind: 'product', uuids: [p] }, '', await t.user('salesman'))
})
