import { productFields, customerFields, scoreOf, soundKey } from './search'
import type { Customer, Product } from './db'
import { groupFields, type Group } from './library'

const ONES = 'शून्य एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'.split(' ')
const WORDS = new Map<string, number>(ONES.map((w, i) => [w.normalize('NFC'), i]))
for (const [w, n] of Object.entries({ पाँच: 5, छः: 6, छ: 6, पन्द्रह: 15, पौने: -0.25, पाव: 0.25, आधा: 0.5, आधी: 0.5, आधे: 0.5, डेढ़: 1.5, ढाई: 2.5, ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, bees: 20, tees: 30, chalis: 40, pachas: 50, aadha: 0.5, adha: 0.5, dedh: 1.5, dhai: 2.5 })) WORDS.set(w.normalize('NFC'), n)
const SCALE = new Map<string, number>(Object.entries({ सौ: 100, sau: 100, हज़ार: 1000, हजार: 1000, hazar: 1000, hajar: 1000, लाख: 100000, lakh: 100000 }).map(([k, v]) => [k.normalize('NFC'), v]))
const DEV = '०१२३४५६७८९'

export type Tok = { word?: string; num?: number }
/** Splits speech into words and numbers: "ढाई सौ" → 250, "एक हज़ार दो सौ पचास" → 1250, "साढ़े तीन" → 3.5. */
export function tokens(text: string): Tok[] {
  const words = text.normalize('NFC').toLowerCase().replace(/[०-९]/g, (d) => String(DEV.indexOf(d))).replace(/(\d),(?=\d)/g, '$1').replace(/₹/g, ' रुपये ').replace(/(\d)([^\d.\s])/g, '$1 $2').replace(/[।,?!]/g, ' ').replace(/\.(?!\d)/g, ' ').split(/\s+/).filter(Boolean)
  const out: Tok[] = []
  let total = 0
  let part: number | null = null
  let half = false
  const flush = () => { if (part !== null || total > 0) out.push({ num: total + (part ?? 0) }); total = 0; part = null }
  for (const w of words) {
    const n = /^\d+(\.\d+)?$/.test(w) ? Number(w) : WORDS.get(w)
    const s = SCALE.get(w)
    if (/^(साढ़े|साढे|sadhe)$/.test(w)) { half = true; continue }
    if (s) { part = (part ?? 1) * s; if (s >= 100) { total += part; part = null } continue }
    if (n !== undefined) {
      if (part !== null) flush()
      part = n + (half ? 0.5 : 0)
      half = false
      continue
    }
    flush()
    out.push({ word: w })
  }
  flush()
  return out
}

const RUPEE = /^(रुपये|रुपए|रुपया|रुपयों|रूपये|रुपीस|rupaye|rupay|rupees|rs|रु)$/
const KILO = /^(किलो|किलोग्राम|kilo|kg|केजी)$/
const GRAM = /^(ग्राम|gram|gm|g)$/
const LITRE = /^(लीटर|litre|liter|l)$/
const ML = /^(मिली|मिलीलीटर|एमएल|ml)$/
const PIECE = /^(पीस|पैकेट|पैकिट|नग|डिब्बा|डिब्बे|बोतल|piece|packet)$/

/** The number spoken right before a word of this kind. */
const before = (t: Tok[], unit: RegExp) => { for (let i = 1; i < t.length; i++) if (unit.test(t[i].word ?? '') && t[i - 1].num !== undefined) return t[i - 1].num }
const after = (t: Tok[], word: RegExp) => { for (let i = 0; i < t.length; i++) if (word.test(t[i].word ?? '')) for (let j = i + 1; j < Math.min(t.length, i + 4); j++) if (t[j].num !== undefined) return t[j].num }
export const qtyIn = (t: Tok[]) => {
  const k = before(t, KILO) ?? before(t, LITRE)
  const g = before(t, GRAM) ?? before(t, ML)
  return k !== undefined || g !== undefined ? Math.round((k ?? 0) * 1000 + (g ?? 0)) : undefined
}

/** Words that are part of the sentence and never tell one item from another. */
const FILLER = new Set(['का', 'की', 'के', 'को', 'में', 'और', 'वाला', 'वाली', 'वाले', 'पैकेट', 'पैकिट', 'ka', 'ki', 'ke', 'wala', 'packet'])
/** Best matches for the words spoken; several equal ones mean the user has to choose. */
export function findIn<T>(list: T[], text: string, fields: (x: T) => (string | undefined | null)[]): T[] {
  const words = tokens(text).flatMap((t) => (t.word ? [t.word] : []))
  const phrases = words.flatMap((w, i) => [w, ...(words[i + 1] ? [`${w} ${words[i + 1]}`] : [])]).filter((w) => soundKey(w).length >= 2 && !w.split(' ').every((x) => FILLER.has(x)))
  const scored = list.map((x) => {
    const names = fields(x)
    const s = Math.max(0, ...phrases.map((p) => Math.max(...names.map((n) => {
      if (!n) return 0
      const [a, b] = [soundKey(p), soundKey(n)]
      if (a === b) return 100 + p.split(' ').length
      if (b.split(' ').includes(a)) return 60
      const v = scoreOf(p, [n])
      return a.length >= 3 && v >= 45 ? 40 : 0
    }))))
    return { x, s }
  }).filter((r) => r.s > 0)
  const top = Math.max(0, ...scored.map((r) => r.s))
  return scored.filter((r) => r.s === top).map((r) => r.x)
}

/** "एक किलो वाला" → 1000: the size spoken, in grams or ml. */
export const spokenSize = (text: string) => qtyIn(tokens(text))
/** "एक किलो वाला चीनी का पैकेट" means the packet that holds a kilo, not a kilo of loose sugar. */
const PACKET = /पैकेट|पैकिट|वाला|वाली|वाले|पाउच|बोतल|packet|wala/i
/** How much of this very item was asked for: loose goods by weight, packets by count. */
export function spokenQty(text: string, p: Product) {
  const t = tokens(text)
  const size = qtyIn(t)
  if (p.mode !== 'packed') { const n = t.find((x) => x.num !== undefined)?.num; return size ?? (n ? Math.round(n * 1000) : undefined) }
  const count = before(t, PIECE)
  if (count !== undefined) return Math.max(1, Math.round(count))
  if (size !== undefined && p.netQty) return PACKET.test(text) || size % p.netQty ? undefined : size / p.netQty
  const n = t.find((x) => x.num !== undefined)?.num
  return n ? Math.max(1, Math.round(n)) : undefined
}

export type VoiceIntent =
  | { kind: 'add'; matches: Product[]; amountPaise?: number; qtyBase?: number; spoken: string }
  | { kind: 'total' } | { kind: 'unknown'; spoken: string }
/** "दो किलो चीनी", "बीस रुपये का तेल", "पांच बिस्कुट", "कुल बिल बताओ" */
export function parseVoice(text: string, products: Product[]): VoiceIntent {
  if (/कुल|टोटल|total/i.test(text)) return { kind: 'total' }
  const t = tokens(text)
  let matches = findIn(products, text, productFields)
  if (!matches.length) return { kind: 'unknown', spoken: text }
  const size = qtyIn(t)
  if (size && PACKET.test(text) && matches.length > 1) {
    const fit = matches.filter((p) => p.mode === 'packed' && p.netQty === size)
    if (fit.length) matches = fit
  }
  const rs = before(t, RUPEE)
  if (rs) return { kind: 'add', matches, amountPaise: Math.round(rs * 100), spoken: text }
  return { kind: 'add', matches, qtyBase: spokenQty(text, matches[0]), spoken: text }
}

export type SpokenItem = { nameHi: string; mode?: Product['mode']; price?: number; cost?: number; stock?: number; min?: number }
/** "चीनी, बेचने का भाव 45 रुपये किलो, खरीद 40, स्टॉक 50 किलो" → fills the new-item form. */
export function parseItem(text: string): SpokenItem {
  const t = tokens(text)
  const KEY = /^(भाव|दाम|रेट|कीमत|बेचने|बिक्री|खरीद|खरीदी|लागत|स्टॉक|स्टाक|माल|कम|न्यूनतम|rate|price|stock|cost)$/
  const name: string[] = []
  for (const x of t) { if (x.num !== undefined || KEY.test(x.word!) || KILO.test(x.word!) || RUPEE.test(x.word!)) break; name.push(x.word!) }
  // A size such as "500 ग्राम" right after the name belongs to the name.
  const u = t[name.length + 1]?.word ?? ''
  const size = t[name.length]?.num !== undefined && (GRAM.test(u) || ML.test(u)) && !KEY.test(t[name.length + 2]?.word ?? 'x')
  const rest = t.slice(name.length)
  const cost = after(rest, /^(खरीद|खरीदी|लागत|cost)$/)
  const stock = after(rest, /^(स्टॉक|स्टाक|माल|stock)$/)
  const price = after(rest.filter((_, i, a) => !(/^(भाव|दाम|रेट|कीमत)$/.test(a[i].word ?? '') && /^(खरीद|का|के)$/.test(a[i - 1]?.word ?? '') && /खरीद/.test((a[i - 1]?.word ?? '') + (a[i - 2]?.word ?? '')))), /^(भाव|दाम|रेट|कीमत|बेचने|बिक्री|rate|price)$/) ?? before(rest, RUPEE)
  const mode = t.some((x) => KILO.test(x.word ?? '')) ? 'weight' as const : t.some((x) => LITRE.test(x.word ?? '')) ? 'volume' as const : t.some((x) => PIECE.test(x.word ?? '')) || size ? 'packed' as const : undefined
  return { nameHi: [...name, ...(size ? [String(t[name.length].num), u] : [])].join(' '), mode, price, cost, stock, min: after(rest, /^(न्यूनतम|कम)$/) }
}

export type Ask =
  | { kind: 'credit' | 'payment'; customers: Customer[]; paise: number; method: 'cash' | 'upi' }
  | { kind: 'balance'; customers: Customer[] }
  | { kind: 'stock'; products: Product[] }
  | { kind: 'expense'; category: string; paise: number; note: string }
  | { kind: 'sale'; text: string }
  | { kind: 'today' | 'dues' | 'lowstock' }
  | { kind: 'open'; screen: string }
  /** Look at a family in the library, or add something to it. */
  | { kind: 'library'; q: string; add?: boolean; group?: Group }
  | { kind: 'unknown' }

const SCREENS: [RegExp, string][] = [
  [/नया सामान|नया आइटम|आइटम जोड़/, 'product'], [/लाइब्रेरी|सारा सामान दिखा/, 'library'], [/रिपोर्ट/, 'reports'], [/गल्ल/, 'galla'], [/सेटिंग/, 'settings'], [/सप्लायर/, 'suppliers'], [/खरीद/, 'purchase'], [/ऑनलाइन|प्रमाण|फॉर्म|ई ?मित्र|सीएससी/, 'services'], [/पैसे निकाल|आधार|बैंक/, 'banking'],
  [/ग्राहक|खाते|खाता|उधार/, 'khata'], [/स्टॉक|माल/, 'stock'], [/खर्च/, 'expense'], [/बिल|बेच|बिक्री/, 'pos'], [/हिसाब/, 'today'],
]
/** Understands one spoken sentence. Nothing is saved here: the assistant always shows it and asks first. */
export function understand(text: string, data: { products: Product[]; customers: Customer[]; expenseCategories: string[]; groups?: Group[] }): Ask {
  const t = tokens(text)
  const rs = before(t, RUPEE) ?? t.find((x) => x.num !== undefined)?.num
  const paise = rs ? Math.round(rs * 100) : 0
  const ask = /कितन|बताओ|बताइए|बता |क्या|बाकी है|kitna|kitne/i.test(text)
  const customers = findIn(data.customers, text, customerFields)
  const method = /यूपीआई|ऑनलाइन|फोन ?पे|गूगल|upi/i.test(text) ? 'upi' as const : 'cash' as const
  if (paise && /खर्च|kharch/i.test(text)) {
    const c = findIn(data.expenseCategories, text.replace(/खर्चा?|खर्चे/g, ' '), (x) => [x])[0] ?? 'अन्य खर्च'
    return { kind: 'expense', category: c, paise, note: text }
  }
  if (paise && customers.length && /उधार|udhar|खाते में|लिख/i.test(text) && !/मिले|वापस|जमा|दिए|दिये|चुका/.test(text)) return { kind: 'credit', customers, paise, method }
  if (paise && customers.length && /मिले|मिला|वापस|जमा|दिए|दिये|चुका|आए|mile|jama/i.test(text)) return { kind: 'payment', customers, paise, method }
  if (ask && /कुल.*(उधार|बाकी)|सब.*(उधार|बाकी)|लेना/.test(text)) return { kind: 'dues' }
  if (ask && customers.length && /बाकी|उधार|खाता|हिसाब|देना|baki/i.test(text)) return { kind: 'balance', customers }
  if (/कम (माल|स्टॉक|सामान)|(माल|स्टॉक|सामान).*(कम|खत्म)|मंगान/.test(text)) return { kind: 'lowstock' }
  if (/आज.*(बिक्री|कमाई|हिसाब|मुनाफ)|बिक्री कितनी|कमाई कितनी/.test(text)) return { kind: 'today' }
  // "चीनी दिखाओ" opens the family; "नया साबुन जोड़ो" starts a new one in it.
  const fresh = /नया|नयी|नई|naya/i.test(text) && /जोड़|डाल|बना|jod/i.test(text)
  if (data.groups && (fresh || (/दिखा|dikha/i.test(text) && !ask))) {
    const group = findIn(data.groups, text, groupFields)[0]
    if (fresh && group && !/नया (सामान|आइटम|ग्राहक)/.test(text)) return { kind: 'library', q: '', add: true, group }
    if (!fresh && (group || findIn(data.products, text, productFields).length)) return { kind: 'library', q: text }
  }
  const products = findIn(data.products, text, productFields)
  if (ask && products.length) return { kind: 'stock', products }
  if (products.length && (paise || t.some((x) => x.num !== undefined) || /जोड़|बेच/.test(text)) && !/नया/.test(text)) return { kind: 'sale', text }
  if (customers.length && !/नया/.test(text)) return { kind: 'balance', customers }
  for (const [re, screen] of SCREENS) if (re.test(text)) return { kind: 'open', screen }
  return { kind: 'unknown' }
}

type Recognizer = { lang: string; interimResults: boolean; maxAlternatives: number; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error?: string }) => void) | null; onend: (() => void) | null }
export function getRecognizer(): Recognizer | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as Record<string, new () => Recognizer>
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
  if (!Ctor) return null
  const r = new Ctor()
  r.lang = 'hi-IN'
  r.interimResults = false
  r.maxAlternatives = 1
  return r
}
export function speak(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'hi-IN'
  u.rate = 0.95
  window.speechSynthesis.speak(u)
}
