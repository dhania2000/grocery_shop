import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { billTotals } from '@/lib/core'
import { qtyForAmount } from '@/lib/money'
import { setup, type T } from './helpers'

let t: T
let sugar: string
beforeAll(async () => {
  t = await setup('grocery')
  sugar = await t.product('टेस्ट चीनी', 4500, 4000, 100_000)
})
afterAll(async () => t.pool.end())
const stock = async (uuid: string) => (await t.q('SELECT b.* FROM inventory_balances b JOIN products p ON p.id=b.product_id WHERE p.uuid=?', [uuid]))[0]

test('1 grocery sale: 2 kg sugar at ₹45', async () => {
  const [cash, cogs, inv] = [await t.gl('1000'), await t.gl('5000'), await t.gl('1200')]
  const r = await t.ok('sale.create', { lines: [t.line(sugar, 2000, 4500)], payments: [t.cash(9000)] })
  expect(r.totalPaise).toBe(9000)
  expect((await stock(sugar)).qty_on_hand).toBe(98_000)
  expect((await t.gl('1000')) - cash).toBe(9000)
  expect((await t.gl('5000')) - cogs).toBe(8000)
  expect((await t.gl('1200')) - inv).toBe(-8000)
})

test('2 amount sale: ₹20 of sugar at ₹45/kg', async () => {
  const q = qtyForAmount(2000, 4500, 'weight', 5)
  expect(q).toBe(445)
  expect(billTotals([{ unitPricePaise: 4500, qtyBase: q, mode: 'weight' }]).total).toBe(2000)
  const before = (await stock(sugar)).qty_on_hand
  const r = await t.ok('sale.create', { lines: [t.line(sugar, q, 4500, { byAmount: true })], payments: [t.cash(2000)] })
  expect(r.totalPaise).toBe(2000)
  expect(before - (await stock(sugar)).qty_on_hand).toBe(445)
})

test('3 + 4 temporary credit, then repayment without new sales', async () => {
  const p = await t.product('टेस्ट साबुन', 2500, 2000, 10, 'packed')
  const c = await t.customer('रामलाल')
  const [cash, sales] = [await t.gl('1000'), await t.gl('4000')]
  await t.ok('sale.create', { lines: [t.line(p, 2, 2500)], customerUuid: c })
  expect((await t.q('SELECT * FROM customers WHERE uuid=?', [c]))[0]).toMatchObject({ balance_paise: 5000, temp_balance_paise: 5000, monthly_balance_paise: 0 })
  expect((await stock(p)).qty_on_hand).toBe(8)
  expect(sales - (await t.gl('4000'))).toBe(5000)
  expect(await t.gl('1000')).toBe(cash)
  await t.ok('credit.collect', { customerUuid: c, tender: t.cash(5000) })
  expect((await t.q('SELECT balance_paise b FROM customers WHERE uuid=?', [c]))[0].b).toBe(0)
  expect((await t.gl('1000')) - cash).toBe(5000)
  expect(sales - (await t.gl('4000'))).toBe(5000)
})

test('5 monthly account: 850 + 250 + 1500 − 1000 = 1600, oldest bill settled first', async () => {
  const p = await t.product('टेस्ट राशन', 100, 80, 100_000, 'packed')
  const c = await t.customer('सुरेश', 'monthly')
  for (const n of [850, 250, 1500]) await t.ok('sale.create', { lines: [t.line(p, n, 100)], customerUuid: c })
  await t.ok('credit.collect', { customerUuid: c, tender: t.upi(100_000) })
  expect((await t.q('SELECT balance_paise b, monthly_balance_paise m FROM customers WHERE uuid=?', [c]))[0]).toEqual({ b: 160_000, m: 160_000 })
  const open = await t.q(`SELECT amount_paise-settled_paise d FROM customer_credit_transactions x JOIN customers c ON c.id=x.customer_id WHERE c.uuid=? AND amount_paise>0 ORDER BY x.id`, [c])
  expect(open.map((o) => o.d)).toEqual([0, 10_000, 150_000])
})

test('6 mixed payment: 200 cash + 100 UPI + 200 credit', async () => {
  const p = await t.product('टेस्ट घी', 50_000, 45_000, 10, 'packed')
  const c = await t.customer('मोहन')
  const [cash, upi, recv] = [await t.gl('1000'), await t.gl('1020'), await t.gl('1100')]
  await t.ok('sale.create', { lines: [t.line(p, 1, 50_000)], payments: [t.cash(20_000), t.upi(10_000)], customerUuid: c })
  expect([(await t.gl('1000')) - cash, (await t.gl('1020')) - upi, (await t.gl('1100')) - recv]).toEqual([20_000, 10_000, 20_000])
})

test('7 + 8 bulk purchase cost, and old profit survives a new purchase price', async () => {
  const p = await t.product('थोक चीनी', 4500, 0, 0)
  const s = (await t.ok('supplier.save', { name: 'गुप्ता ट्रेडर्स' })).id
  await t.ok('purchase.create', { supplierUuid: s, lines: [{ productUuid: p, qtyBase: 50_000, linePaise: 200_000 }] })
  expect(await stock(p)).toMatchObject({ qty_on_hand: 50_000, avg_cost_paise_per_sale_unit: 4000, value_paise: 200_000 })
  expect((await t.q('SELECT balance_paise b FROM suppliers WHERE uuid=?', [s]))[0].b).toBe(200_000)
  const sale = await t.ok('sale.create', { lines: [t.line(p, 1000, 4500)], payments: [t.cash(4500)] })
  await t.ok('purchase.create', { lines: [{ productUuid: p, qtyBase: 10_000, linePaise: 42_000 }], payments: [t.cash(42_000)] })
  expect((await stock(p)).avg_cost_paise_per_sale_unit).toBeGreaterThan(4000)
  expect((await t.q('SELECT total_paise-cost_paise g FROM sales WHERE uuid=?', [sale.id]))[0].g).toBe(500)
  // Paying the supplier is not another purchase.
  const inv = await t.gl('1200')
  await t.ok('supplier.pay', { supplierUuid: s, tender: t.cash(50_000) })
  expect(await t.gl('1200')).toBe(inv)
})

test('freight and free goods change the landed cost', async () => {
  const p = await t.product('भाड़ा वाला माल', 1500, 0, 0, 'packed')
  await t.ok('purchase.create', { lines: [{ productUuid: p, qtyBase: 10, freeQtyBase: 2, linePaise: 10_000 }], freightPaise: 800, payments: [t.cash(10_800)] })
  expect(await stock(p)).toMatchObject({ qty_on_hand: 12, avg_cost_paise_per_sale_unit: 900 })
})

test('19 sales return: partial to khata, full to cash, never more than was sold', async () => {
  const p = await t.product('टेस्ट बिस्कुट', 1000, 850, 20, 'packed')
  const c = await t.customer('गीता')
  const s = await t.ok('sale.create', { lines: [t.line(p, 4, 1000)], customerUuid: c })
  const [sales, cogs] = [await t.gl('4000'), await t.gl('5000')]
  await t.ok('sale.return', { saleUuid: s.id, items: [{ index: 0, qtyBase: 1 }], refund: { method: 'khata' } })
  expect((await t.q('SELECT balance_paise b FROM customers WHERE uuid=?', [c]))[0].b).toBe(3000)
  expect((await t.gl('4000')) - sales).toBe(1000)
  expect(cogs - (await t.gl('5000'))).toBe(850)
  expect((await stock(p)).qty_on_hand).toBe(17)
  expect(await t.run('sale.return', { saleUuid: s.id, items: [{ index: 0, qtyBase: 4 }], refund: { method: 'khata' } })).toMatchObject({ ok: false })
  // Damaged goods come back as a loss, not as stock.
  await t.ok('sale.return', { saleUuid: s.id, items: [{ index: 0, qtyBase: 3, restock: false }], refund: { method: 'cash' } })
  expect((await stock(p)).qty_on_hand).toBe(17)
  expect((await t.q('SELECT status FROM sales WHERE uuid=?', [s.id]))[0].status).toBe('returned')
})

test('discount, rounding, off-list item and void keep the books balanced', async () => {
  const c = await t.customer('छूट वाला')
  const s = await t.ok('sale.create', {
    lines: [t.line(sugar, 333, 4500, { discountPaise: 98 }), { name: 'रस्सी', qtyBase: 1, qtyLabel: '1', unitPricePaise: 3000, costPaise: 2000 }, { name: 'अनजान', qtyBase: 1, qtyLabel: '1', unitPricePaise: 1000 }],
    billDiscountPaise: 200, payments: [t.cash(1000)], customerUuid: c,
  })
  const row = (await t.q('SELECT * FROM sales WHERE uuid=?', [s.id]))[0]
  expect(row.total_paise % 100).toBe(0)
  expect(row.has_unverified_cost).toBe(1)
  expect(await t.sound()).toEqual([])
  await t.ok('sale.void', { saleUuid: s.id, reason: 'गलत बिल' })
  expect((await t.q('SELECT balance_paise b FROM customers WHERE uuid=?', [c]))[0].b).toBe(0)
  expect(await t.run('sale.void', { saleUuid: s.id, reason: 'फिर से' })).toMatchObject({ ok: false })
})

test('GST inside the price is split out and owed, not earned', async () => {
  await t.ok('settings.save', { shop: { name: 'दुकान', gstin: '08ABCDE1234F1Z5' }, settings: { gst_enabled: '1' } })
  const id = (await t.ok('product.save', { nameHi: 'टैक्स वाला', mode: 'packed', pricePaise: 11_800, costPaise: 8000, openingStock: 5, taxConfigId: 4 })).id
  const tax = await t.gl('2030')
  await t.ok('sale.create', { lines: [t.line(id, 1, 11_800)], payments: [t.cash(11_800)] })
  expect(tax - (await t.gl('2030'))).toBe(1800)
  await t.ok('settings.save', { settings: { gst_enabled: '0' } })
})

test('stock count, damage and own use go to the right accounts', async () => {
  const p = await t.product('गिनती माल', 1000, 500, 20, 'packed')
  const [loss, own] = [await t.gl('5200'), await t.gl('3010')]
  await t.ok('stock.adjust', { productUuid: p, change: -2, reason: 'damage' })
  await t.ok('stock.adjust', { productUuid: p, change: -4, reason: 'own_use' })
  await t.ok('stock.count', { items: [{ productUuid: p, counted: 15 }] })
  expect((await t.gl('5200')) - loss).toBe(500)
  expect((await t.gl('3010')) - own).toBe(2000)
  expect((await stock(p)).qty_on_hand).toBe(15)
  expect(await t.run('stock.adjust', { productUuid: p, change: -99, reason: 'theft' })).toMatchObject({ ok: false })
})

test('expired batch is reported, nearest expiry leaves first', async () => {
  const p = await t.product('दही', 2000, 0, 0, 'packed')
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
  await t.ok('purchase.create', { payments: [t.cash(20_000)], lines: [{ productUuid: p, qtyBase: 5, linePaise: 5000, batchNo: 'old', expiryDate: day(-3) }, { productUuid: p, qtyBase: 5, linePaise: 7500, batchNo: 'late', expiryDate: day(30) }, { productUuid: p, qtyBase: 5, linePaise: 7500, batchNo: 'soon', expiryDate: day(5) }] })
  await t.ok('sale.create', { lines: [t.line(p, 6, 2000)], payments: [t.cash(12_000)] })
  const left = Object.fromEntries((await t.q('SELECT b.batch_no, b.qty_remaining q FROM product_batches b JOIN products p ON p.id=b.product_id WHERE p.uuid=?', [p])).map((b) => [b.batch_no, b.q]))
  expect(left).toEqual({ old: 5, soon: 0, late: 4 })
  const r = await t.ok('sale.create', { lines: [t.line(p, 5, 2000)], payments: [t.cash(10_000)] })
  expect(r.conflicts?.length).toBe(1)
})

test('purchase return, merge, move to monthly, write-off', async () => {
  const p = await t.product('वापसी माल', 2000, 0, 0, 'packed')
  const s = (await t.ok('supplier.save', { name: 'शर्मा जी', openingPaise: 5000 })).id
  const pu = await t.ok('purchase.create', { supplierUuid: s, lines: [{ productUuid: p, qtyBase: 10, linePaise: 10_000 }] })
  await t.ok('purchase.return', { purchaseUuid: pu.id, productUuid: p, qtyBase: 3, amountPaise: 3000, refund: { method: 'khata' } })
  expect((await t.q('SELECT balance_paise b FROM suppliers WHERE uuid=?', [s]))[0].b).toBe(12_000)
  const [a, b] = [await t.customer('कमला'), await t.customer('कमला देवी')]
  await t.ok('credit.add', { customerUuid: a, paise: 7000 })
  await t.ok('credit.add', { customerUuid: b, paise: 3000 })
  await t.ok('customer.merge', { fromUuid: a, intoUuid: b, reason: 'एक ही ग्राहक' })
  await t.ok('credit.to_monthly', { customerUuid: b })
  expect((await t.q('SELECT balance_paise b, temp_balance_paise t, monthly_balance_paise m FROM customers WHERE uuid=?', [b]))[0]).toEqual({ b: 10_000, t: 0, m: 10_000 })
  await t.ok('credit.collect', { customerUuid: b, tender: t.cash(12_000) })
  expect(await t.gl('2010')).toBe(-2000)
  expect(await t.run('credit.adjust', { customerUuid: b, kind: 'write_off', paise: 100, reason: 'जाँच' })).toMatchObject({ ok: false })
})

test('22 two devices sell the last packet at the same time', async () => {
  const p = await t.product('आखिरी पैकेट', 1000, 700, 1, 'packed')
  const r = await Promise.all([1, 2].map(() => t.run('sale.create', { lines: [t.line(p, 1, 1000)], payments: [t.cash(1000)] })))
  expect(r.every((x) => x.ok)).toBe(true)
  expect(r.filter((x) => x.ok && x.data.conflicts).length).toBe(1)
  expect((await stock(p)).qty_on_hand).toBe(-1)
  expect((await t.q(`SELECT COUNT(*) n FROM sales s JOIN sale_items i ON i.sale_id=s.id WHERE i.item_name='आखिरी पैकेट' AND s.stock_conflict=1`))[0].n).toBe(1)
  // Booking the missing goods later settles the guessed cost exactly.
  await t.ok('purchase.create', { lines: [{ productUuid: p, qtyBase: 10, linePaise: 9000 }], payments: [t.cash(9000)] })
  expect(await stock(p)).toMatchObject({ qty_on_hand: 9, value_paise: 8100 })
})

test('14 + 15 offline bill syncs once however often it is sent', async () => {
  const id = randomUUID()
  const payload = { lines: [t.line(sugar, 1000, 4500)], payments: [t.cash(4500)] }
  const at = Date.now() - 3 * 3600_000
  const before = (await stock(sugar)).qty_on_hand
  const all = await Promise.all(Array.from({ length: 6 }, () => t.run('sale.create', payload, t.owner, id, at)))
  expect(all.every((r) => r.ok)).toBe(true)
  expect(all.filter((r) => r.ok && !r.replayed).length).toBe(1)
  expect((await t.q('SELECT COUNT(*) n FROM sales WHERE uuid=?', [id]))[0].n).toBe(1)
  expect(before - (await stock(sugar)).qty_on_hand).toBe(1000)
  expect((await t.q(`SELECT COUNT(*) n FROM journal_entries je JOIN sales s ON s.id=je.source_id AND je.source_type='sale' WHERE s.uuid=?`, [id]))[0].n).toBe(1)
  expect(await t.run('sale.create', { ...payload, note: 'बदला हुआ' }, t.owner, id, at)).toMatchObject({ ok: false })
})

test('sold before it was written down: the bill and the credit stand, and the next goods make up for it', async () => {
  const p = await t.product('बिना चढ़ा सामान', 1500, 0, 0, 'packed')
  const c = await t.customer('पहले ले गया')
  await t.ok('sale.create', { lines: [t.line(p, 5, 1500)], customerUuid: c, payments: [] })
  expect(Number((await t.q('SELECT b.qty_on_hand q FROM inventory_balances b JOIN products p ON p.id=b.product_id WHERE p.uuid=?', [p]))[0].q)).toBe(-5)
  await t.ok('purchase.create', { payments: [t.cash(3000)], lines: [{ productUuid: p, qtyBase: 3, linePaise: 3000, batchNo: 'a', expiryDate: '2099-01-01' }] })
  await t.ok('purchase.create', { payments: [t.cash(20_000)], lines: [{ productUuid: p, qtyBase: 20, linePaise: 20_000, batchNo: 'b', expiryDate: '2099-01-01' }] })
  const [r] = await t.q('SELECT b.qty_on_hand q, b.value_paise v FROM inventory_balances b JOIN products p ON p.id=b.product_id WHERE p.uuid=?', [p])
  expect([Number(r.q), r.v]).toEqual([18, 18_000])
  const left = await t.q('SELECT x.batch_no n, x.qty_remaining q, x.status s FROM product_batches x JOIN products p ON p.id=x.product_id WHERE p.uuid=? ORDER BY x.id', [p])
  expect(left.map((x) => [x.n, Number(x.q), x.s])).toEqual([['a', 0, 'exhausted'], ['b', 18, 'active']])
})

test('a real phone names itself: more than the stock, and work from hours ago, are both kept', async () => {
  const { execute } = await import('@/lib/server/commands')
  const p = await t.product('फ़ोन से बिका', 1500, 0, 0, 'packed')
  for (const at of [Date.now(), Date.now() - 3 * 3600_000]) {
    const id = randomUUID()
    expect(await execute(t.owner, { id, type: 'sale.create', payload: { lines: [t.line(p, 2, 1500)], payments: [t.cash(3000)] }, at, device: '7d3f6e0a-1111-4222-8333-944445555666' })).toMatchObject({ ok: true })
    expect((await t.q('SELECT status FROM offline_sync_records WHERE entity_uuid=?', [id]))[0].status).toBe('conflict')
  }
})

test('23 books are sound after everything above', async () => {
  expect(await t.sound()).toEqual([])
})
