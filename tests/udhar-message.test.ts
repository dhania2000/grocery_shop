import { expect, test } from 'vitest'
import type { Customer, LedgerEntry, Product, Sale } from '@/lib/db'
import { monthAgo, udharMessage } from '@/lib/udhar-message'

const now = +new Date('2026-12-23T12:00:00+05:30')
const at = (d: string) => +new Date(`${d}T10:00:00+05:30`)
const c = { uuid: 'c', name: 'रमेश', balancePaise: 125000 } as Customer
const item = (name: string, qtyBase: number, qtyLabel: string, more = {}) => ({ productUuid: name, name, qtyBase, qtyLabel, unitPricePaise: 4567, linePaise: 9134, returnedQty: 0, ...more })
const pay = (d: string, amountPaise: number) => ({ ...credit('payment', d), kind: 'payment', amountPaise }) as LedgerEntry
const sale = (uuid: string, d: string, items: unknown[], more = {}) => ({ uuid, customerUuid: 'c', createdAt: at(d), status: 'completed', creditPaise: 9134, totalPaise: 9134, items, ...more }) as unknown as Sale
const credit = (txnType: string, d: string, more = {}) => ({ uuid: d + txnType, customerUuid: 'c', kind: 'credit', txnType, amountPaise: 7777, createdAt: at(d), ...more }) as unknown as LedgerEntry
const make = (sales: Sale[], ledger: LedgerEntry[] = [], balancePaise = 125000) => udharMessage({ ...c, balancePaise }, 'सुनीता किराना', { sales, ledger, modes: new Map<string, Product['mode']>([['चीनी', 'weight']]) }, now)

test('goods of the last month, day by day, without a rate; then what was paid and what is due', () => {
  const text = make([
    sale('b', '2026-12-20', [item('आटा', 5000, '5 किलो')]),
    sale('a', '2026-12-05', [item('चीनी', 2000, '2 किलो'), item('साबुन', 3, '3 पीस')]),
    sale('a2', '2026-12-05', [item('तेल', 1000, '1 लीटर')]),
  ], [credit('credit_sale', '2026-12-05', { saleUuid: 'a' }), credit('quick_credit', '2026-12-21', { note: 'नमक 20 रुपये, चाय ₹50' }), credit('quick_credit', '2026-12-22'), pay('2026-12-10', 30000), pay('2026-12-15', 20050), pay('2026-11-01', 99900), { ...pay('2026-12-15', 5500), customerUuid: 'd' }])
  expect(text).toBe(`नमस्ते रमेश जी,
*सुनीता किराना* से पिछले 30 दिन में आपने उधार पर यह सामान लिया:

*5 दिस॰ 2026*
• चीनी 2 किलो
• साबुन 3 पीस
• तेल 1 लीटर

*20 दिस॰ 2026*
• आटा 5 किलो

*21 दिस॰ 2026*
• नमक , चाय

*22 दिस॰ 2026*
• उधार सामान

पिछले 30 दिन में जमा किए: *₹500.5*
कुल बाकी उधार: *₹1,250*

धन्यवाद!`.replace('नमक , चाय', 'नमक, चाय'))
  expect(text.split('पिछले 30 दिन में जमा')[0]).not.toMatch(/₹|रुपये|45|91|77/) // no rate beside the goods
})
test('older, cash, cancelled, returned and other people’s goods stay out', () => {
  expect(make([
    sale('old', '2026-11-22', [item('क', 1, '1 पीस')]),
    sale('cash', '2026-12-10', [item('ख', 1, '1 पीस')], { creditPaise: 0 }),
    sale('void', '2026-12-10', [item('ग', 1, '1 पीस')], { status: 'voided' }),
    sale('back', '2026-12-10', [item('घ', 1, '1 पीस', { returnedQty: 1 })]),
    sale('other', '2026-12-10', [item('च', 1, '1 पीस')], { customerUuid: 'd' }),
  ], [credit('credit_sale', '2026-12-10', { saleUuid: 'void' }), credit('opening', '2026-12-10'), credit('credit_sale', '2026-12-11', { saleUuid: 'x' }), { ...credit('reversal', '2026-12-11', { saleUuid: 'x' }), kind: 'payment' }], 0)).toBe('')
  expect(make([sale('part', '2026-11-23', [item('चीनी', 2000, '2 किलो', { returnedQty: 500 })])])).toContain('• चीनी 1.5 किलो')
  // A bill that is not on this phone is still mentioned.
  expect(make([], [credit('credit_sale', '2026-12-11', { saleUuid: 'x' })])).toContain('बिल दुकान पर देखें')
})
test('no goods but money due, paid, or kept in advance is still told', () => {
  expect(make([], [])).toContain('जमा किए: *₹0*\nकुल बाकी उधार: *₹1,250*')
  expect(make([], [pay('2026-12-20', 10000)], 0)).toContain('जमा किए: *₹100*\nकुल बाकी उधार: *₹0*')
  expect(make([], [], -5000)).toContain('आपका जमा पैसा: *₹50*')
})
test('30 days back starts at midnight in India', () => expect(new Date(monthAgo(now)).toISOString()).toBe('2026-11-22T18:30:00.000Z'))
