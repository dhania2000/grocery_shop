import { productFields, scoreOf, soundKey } from './search'
import type { Product } from './db'

const ONES = 'शून्य एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'.split(' ')
const WORDS = new Map<string, number>(ONES.map((w, i) => [w.normalize('NFC'), i]))
for (const [w, n] of Object.entries({ पाँच: 5, छः: 6, छ: 6, पन्द्रह: 15, छे: 6, छै: 6, पौन: 0.75, पौना: 0.75, पाव: 0.25, paav: 0.25, pav: 0.25, आधा: 0.5, आधी: 0.5, आधे: 0.5, डेढ़: 1.5, ढाई: 2.5, ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, bees: 20, tees: 30, chalis: 40, pachas: 50, aadha: 0.5, adha: 0.5, dedh: 1.5, dhai: 2.5 })) WORDS.set(w.normalize('NFC'), n)
export const SCALE = new Map<string, number>(Object.entries({ सौ: 100, sau: 100, हज़ार: 1000, हजार: 1000, hazar: 1000, hajar: 1000, लाख: 100000, lakh: 100000 }).map(([k, v]) => [k.normalize('NFC'), v]))
const DEV = '०१२३४५६७८९'
/** साढ़े तीन = 3.5, सवा दो = 2.25, पौने दो = 1.75; before a unit alone, सवा किलो = 1.25 and पौने किलो = 0.75. */
const PART = new Map<string, number>(Object.entries({ साढ़े: 0.5, साढे: 0.5, sadhe: 0.5, सवा: 0.25, sawa: 0.25, sava: 0.25, पौने: -0.25, paune: -0.25 }).map(([k, v]) => [k.normalize('NFC'), v]))
/** Counted in these, but written in pieces or kilos. */
const LOT: [RegExp, number, string][] = [[/^(दर्जन|डजन|dozen|darjan)$/, 12, 'पीस'], [/^(क्विंटल|कुंटल|कुंतल|quintal|kuntal)$/, 100, 'किलो']]

export type Tok = { word?: string; num?: number }
/** Splits speech into words and numbers: "ढाई सौ" → 250, "एक हज़ार दो सौ पचास" → 1250, "साढ़े तीन" → 3.5. */
export function tokens(text: string): Tok[] {
  const words = text.normalize('NFC').toLowerCase().replace(/[०-९]/g, (d) => String(DEV.indexOf(d))).replace(/(\d),(?=\d)/g, '$1').replace(/₹/g, ' रुपये ').replace(/(\d)([^\d.\s])/g, '$1 $2').replace(/[।,?!]/g, ' ').replace(/\.(?!\d)/g, ' ').split(/\s+/).filter(Boolean)
  const out: Tok[] = []
  let total = 0
  let part: number | null = null
  let extra = 0
  const flush = () => { if (extra > -0.5 && extra !== 0 && extra !== 0.5 && part === null && !total) part = 1 + extra; if (part !== null || total > 0) out.push({ num: total + (part ?? 0) }); total = 0; part = null; extra = 0 }
  words.forEach((w, i) => {
    const n = /^\d+(\.\d+)?$/.test(w) ? Number(w) : WORDS.get(w)
    const scale = SCALE.get(w)
    if (PART.has(w)) { flush(); extra = PART.get(w)!; return }
    if (scale) { part = (part ?? 1 + extra) * scale; extra = 0; if (scale >= 100) { total += part; part = null } return }
    const lot = LOT.find(([re]) => re.test(w))
    if (lot) { part = (part ?? 1 + extra) * lot[1]; extra = 0; flush(); out.push({ word: lot[2] }); return }
    // "आधा पाव", "तीन पाव": quarters of a kilo. "5 पाव" is bread.
    if (n === 0.25 && !/\d/.test(w)) {
      if (part !== null && part <= 3) { part *= 0.25; flush(); out.push({ word: 'किलो' }); return }
      if (part !== null || total) { flush(); out.push({ word: w }); return }
      part = n; flush()
      if (!KILO.test(words[i + 1] ?? '') && !LITRE.test(words[i + 1] ?? '')) out.push({ word: 'किलो' })
      return
    }
    if (n !== undefined) {
      if (part !== null) flush()
      part = n + extra
      extra = 0
      return
    }
    flush()
    out.push({ word: w })
  })
  flush()
  return out
}

export const RUPEE = /^(रुपये|रुपए|रुपया|रुपयों|रूपये|रुपीस|rupaye|rupay|rupees|rs|रु)$/
export const KILO = /^(किलो|किलोग्राम|kilo|kg|केजी)$/
export const GRAM = /^(ग्राम|gram|gm|g)$/
export const LITRE = /^(लीटर|litre|liter|l)$/
export const ML = /^(मिली|मिलीलीटर|एमएल|ml)$/
export const PIECE = /^(पीस|पैकेट|पैकिट|नग|डिब्बा|डिब्बे|बोतल|piece|packet)$/

/** The number spoken right before a word of this kind. */
export const before = (t: Tok[], unit: RegExp) => { for (let i = 1; i < t.length; i++) if (unit.test(t[i].word ?? '') && t[i - 1].num !== undefined) return t[i - 1].num }
const after = (t: Tok[], word: RegExp) => { for (let i = 0; i < t.length; i++) if (word.test(t[i].word ?? '')) for (let j = i + 1; j < Math.min(t.length, i + 4); j++) if (t[j].num !== undefined) return t[j].num }
export const qtyIn = (t: Tok[]) => {
  const k = before(t, KILO) ?? before(t, LITRE)
  const g = before(t, GRAM) ?? before(t, ML)
  return k !== undefined || g !== undefined ? Math.round((k ?? 0) * 1000 + (g ?? 0)) : undefined
}

/** Words that are part of the sentence and never tell one item from another. */
export const FILLER = new Set(['का', 'की', 'के', 'को', 'में', 'और', 'वाला', 'वाली', 'वाले', 'पैकेट', 'पैकिट', 'ka', 'ki', 'ke', 'wala', 'packet'])
/** Best matches for the words spoken; several equal ones mean the user has to choose. */
export const findIn = <T,>(list: T[], text: string, fields: (x: T) => (string | undefined | null)[]): T[] => ranked(list, text, fields).best
/** The same with how sure it is: 60 or more means a whole word of the name was spoken. */
export function ranked<T>(list: T[], text: string, fields: (x: T) => (string | undefined | null)[]) {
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
  return { best: scored.filter((r) => r.s === top).map((r) => r.x), sure: scored.filter((r) => r.s >= 60).map((r) => r.x), top }
}

/** Letters that differ between two sound spellings. */
function apart(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next }
  return row[b.length]
}
/** For a name that matched nothing: those that sound almost like it ("महेपाल" for "महिपाल"). */
export function near<T>(list: T[], text: string, fields: (x: T) => (string | undefined | null)[]): T[] {
  const q = soundKey(text)
  if (q.length < 4) return []
  const scored = list.map((x) => ({ x, s: Math.max(0, ...fields(x).flatMap((f) => { const k = f ? soundKey(f) : ''; return k ? [k, ...k.split(' ')] : [] }).filter((k) => k.length >= 4).map((k) => 1 - apart(q, k) / Math.max(q.length, k.length))) }))
  const top = Math.max(0, ...scored.map((r) => r.s))
  return top < 0.7 ? [] : scored.filter((r) => r.s === top).map((r) => r.x)
}

/** "एक किलो वाला" → 1000: the size spoken, in grams or ml. */
export const spokenSize = (text: string) => qtyIn(tokens(text))
/** "एक किलो वाला चीनी का पैकेट" means the packet that holds a kilo, not a kilo of loose sugar. */
export const PACKET = /पैकेट|पैकिट|वाला|वाली|वाले|पाउच|बोतल|packet|wala/i
/** How much of this very item was asked for: loose goods by weight, packets by count. */
export function spokenQty(text: string, p: Product) {
  const t = tokens(text)
  const size = qtyIn(t)
  // "12 पीस" of something that is weighed is not 12 kilos: the quantity is asked.
  if (p.mode !== 'packed' && size === undefined && before(t, PIECE) !== undefined) return undefined
  if (p.mode !== 'packed') { const n = t.find((x) => x.num !== undefined)?.num; return size ?? (n ? Math.round(n * 1000) : undefined) }
  const count = before(t, PIECE)
  if (count !== undefined) return Math.max(1, Math.round(count))
  if (size !== undefined && p.netQty) return PACKET.test(text) || size % p.netQty ? undefined : size / p.netQty
  const n = t.find((x) => x.num !== undefined)?.num
  return n ? Math.max(1, Math.round(n)) : undefined
}

/** "एक किलो वाला चीनी का पैकेट": of several, the packet that holds this much. */
const packetOf = (matches: Product[], text: string, size?: number) => (size && PACKET.test(text) && matches.length > 1 ? prefer(matches, (p) => p.mode === 'packed' && p.netQty === size) : matches)
export const prefer = (l: Product[], ok: (p: Product) => boolean) => { const good = l.filter(ok); return good.length ? good : l }

export type VoiceIntent =
  | { kind: 'add'; matches: Product[]; amountPaise?: number; qtyBase?: number; spoken: string }
  | { kind: 'total' } | { kind: 'unknown'; spoken: string }
/** "दो किलो चीनी", "बीस रुपये का तेल", "पांच बिस्कुट", "कुल बिल बताओ" */
export function parseVoice(text: string, products: Product[]): VoiceIntent {
  if (/कुल|टोटल|total/i.test(text)) return { kind: 'total' }
  const t = tokens(text)
  const matches = packetOf(findIn(products, text, productFields), text, qtyIn(t))
  if (!matches.length) return { kind: 'unknown', spoken: text }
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

type Recognizer = { lang: string; interimResults: boolean; maxAlternatives: number; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null; onerror: ((e: { error?: string }) => void) | null; onend: (() => void) | null }
export function getRecognizer(): Recognizer | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as Record<string, new () => Recognizer>
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
  if (!Ctor) return null
  const r = new Ctor()
  r.lang = 'hi-IN'
  r.interimResults = true
  r.maxAlternatives = 5
  return r
}
export function speak(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  window.speechSynthesis.cancel()
  if (!text) return
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'hi-IN'
  u.rate = 0.95
  window.speechSynthesis.speak(u)
}
