import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { billTotals, commissionFor, fiscalYear, istDate, taxInside } from '@/lib/core'
import type { Customer, Product, Supplier } from '@/lib/db'
import { customerFields, productFields, search, soundKey } from '@/lib/search'
import { parseItem, parseVoice, spokenQty, tokens } from '@/lib/voice'
import { bestHearing, goodsOf, isNo, isYes, onlyNumber, recall, understand } from '@/lib/voice-ask'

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
  test('today', () => expect(u('आज की बिक्री कितनी हुई')).toEqual({ kind: 'period', period: 'today', what: 'sales' }))
  test('sale goes to the bill', () => expect(u('दो किलो चीनी')).toMatchObject({ kind: 'sale' }))
  test('open', () => expect(u('गल्ला खोलो')).toEqual({ kind: 'open', screen: 'galla' }))
  test('nonsense', () => expect(u('अरे भाई').kind).toBe('unknown'))
})

/** What shopkeepers really say, against every name in the library. */
describe('voice: one sentence, one meaning', () => {
  const lib = JSON.parse(readFileSync('lib/server/library-seed.json', 'utf8')) as { parents: { id: string; hi: string; en: string; aliases?: string[]; sizes?: string }[] }
  const all = lib.parents.map((x) => ({ uuid: x.id, nameHi: x.hi, nameEn: x.en, aliases: x.aliases ?? [], mode: x.id === 'mustardoil' ? 'volume' : /साबुन/.test(x.hi) ? 'packed' : /^g/.test(x.sizes ?? '') ? 'weight' : /^ml/.test(x.sizes ?? '') ? 'volume' : 'packed', pricePaise: 4500, stock: 1e5, active: true, soldCount: 0 })) as unknown as Product[]
  const people = ['महिपाल घर', 'रामलाल', 'सुनील शर्मा', 'कमला देवी', 'दिनेश'].map((name, i) => ({ uuid: String(i), name, prices: {} })) as unknown as Customer[]
  const data = { products: all, customers: people, suppliers: [{ uuid: 's', name: 'थोक भंडार' }] as unknown as Supplier[], expenseCategories: ['बिजली बिल', 'दुकान किराया', 'चाय-पानी', 'अन्य खर्च'], services: [], groups: [] }
  const u = (s: string) => understand(s, data)
  test.each([
    ['महिपाल को 500 रुपये दिए', 'credit'],
    ['रामलाल को 200 रुपये उधार दिए', 'credit'],
    ['रामलाल से 300 रुपये मिले', 'payment'],
    ['रामलाल ने 300 जमा कराए', 'payment'],
    ['गजेंद्र के खाते में 200 रुपये लिखो', 'credit'],
    ['गजेंद्र ने 500 रुपये दिए', 'payment'],
    ['महिपाल का हिसाब बताओ', 'balance'],
    ['महिपाल का कितना उधार है', 'balance'],
    ['mahipal ka kitna baki hai', 'balance'],
    ['महिपाल के खाते में सवा किलो चीनी जोड़ो', 'goods'],
    ['महिपाल के खाते में डेढ़ किलो चीनी जोड़ो', 'goods'],
    ['महिपाल के खाते में पाव भर चाय पत्ती लिखो', 'goods'],
    ['महिपाल के खाते में एक दर्जन साबुन लिखो', 'goods'],
    ['महिपाल ने 5 किलो चीनी ली 100 रुपये दिए', 'goods'],
    ['महीपाल के खाते में 2 किलो चिनी जोड़ो', 'goods'],
    ['महिपाल के खाते में आधा लीटर सरसों का तेल डाल दो', 'goods'],
    ['5 किलो चीनी कितने की है', 'quote'],
    ['2 किलो चावल के कितने पैसे हुए', 'quote'],
    ['चीनी का भाव क्या है', 'stock'],
    ['चीनी का रेट बताओ', 'stock'],
    ['चीनी का भाव 48 रुपये कर दो', 'setprice'],
    ['चावल का रेट 60 करो', 'setprice'],
    ['50 किलो चीनी आई 2000 रुपये में', 'instock'],
    ['चीनी का 50 किलो माल आया', 'instock'],
    ['20 किलो आटा खरीदा 700 का', 'instock'],
    ['नया ग्राहक जोड़ो रमेश कुमार मोबाइल 9812345678', 'newcustomer'],
    ['नया ग्राहक सुनीता देवी', 'newcustomer'],
    ['महिपाल को फोन लगाओ', 'call'],
    ['महिपाल को व्हाट्सएप भेजो', 'remind'],
    ['महिपाल को याद दिलाओ', 'remind'],
    ['महिपाल ने क्या क्या लिया', 'history'],
    ['महिपाल ने आखिरी बार कब पैसे दिए', 'history'],
    ['कल की बिक्री कितनी हुई', 'period'],
    ['इस महीने की बिक्री बताओ', 'period'],
    ['इस हफ्ते कितनी बिक्री हुई', 'period'],
    ['आज कितना उधार दिया', 'period'],
    ['आज कितने पैसे आए', 'period'],
    ['आज की कमाई कितनी है', 'period'],
    ['गल्ले में कितना पैसा है', 'cash'],
    ['सबसे ज्यादा उधार किसका है', 'topdues'],
    ['किस किस से पैसे लेने हैं', 'topdues'],
    ['कुल कितना उधार है', 'dues'],
    ['सबसे ज्यादा क्या बिकता है', 'best'],
    ['कौन सा माल खत्म है', 'lowstock'],
    ['क्या मंगाना है', 'lowstock'],
    ['चाय पानी में 50 रुपये खर्च हुए', 'expense'],
    ['बिजली का बिल 1200 भरा', 'expense'],
    ['दुकान का किराया 3000 दिया', 'expense'],
    ['1000 रुपये निकाले आधार से', 'withdraw'],
    ['आधार से 2000 रुपये निकालने हैं', 'withdraw'],
    ['2 किलो चीनी और 1 किलो चावल का बिल बनाओ', 'sale'],
    ['दो किलो चीनी दे दो', 'sale'],
    ['सरसों का तेल दिखाओ', 'library'],
    ['गल्ला खोलो', 'open'],
    ['रिपोर्ट दिखाओ', 'open'],
    ['सेटिंग खोलो', 'open'],
    ['थोक भंडार को 5000 रुपये दिए', 'paysupplier'],
    ['मदद', 'help'],
    ['तुम क्या कर सकते हो', 'help'],
    ['पुराने बिल दिखाओ', 'open'],
    ['सुनील शर्मा के नाम 350 रुपये चढ़ा दो', 'credit'],
    ['कमला देवी को तीन सौ का उधार', 'credit'],
    ['दिनेश को 100 रुपये उधार दे दो', 'credit'],
    ['दिनेश ने 250 रुपये दे दिए', 'payment'],
    ['दिनेश ने 100 रुपये उधार लिए', 'credit'],
    ['कमला देवी ने फोन पे से 400 भेजे', 'payment'],
    ['सुनील से 500 रुपये ले लिए', 'payment'],
    ['sunil ke khate me 200 rupaye likho', 'credit'],
    ['dinesh ne 500 diye', 'payment'],
    ['rahul ko 200 rupaye udhar', 'credit'],
    ['रामलाल के खाते में 3 किलो चावल और 2 किलो चीनी लिख दो', 'goods'],
    ['रामलाल को आधा किलो बेसन उधार दे दो', 'goods'],
    ['दिनेश ढाई किलो आलू ले गया', 'goods'],
    ['दिनेश ने 2 किलो चावल लिए', 'goods'],
    ['कमला के खाते में 5 लीटर सरसों का तेल चढ़ाओ', 'goods'],
    ['कमला के खाते में 50 रुपये का धनिया पाउडर लिखो', 'goods'],
    ['ramlal ke khate me 5 kilo chini jodo', 'goods'],
    ['सवा दो किलो चीनी का कितना हुआ', 'quote'],
    ['पौने दो किलो बेसन कितने का', 'quote'],
    ['आटा कितना बचा है', 'stock'],
    ['नमक है क्या', 'stock'],
    ['सरसों का तेल कितने का है', 'stock'],
    ['चावल क्या भाव है', 'stock'],
    ['बेसन का दाम 90 रुपये रखो', 'setprice'],
    ['सरसों के तेल का भाव 160 कर दो', 'setprice'],
    ['chini ka rate 46 kar do', 'setprice'],
    ['10 किलो बेसन मंगाया 850 रुपये का', 'instock'],
    ['2 क्विंटल गेहूं आया', 'instock'],
    ['30 किलो चावल आया 45 रुपये किलो', 'instock'],
    ['स्टॉक में 20 किलो चीनी जोड़ो', 'instock'],
    ['नया खाता खोलो मुकेश मीणा गांव रामपुर', 'newcustomer'],
    ['नया ग्राहक जोड़ो', 'newcustomer'],
    ['दिनेश को कॉल करो', 'call'],
    ['सुनील को तकादा भेजो', 'remind'],
    ['कमला का पिछला लेनदेन बताओ', 'history'],
    ['आज का मुनाफा बताओ', 'period'],
    ['कल का खर्चा कितना था', 'period'],
    ['आज की बिक्री', 'period'],
    ['कैश कितना है', 'cash'],
    ['सबसे ज्यादा बाकी किस पर है', 'topdues'],
    ['बाजार में कुल कितना उधार बाकी है', 'dues'],
    ['कौन सा सामान कम है', 'lowstock'],
    ['कौन सा सामान ज्यादा बिकता है', 'best'],
    ['पेट्रोल में 200 रुपये खर्च', 'expense'],
    ['300 रुपये चाय में लगे', 'expense'],
    ['बिजली का बिल 900 रुपये', 'expense'],
    ['5000 रुपये आधार से निकालो', 'withdraw'],
    ['एक किलो चीनी आधा किलो बेसन', 'sale'],
    ['चीनी 2 किलो', 'sale'],
    ['50 रुपये की चीनी', 'sale'],
    ['थोक भंडार को 2000 यूपीआई से दिए', 'paysupplier'],
    ['सप्लायर दिखाओ', 'open'],
    ['ग्राहक दिखाओ', 'open'],
    ['अरे भाई सुनो', 'unknown'],
    ['चाय पत्ती दिखाओ', 'library'],
    ['रामलाल के 200 वापस किए', 'payment'],
    ['रामलाल को 5 किलो चीनी दी 100 नकद दिए', 'goods'],
    ['दिनेश का खाता दिखाओ', 'balance'],
    ['पिछले महीने की बिक्री', 'open'],
    ['परसों की बिक्री कितनी थी', 'period'],
    ['5 तारीख की बिक्री', 'open'],
    ['50 रुपये की कितनी चीनी आएगी', 'quote'],
  ])('%s', (s, kind) => expect(u(s).kind).toBe(kind))

  const items = (s: string) => { const a = u(s); return 'items' in a ? a.items.map((i) => `${i.matches.map((m) => m.nameHi).join('/')} ${i.amountPaise ? `₹${i.amountPaise / 100}` : spokenQty(i.spoken, i.matches[0])}`).join(', ') : a.kind }
  test.each([
    ['महिपाल के खाते में सवा किलो चीनी जोड़ो', 'चीनी 1250'], ['महिपाल के खाते में पाव भर चाय पत्ती लिखो', 'चाय पत्ती 250'], ['महिपाल के खाते में एक दर्जन साबुन लिखो', 'नहाने का साबुन 12'],
    ['पौने दो किलो बेसन कितने का', 'बेसन 1750'], ['2 क्विंटल गेहूं आया', 'गेहूं 200000'], ['दिनेश ढाई किलो आलू ले गया', 'आलू 2500'], ['महीपाल के खाते में 2 किलो चिनी जोड़ो', 'चीनी 2000'],
    ['कमला के खाते में 5 लीटर सरसों का तेल चढ़ाओ', 'सरसों का तेल 5000'], ['कमला के खाते में 50 रुपये का धनिया पाउडर लिखो', 'धनिया पाउडर ₹50'], ['50 किलो चीनी आई 2000 रुपये में', 'चीनी 50000'],
  ])('%s', (s, want) => expect(items(s)).toBe(want))

  test('money goes the way it was said', () => {
    expect(u('महिपाल को 500 रुपये दिए')).toMatchObject({ kind: 'credit', paise: 50000 })
    expect(u('महिपाल ने 500 रुपये दिए')).toMatchObject({ kind: 'payment', paise: 50000 })
    expect(u('महिपाल ने 5 किलो चीनी ली 100 रुपये दिए')).toMatchObject({ kind: 'goods', paidPaise: 10000 })
    expect(u('30 किलो चावल आया 45 रुपये किलो')).toMatchObject({ kind: 'instock', ratePaise: 4500 })
    expect(u('गजेंद्र के खाते में 200 रुपये लिखो')).toMatchObject({ kind: 'credit', customers: [], name: 'गजेंद्र' })
    expect(u('नया ग्राहक जोड़ो रमेश कुमार मोबाइल 98123 45678 गाँव रामपुर')).toEqual({ kind: 'newcustomer', name: 'रमेश कुमार', mobile: '9812345678', village: 'रामपुर' })
  })
  test('yes, no and a bare number', () => {
    expect(['हाँ', 'हाँ जी', 'ठीक है', 'ok', 'सेव करो'].every(isYes)).toBe(true)
    expect(['नहीं', 'हाँ नहीं', 'हाँ महिपाल के खाते में 200 लिखो', 'महिपाल'].some(isYes)).toBe(false)
    expect(['नहीं', 'रहने दो', 'मत लिखो'].every(isNo)).toBe(true)
    expect(onlyNumber('नहीं 300 कर दो')).toMatchObject({ num: 300, unit: false })
    expect(onlyNumber('3 किलो')).toMatchObject({ num: 3, unit: true })
    expect(onlyNumber('महिपाल 300')).toBeUndefined()
  })
  test('"उसने" is the last person, "उसका भाव" the last item', () => {
    const m = { customer: 'महिपाल घर', product: 'चीनी' }
    expect(recall('उसने 200 दिए', m)).toBe('महिपाल घर ने 200 दिए')
    expect(recall('उसका भाव क्या है', m)).toBe('चीनी का भाव क्या है')
    expect(recall('उसने 200 दिए', {})).toBe('उसने 200 दिए')
  })
  test('of several hearings the one with a real name wins; the first stays when equal', () => {
    expect(bestHearing(['मही पल खाते में लिखो', 'महिपाल के खाते में 200 लिखो'], data).ask).toMatchObject({ kind: 'credit', paise: 20000 })
    expect(bestHearing(['रामलाल के खाते में 200 लिखो', 'दिनेश के खाते में 200 लिखो'], data).text).toContain('रामलाल')
  })
  test('what was put right by hand is known next time', () => {
    const learned = { [`c:${soundKey('गज्जू')}`]: '4', [`p:${soundKey('खांडसारी')}`]: 'sugar' }
    expect(understand('गज्जू के खाते में 200 लिखो', { ...data, learned })).toMatchObject({ customers: [{ uuid: '4' }] })
  })
  test('several items for one bill', () => expect(goodsOf('2 किलो चीनी और 1 किलो चावल', all).map((i) => i.matches[0]?.nameHi)).toEqual(['चीनी', 'चावल']))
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
