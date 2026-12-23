import { describe, expect, test } from 'vitest'
import { billTotals, commissionFor, fiscalYear, istDate, taxInside } from '@/lib/core'
import type { Customer, Product } from '@/lib/db'
import { customerFields, productFields, search } from '@/lib/search'
import { parseItem, parseVoice, spokenQty, tokens, understand } from '@/lib/voice'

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

describe('goods on credit by voice', () => {
  const shop = [...products, { ...p('चीनी 1 किलो पैकेट', 'Sugar packet', 'packed'), netQty: 1000 } as Product]
  const people = [...customers, { uuid: '5', name: 'महिपाल घर' }] as unknown as Customer[]
  const u = (s: string, list = shop) => understand(s, { products: list, customers: people, expenseCategories: ['अन्य खर्च'] })
  const short = (s: string) => { const r = u(s); return r.kind !== 'goods' ? r.kind : [r.customers.map((c) => c.uuid).join(), ...r.items.map((i) => `${i.matches.map((m) => m.nameHi).join('/') || '?'} ${i.amountPaise ? `₹${i.amountPaise / 100}` : i.matches[0] ? spokenQty(i.spoken, i.matches[0]) : ''}`.trim())] }
  test.each([
    ['महिपाल के खाते में 5 किलो चीनी जोड़ो', ['5', 'चीनी 5000']],
    ['mahipal ke khate me 5kg chini add kro', ['5', 'चीनी 5000']],
    ['mahipal ke khate me 5 kilo chini add kar do', ['5', 'चीनी 5000']],
    ['महिपाल के खाते में पांच किलो चीनी ऐड कर दो', ['5', 'चीनी 5000']],
    ['महिपाल घर के खाते में दो किलो चावल लिख दो', ['5', 'चावल 2000']],
    ['5 किलो चीनी महिपाल के खाते में जोड़ दो', ['5', 'चीनी 5000']],
    ['चीनी 5 किलो महिपाल के खाते में चढ़ा दो', ['5', 'चीनी 5000']],
    ['महिपाल को 5 किलो चीनी उधार दो', ['5', 'चीनी 5000']],
    ['महिपाल ने 2 किलो आटा उधार लिया', ['5', 'आटा 2000']],
    ['महिपाल 500 ग्राम चीनी उधार', ['5', 'चीनी 500']],
    ['महिपाल के खाते में 5 किलो चीनी और 2 किलो चावल जोड़ो', ['5', 'चीनी 5000', 'चावल 2000']],
    ['महिपाल के खाते में 5 किलो चीनी 2 किलो चावल 3 पैकेट बिस्कुट जोड़ो', ['5', 'चीनी 5000', 'चावल 2000', 'बिस्कुट 3']],
    ['महिपाल के खाते में चीनी 5 किलो, चावल 2 किलो लिखो', ['5', 'चीनी 5000', 'चावल 2000']],
    ['महिपाल के खाते में एक किलो और 250 ग्राम आटा लिखो', ['5', 'आटा 1250']],
    ['महिपाल के खाते में 5 बिस्कुट लिखो', ['5', 'बिस्कुट 5']],
    ['महिपाल के खाते में 50 रुपये की चीनी लिखो', ['5', 'चीनी ₹50']],
    ['महिपाल के खाते में 5 किलो चीनी 45 रुपये किलो लिखो', ['5', 'चीनी 5000']],
    ['महिपाल के खाते में 5 किलो हेलीकॉप्टर लिखो', ['5', '?']],
    ['महिपाल के खाते में 1 किलो वाला चीनी का पैकेट लिखो', ['5', 'चीनी 1 किलो पैकेट undefined']],
    ['महिपाल के खाते में 2 पैकेट बिस्कुट जोड़ो', ['5', 'बिस्कुट 2']],
    ['सुरेश के खाते में 1 किलो आटा लिखो', ['3,4', 'आटा 1000']],
    ['गजेंद्र के खाते में 1 किलो आटा लिखो', ['', 'आटा 1000']],
  ])('%s', (s, want) => expect(short(s)).toEqual(want))
  test('a missing quantity is asked, never guessed', () => { const r = u('महिपाल के खाते में चावल जोड़ दो'); expect(r.kind === 'goods' && spokenQty(r.items[0].spoken, r.items[0].matches[0])).toBe(undefined) })
  test.each([['महिपाल के खाते में 200 रुपये उधार लिखो', 'credit', 20000], ['महिपाल के खाते में 200 लिख दो', 'credit', 20000], ['महिपाल के खाते में दो सौ रुपये जोड़ दो', 'credit', 20000], ['महिपाल ने उधार के 500 रुपये दिए', 'payment', 50000], ['महिपाल के खाते में 300 रुपये जमा करो', 'payment', 30000]])('money stays money: %s', (s, kind, paise) => expect(u(s)).toMatchObject({ kind, paise }))
  test('no unit is taken for rupees', () => expect(u('महिपाल के 5 किलो चीनी वापस')).not.toMatchObject({ paise: 500 }))
  test('others stay as they were', () => expect([u('महिपाल का कितना उधार है').kind, u('महिपाल का खाता खोलो').kind, u('चीनी कितनी बची है').kind, u('2 किलो चीनी बेचो').kind, u('चीनी 2 किलो जोड़ो').kind]).toEqual(['balance', 'balance', 'stock', 'sale', 'sale']))
})

describe('online work by voice', () => {
  const services = ['जाति प्रमाण पत्र', 'आय प्रमाण पत्र', 'मूल निवास प्रमाण पत्र', 'पैन कार्ड आवेदन', 'राशन कार्ड', 'आधार अपडेट'].map((name, i) => ({ id: i + 1, name, nameEn: ['Caste certificate', 'Income certificate', 'Domicile certificate', 'PAN card', 'Ration card', 'Aadhaar update'][i], active: true }))
  const u = (s: string) => understand(s, { products: [...products, p('कार्ड', 'Card', 'packed')], customers: [...customers, { uuid: '5', name: 'महिपाल घर' }] as unknown as Customer[], expenseCategories: ['अन्य खर्च'], services })
  test.each<[string, object]>([
    ['ऑनलाइन काम जोड़ें', {}], ['नया ऑनलाइन काम जोड़ो', {}], ['online kaam jodo', {}], ['ऑनलाइन काम लिखो', {}],
    ['पैन कार्ड का काम जोड़ो', { service: 4 }], ['आय प्रमाण पत्र बनाना है', { service: 2 }], ['महिपाल का पैन कार्ड का काम जोड़ो', { service: 4, customerUuid: '5' }],
    ['रामलाल का जाति प्रमाण पत्र का ऑनलाइन काम लिखो', { service: 1, customerUuid: '1' }],
  ])('%s', (s, want) => expect(u(s)).toEqual({ kind: 'job', ...want }))
  test('the rest is not taken for a job', () => expect(['रामलाल के खाते में 200 रुपये उधार लिखो', 'रामलाल ने 500 रुपये ऑनलाइन दिए', 'दो किलो चीनी जोड़ो', 'महिपाल के खाते में 5 किलो चीनी जोड़ो', 'गल्ला खोलो'].map((s) => u(s).kind)).toEqual(['credit', 'payment', 'sale', 'goods', 'open']))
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
