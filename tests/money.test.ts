import { afterAll, beforeAll, expect, test } from 'vitest'
import { setup, type T } from './helpers'

let t: T
let bank: number
let wallet: number
beforeAll(async () => {
  t = await setup('money')
  bank = (await t.ok('account.save', { kind: 'bank', name: 'SBI', openingPaise: 5_000_000 })).id as unknown as number
  bank = (await t.q('SELECT id FROM bank_accounts'))[0].id
  wallet = (await t.q(`SELECT w.id FROM wallet_accounts w JOIN banking_providers p ON p.id=w.provider_id WHERE p.provider_type='emitra_wallet'`))[0].id
})
afterAll(async () => t.pool.end())
const net = async () => { const { profit } = await import('@/lib/server/reports'); const d = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); return (await profit(1, d, d)).netProfit }

test('17 cash closing: 10000 + 8500 + 2000 + 1500 − 5000 − 3000 − 500 = 13500', async () => {
  await t.ok('cash.open', { openingPaise: 1_000_000 })
  const p = await t.product('गल्ला माल', 850_000, 700_000, 5, 'packed')
  const c = await t.customer('उधारी')
  const s = (await t.ok('supplier.save', { name: 'सप्लायर', openingPaise: 300_000 })).id
  await t.ok('credit.add', { customerUuid: c, paise: 150_000 })
  await t.ok('sale.create', { lines: [t.line(p, 1, 850_000)], payments: [t.cash(850_000)] })
  await t.ok('job.create', { serviceId: 1, applicant: 'अ', govtFeePaise: 0, chargePaise: 200_000, payments: [t.cash(200_000)] })
  await t.ok('credit.collect', { customerUuid: c, tender: t.cash(150_000) })
  await t.ok('banking.create', { type: 'aeps_withdrawal', providerId: 1, amountPaise: 500_000, commissionPaise: 1500, status: 'success', rrn: 'R1' })
  await t.ok('supplier.pay', { supplierUuid: s, tender: t.cash(300_000) })
  await t.ok('expense.create', { category: 'बिजली बिल', tender: t.cash(50_000) })
  expect(await t.gl('1000')).toBe(1_350_000)
  expect(await t.run('cash.close', { countedPaise: 1_340_000 })).toMatchObject({ ok: false })
  const r = await t.ok('cash.close', { countedPaise: 1_340_000, reason: 'सौ रुपये कम निकले' })
  expect(r).toMatchObject({ expectedPaise: 1_350_000, differencePaise: -10_000 })
  expect(await t.gl('1190')).toBe(10_000)
  expect(await t.gl('5300')).toBe(0)
  const id = (await t.q(`SELECT id FROM cash_reconciliation WHERE resolution='investigating'`))[0].id
  await t.ok('cash.approve', { id })
  expect([await t.gl('1190'), await t.gl('5300')]).toEqual([0, 10_000])
  // Reopening undoes the difference, closing with the right count leaves none.
  const u = (await t.q('SELECT uuid FROM cash_sessions'))[0].uuid
  await t.ok('cash.reopen', { sessionUuid: u, reason: 'नोट मिल गया' })
  expect([await t.gl('1000'), await t.gl('1190'), await t.gl('5300')]).toEqual([1_350_000, 0, 0])
  await t.ok('cash.close', { countedPaise: 1_350_000 })
})

test('9 + 10 AEPS withdrawal is not a sale; commission counts once, on settlement', async () => {
  const [cash, sales, due, com] = [await t.gl('1000'), await t.gl('4000'), await t.gl('1110'), await t.gl('4200')]
  const w = await t.ok('banking.create', { type: 'aeps_withdrawal', providerId: 1, amountPaise: 500_000, commissionPaise: 1500, last4: '1234', status: 'success', rrn: 'R2' })
  expect([(await t.gl('1000')) - cash, (await t.gl('4000')) - sales, (await t.gl('1110')) - due, (await t.gl('4200')) - com]).toEqual([-500_000, 0, 500_000, 0])
  const items = [{ txnUuid: w.id, principalPaise: 500_000, commissionPaise: 1500 }]
  await t.ok('banking.settle', { items, account: { method: 'bank', accountId: bank } })
  expect([(await t.gl('1110')) - due, com - (await t.gl('4200'))]).toEqual([0, 1500])
  expect((await t.q('SELECT balance_paise b FROM bank_accounts WHERE id=?', [bank]))[0].b).toBe(5_000_000 + 501_500)
  expect(await t.run('banking.settle', { items, account: { method: 'bank', accountId: bank } })).toMatchObject({ ok: false })
  expect(await t.run('banking.create', { type: 'aeps_withdrawal', providerId: 1, amountPaise: 700, status: 'success', rrn: 'R2' })).toMatchObject({ ok: false })
})

test('11 bank → wallet is neither expense nor income', async () => {
  const before = await net()
  await t.ok('money.transfer', { from: { method: 'bank', accountId: bank }, to: { method: 'wallet', accountId: wallet }, paise: 1_000_000 })
  expect(await net()).toBe(before)
  expect((await t.q('SELECT balance_paise b FROM wallet_accounts WHERE id=?', [wallet]))[0].b).toBe(1_000_000)
})

test('12 online service: ₹50 passes through, ₹100 is income', async () => {
  const [cash, fee, inc] = [await t.gl('1000'), await t.gl('2020'), await t.gl('4120')]
  const j = await t.ok('job.create', { serviceId: 1, applicant: 'सीता', govtFeePaise: 5000, chargePaise: 10_000, payments: [t.cash(15_000)] })
  expect([(await t.gl('1000')) - cash, fee - (await t.gl('2020')), inc - (await t.gl('4120'))]).toEqual([15_000, 5000, 10_000])
  await t.ok('job.pay_fee', { jobUuid: j.id, tender: { method: 'wallet', accountId: wallet, paise: 5000 } })
  expect(await t.gl('2020')).toBe(fee)
})

test('job card: dues, wrong status jump, refund, cancel', async () => {
  const j = await t.ok('job.create', { serviceId: 2, applicant: 'गोपाल', govtFeePaise: 5000, chargePaise: 10_000, payments: [t.cash(10_000)], documents: [{ name: 'आधार', received: false }] })
  expect(await t.run('job.status', { jobUuid: j.id, status: 'delivered' })).toMatchObject({ ok: false })
  expect(await t.run('job.collect', { jobUuid: j.id, tender: t.cash(6000) })).toMatchObject({ ok: false })
  expect(await t.run('job.status', { jobUuid: j.id, status: 'cancelled' })).toMatchObject({ ok: false })
  const income = await t.gl('4120')
  await t.ok('job.status', { jobUuid: j.id, status: 'refund_pending' })
  await t.ok('job.refund', { jobUuid: j.id, amountPaise: 10_000, refund: { method: 'cash' }, reason: 'काम नहीं हुआ' })
  expect((await t.gl('4120')) - income).toBe(10_000)
  expect(await t.sound()).toEqual([])
  const k = await t.ok('job.create', { serviceId: 2, applicant: 'श्याम', govtFeePaise: 5000, chargePaise: 10_000 })
  await t.ok('job.status', { jobUuid: k.id, status: 'cancelled' })
  expect(await t.sound()).toEqual([])
})

test('13 failed and reversed banking records never double cash or commission', async () => {
  const cash = await t.gl('1000')
  const f = await t.ok('banking.create', { type: 'aeps_withdrawal', providerId: 1, amountPaise: 300_000, commissionPaise: 900, status: 'pending', rrn: 'R3' })
  expect(await t.gl('1000')).toBe(cash)
  await t.ok('banking.status', { txnUuid: f.id, status: 'failed' })
  expect(await t.run('banking.status', { txnUuid: f.id, status: 'success' })).toMatchObject({ ok: false })
  expect(await t.gl('1000')).toBe(cash)
  const a = await t.ok('banking.create', { type: 'aeps_withdrawal', providerId: 1, amountPaise: 300_000, commissionPaise: 900, status: 'success', rrn: 'R4' })
  await t.ok('banking.status', { txnUuid: a.id, status: 'reversed' })
  expect(await t.gl('1000')).toBe(cash)
  // Money transfer: customer paid cash, the portal later returned it to the wallet.
  const m = await t.ok('banking.create', { type: 'money_transfer', providerId: 2, amountPaise: 200_000, chargePaise: 2000, status: 'success' })
  expect((await t.gl('1000')) - cash).toBe(202_000)
  expect((await t.ok('banking.status', { txnUuid: m.id, status: 'reversed' })).status).toBe('refund_pending')
  expect(await t.gl('2040')).toBe(-202_000)
  await t.ok('banking.status', { txnUuid: m.id, status: 'refunded' })
  expect([await t.gl('1000'), await t.gl('2040')]).toEqual([cash, 0])
  expect(await t.sound()).toEqual([])
})

test('partial settlement keeps the rest due; slab commission is worked out', async () => {
  await t.ok('rate.save', { providerId: 1, txnType: 'aeps_withdrawal', minPaise: 10_000, rateBp: 30, capPaise: 1200, validFrom: '2026-01-01' })
  const w = await t.ok('banking.create', { type: 'aeps_withdrawal', providerId: 1, amountPaise: 1_000_000, status: 'success', rrn: 'R5' })
  expect(w.commissionPaise).toBe(1200)
  const due = await t.gl('1110')
  await t.ok('banking.settle', { items: [{ txnUuid: w.id, principalPaise: 400_000, commissionPaise: 0 }], account: { method: 'upi' } })
  expect(due - (await t.gl('1110'))).toBe(400_000)
  expect((await t.q('SELECT settlement_status s FROM banking_transactions WHERE uuid=?', [w.id]))[0].s).toBe('partially_settled')
})

test('18 owner drawings and equipment do not touch profit', async () => {
  const before = await net()
  await t.ok('money.owner', { direction: 'out', tender: t.cash(200_000) })
  await t.ok('expense.create', { category: 'घर का खर्च', tender: t.cash(10_000) })
  await t.ok('expense.create', { category: 'अन्य खर्च', kind: 'capital', tender: t.cash(90_000), note: 'प्रिंटर' })
  expect(await net()).toBe(before)
  expect(await t.gl('3010')).toBe(210_000)
  expect(await t.gl('1400')).toBe(90_000)
})

test('statement import matches once and never twice', async () => {
  const d = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)
  const lines = [{ date: d, paise: -1_000_000, ref: 'X' }, { date: d, paise: 12_345, ref: 'Y' }]
  expect(await t.ok('statement.import', { kind: 'bank', accountId: bank, lines })).toMatchObject({ matched: 1, unmatched: 1, duplicate: 0 })
  expect(await t.ok('statement.import', { kind: 'bank', accountId: bank, lines })).toMatchObject({ matched: 0, unmatched: 0, duplicate: 2 })
})

test('a closed month refuses entries; loose entries cannot touch detailed books', async () => {
  expect(await t.run('period.set', { month: new Date().toISOString().slice(0, 7), status: 'closed' })).toMatchObject({ ok: false })
  await t.ok('journal.adjust', { debit: '5100', credit: '3000', paise: 500, reason: 'जाँच' })
  expect(await t.run('journal.adjust', { debit: '1200', credit: '3000', paise: 500, reason: 'जाँच' })).toMatchObject({ ok: false })
  const past = Date.now() - 40 * 86400000
  await t.ok('period.set', { month: new Date(past + 330 * 60000).toISOString().slice(0, 7), status: 'closed' })
  const { randomUUID } = await import('node:crypto')
  expect(await t.run('expense.create', { category: 'सफाई', tender: t.cash(100) }, t.owner, randomUUID(), past)).toMatchObject({ ok: false })
})

test('expense reversal and every report runs', async () => {
  const e = await t.ok('expense.create', { category: 'सफाई', tender: t.cash(700) })
  const cash = await t.gl('1000')
  await t.ok('expense.reverse', { expenseUuid: e.id, reason: 'दो बार लिखा' })
  expect((await t.gl('1000')) - cash).toBe(700)
  const { REPORTS, runReport } = await import('@/lib/server/reports')
  const failed: string[] = []
  for (const k of Object.keys(REPORTS)) await runReport(t.owner, k, { from: '2026-01-01', to: '2030-01-01', id: 1 }).catch((x) => failed.push(`${k}: ${x.message}`))
  expect(failed).toEqual([])
  const bs = await runReport(t.owner, 'balance_sheet', { from: '2026-01-01', to: '2030-01-01' })
  const bold = bs.rows.filter((r) => r.bold).map((r) => r.total)
  expect(bold[0]).toBe(bold[1])
  const tb = await runReport(t.owner, 'trial_balance', { from: '2026-01-01', to: '2030-01-01' })
  expect(tb.totals!.dr).toBe(tb.totals!.cr)
})

test('23 books are sound after everything above', async () => {
  expect(await t.sound()).toEqual([])
})
