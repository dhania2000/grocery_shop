import { describe, expect, test } from 'vitest'
import { billTotals, commissionFor, fiscalYear, istDate, taxInside } from '@/lib/core'
import type { Customer, Product } from '@/lib/db'
import { customerFields, productFields, search } from '@/lib/search'
import { parseItem, parseVoice, tokens, understand } from '@/lib/voice'

const p = (nameHi: string, nameEn: string, mode: Product['mode'], aliases: string[] = []) => ({ uuid: nameHi, nameHi, nameEn, mode, aliases }) as unknown as Product
const products = [p('चीनी', 'Sugar', 'weight', ['शक्कर']), p('सरसों तेल', 'Mustard Oil', 'volume'), p('नारियल तेल', 'Coconut Oil', 'volume'), p('बिस्कुट', 'Biscuit', 'packed'), p('चावल', 'Rice', 'weight'), p('आटा', 'Atta', 'weight')]
const customers = [{ uuid: '1', name: 'रामलाल', mobile: '9811111111', village: 'खेड़ा' }, { uuid: '2', name: 'श्यामलाल', nickname: 'पप्पू' }, { uuid: '3', name: 'सुरेश कुमार' }, { uuid: '4', name: 'सुरेश मीणा' }] as unknown as Customer[]
const names = (q: string) => search(products, q, productFields).map((x) => x.nameHi)

describe('search in Hindi and English letters', () => {
  test.each([['cheeni', 'चीनी'], ['chini', 'चीनी'], ['shakkar', 'चीनी'], ['chawal', 'चावल'], ['sarso', 'सरसों तेल'], ['biskut', 'बिस्कुट'], ['aata', 'आटा'], ['सुगर', 'चीनी'], ['sugar', 'चीनी']])('%s → %s', (q, hit) => expect(names(q)[0]).toBe(hit))
  test('one word can match several items', () => expect(names('tel').length).toBe(2))
  test('customers by name, nickname, mobile, village', () => {
    const c = (q: string) => search(customers, q, customerFields).map((x) => x.uuid)
    expect(c('ramlal')[0]).toBe('1')
    expect(c('pappu')).toEqual(['2'])
    expect(c('98111')).toEqual(['1'])
    expect(c('kheda')).toEqual(['1'])
    expect(c('zzz')).toEqual([])
  })
})

test.each([['ढाई सौ', 250], ['एक हज़ार दो सौ पचास', 1250], ['साढ़े तीन', 3.5], ['पैंतालीस', 45], ['१२०', 120], ['डेढ़ हज़ार', 1500], ['1,500', 1500], ['सौ', 100]])('number %s = %d', (s, n) => expect(tokens(s)).toEqual([{ num: n }]))

describe('24 voice at the counter', () => {
  test('two kilos of sugar', () => expect(parseVoice('दो किलो चीनी जोड़ो', products)).toMatchObject({ kind: 'add', qtyBase: 2000, matches: [{ nameHi: 'चीनी' }] }))
  test('twenty rupees of oil asks which oil', () => {
    const r = parseVoice('बीस रुपये का तेल', products)
    expect(r).toMatchObject({ kind: 'add', amountPaise: 2000 })
    expect(r.kind === 'add' && r.matches.length).toBe(2)
  })
  test('packets', () => expect(parseVoice('पांच बिस्कुट', products)).toMatchObject({ qtyBase: 5 }))
  test('kilo and grams', () => expect(parseVoice('1 किलो 250 ग्राम आटा', products)).toMatchObject({ qtyBase: 1250 }))
  test('total', () => expect(parseVoice('कुल बिल बताओ', products)).toEqual({ kind: 'total' }))
  test('unknown is never guessed', () => expect(parseVoice('हेलीकॉप्टर दे दो', products).kind).toBe('unknown'))
})

describe('24 voice assistant', () => {
  const u = (s: string) => understand(s, { products, customers, expenseCategories: ['बिजली बिल', 'चाय-पानी', 'अन्य खर्च'] })
  test('credit', () => expect(u('रामलाल के खाते में दो सौ रुपये उधार लिखो')).toMatchObject({ kind: 'credit', paise: 20000, customers: [{ uuid: '1' }] }))
  test('payment', () => expect(u('रामलाल ने 500 रुपये दिए')).toMatchObject({ kind: 'payment', paise: 50000, method: 'cash' }))
  test('two people with one name must be chosen', () => { const r = u('सुरेश को 100 रुपये उधार लिखो'); expect(r.kind === 'credit' && r.customers.length).toBe(2) })
  test('balance', () => expect(u('रामलाल का कितना बाकी है')).toMatchObject({ kind: 'balance' }))
  test('expense', () => expect(u('बिजली का खर्च 700 रुपये लिखो')).toMatchObject({ kind: 'expense', category: 'बिजली बिल', paise: 70000 }))
  test('stock', () => expect(u('चीनी कितनी बची है')).toMatchObject({ kind: 'stock', products: [{ nameHi: 'चीनी' }] }))
  test('today', () => expect(u('आज की बिक्री कितनी हुई')).toEqual({ kind: 'today' }))
  test('sale goes to the bill', () => expect(u('दो किलो चीनी')).toMatchObject({ kind: 'sale' }))
  test('open', () => expect(u('गल्ला खोलो')).toEqual({ kind: 'open', screen: 'galla' }))
  test('nonsense', () => expect(u('अरे भाई').kind).toBe('unknown'))
})

describe('new item by voice', () => {
  test('all parts', () => expect(parseItem('चीनी बेचने का भाव 45 रुपये किलो खरीद 40 स्टॉक 50 किलो')).toMatchObject({ nameHi: 'चीनी', mode: 'weight', price: 45, cost: 40, stock: 50 }))
  test('size stays in the name', () => expect(parseItem('टाटा नमक 500 ग्राम पैकेट भाव 14 स्टॉक 20')).toMatchObject({ nameHi: 'टाटा नमक 500 ग्राम', mode: 'packed', price: 14, stock: 20 }))
  test('only a name', () => expect(parseItem('मूंग दाल')).toMatchObject({ nameHi: 'मूंग दाल', price: undefined }))
})

test('money rules', () => {
  expect(billTotals([{ unitPricePaise: 4500, qtyBase: 333, mode: 'weight' }])).toMatchObject({ subtotal: 1499, total: 1500, roundOff: 1 })
  expect(billTotals([{ unitPricePaise: 1000, qtyBase: 3, mode: 'packed', discountPaise: 500 }], 500).total).toBe(2000)
  expect(taxInside(11800, 1800)).toBe(1800)
  expect(fiscalYear('2026-03-31')).toBe('2025-26')
  expect(istDate(Date.UTC(2026, 0, 1, 19, 0))).toBe('2026-01-02')
  expect(commissionFor([{ providerId: 1, txnType: 'x', minPaise: 0, maxPaise: null, fixedPaise: 100, rateBp: 50, capPaise: 1000, validFrom: '2026-01-01', validTo: null }], 1, 'x', 1_000_000, '2026-06-01')).toBe(1000)
})
