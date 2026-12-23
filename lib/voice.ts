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
export const findIn = <T,>(list: T[], text: string, fields: (x: T) => (string | undefined | null)[]): T[] => ranked(list, text, fields).best
/** The same with how sure it is: 60 or more means a whole word of the name was spoken. */
function ranked<T>(list: T[], text: string, fields: (x: T) => (string | undefined | null)[]) {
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

/** "एक किलो वाला चीनी का पैकेट": of several, the packet that holds this much. */
const packetOf = (matches: Product[], text: string, size?: number) => (size && PACKET.test(text) && matches.length > 1 ? prefer(matches, (p) => p.mode === 'packed' && p.netQty === size) : matches)
const prefer = (l: Product[], ok: (p: Product) => boolean) => { const good = l.filter(ok); return good.length ? good : l }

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

/** One item of "महिपाल के खाते में 5 किलो चीनी और 2 किलो चावल जोड़ो". No matches: the name was not understood. */
export type GoodsItem = { spoken: string; matches: Product[]; amountPaise?: number }
const set = (s: string) => new Set(s.normalize('NFC').split(' '))
const KHATA = set('खाते खाता खातें खाते में khate khata khaate khaata khatey')
KHATA.delete('में')
const UDHAR = set('उधार उधारी udhar udhaar udhari')
/** Said with "दो", these make "do it", not the number two. */
const DOING = set('कर लिख जोड़ डाल दे चढ़ा बढ़ा लगा ऐड एड kar kr likh jod daal dal de chadha chada laga add')
const EMPTY_WORDS = set('के की का को ने में मे पर से भी तो यह ये वो जी भाई है हैं था करो करदो करना कर लिखो लिखना लिख लिखदो जोड़ो जोड़ना जोड़ जोड़दो ऐड एड डालो डालना डाल डालदो चढ़ाओ चढ़ा चढ़ादो बढ़ाओ बढ़ा लगाओ लगा दे देना दिया दिये दिए दी दीजिए ले लिया लिये लिए ली गया गए गयी सामान माल नाम ke ki ka ko ne me mein mai main par se bhi hai karo kro karna kar kr krdo kardo likho likhna likh jodo jod add daalo dalo daal chadhao chadha chada chadao laga lagao de dena diya diye dedo le liya li gaya saman naam')
const isUnit = (w?: string) => !!w && [KILO, GRAM, LITRE, ML, PIECE].some((r) => r.test(w))
/** Takes out the "दो" of "जोड़ दो", which would otherwise count as two. */
function withoutDo(text: string) {
  const words = text.normalize('NFC').split(/\s+/).filter(Boolean)
  const number = (w?: string) => !!w && (tokens(w)[0]?.num !== undefined || SCALE.has(w))
  return words.filter((w, i) => {
    if (!/^(दो|do)[।.!]?$/i.test(w)) return true
    const next = words[i + 1]
    if (isUnit(next?.toLowerCase()) || number(next)) return true
    return !DOING.has((words[i - 1] ?? '').toLowerCase()) && !(i === words.length - 1 && words.some((x, n) => n !== i && number(x)))
  }).join(' ')
}
/** Goods given on credit: whose account, and each item with how much of it. Undefined when the sentence says something else. */
function goodsIn(text: string, products: Product[], customers: Customer[]): { customers: Customer[]; items: GoodsItem[] } | undefined {
  // Every part keeps its commas and "और" as a border between two items.
  const parts = withoutDo(text).split(/[,،;+](?!\d)|\s(?:और|तथा|एवं|aur|and)\s/i).map(tokens)
  const all: Tok[] = parts.flatMap((p, i) => (i ? [{ word: '|' }, ...p] : p))
  const w = all.map((x) => x.word ?? '')
  if (!w.some((x) => KHATA.has(x) || UDHAR.has(x))) return
  if (/वापस|जमा|लौटा|wapas|vapas|jama/i.test(text)) return
  // The name stands before "के खाते", or before "को" / "ने".
  const first = (ok: (x: string, i: number) => boolean) => w.findIndex((x, i) => i > 0 && ok(x, i))
  const owner = first((x, i) => /^(के|का|की|ke|ka|ki)$/.test(x) && KHATA.has(w[i + 1] ?? ''))
  const given = first((x) => /^(को|ने|ko|ne)$/.test(x))
  const at = owner > 0 ? owner : given > 0 ? given : first((x) => KHATA.has(x) || UDHAR.has(x))
  if (at < 0) return
  const plain = (x: Tok) => x.num === undefined && x.word !== '|' && !isUnit(x.word) && !RUPEE.test(x.word!) && !UDHAR.has(x.word!) && !KHATA.has(x.word!)
  const say = (l: Tok[]) => l.map((x) => x.word ?? String(x.num)).join(' ')
  let from = at
  while (from > 0 && plain(all[from - 1])) from--
  let to = at
  let who = findIn(customers, say(all.slice(from, to)), customerFields)
  if (!who.length) {
    // "महिपाल 5 किलो चीनी उधार": the name comes first of all.
    let n = 0
    while (n < at && plain(all[n])) n++
    const start = n ? findIn(customers, say(all.slice(0, n)), customerFields) : []
    if (start.length) { who = start; from = 0; to = n }
    else if (from > 0) from = to // goods came first and nobody was recognised: all of it may be the goods
  }
  // "5 किलो चीनी महिपाल के खाते में": only the words of the name go, the goods before it stay.
  if (from > 0 && who.length) { let n = to; while (n > from && findIn(who, all[n - 1].word!, customerFields).length) n--; from = n < to ? n : from }
  const rest = [...all.slice(0, from), ...all.slice(to)].filter((x) => x.num !== undefined || !(EMPTY_WORDS.has(x.word!) || KHATA.has(x.word!) || UDHAR.has(x.word!)))

  type Bit = { l: Tok[]; q: boolean; unit: boolean; rs: boolean }
  const items: Bit[][] = []
  let carry: Bit[] = []
  for (const part of rest.reduce<Tok[][]>((o, x) => { if (x.word === '|') o.push([]); else o[o.length - 1].push(x); return o }, [[]])) {
    const bits: Bit[] = []
    for (let i = 0; i < part.length; i++) {
      const last = bits[bits.length - 1]
      if (part[i].num !== undefined) {
        const next = part[i + 1]?.word
        const unit = isUnit(next)
        const rs = !!next && RUPEE.test(next)
        const l = unit || rs ? [part[i], part[++i]] : [part[i]]
        if (last?.unit && unit && !PIECE.test(next!) && !PIECE.test(last.l[last.l.length - 1].word!)) last.l.push(...l) // a kilo and 250 grams
        else bits.push({ l, q: true, unit, rs })
      } else if (last && (!last.q || isUnit(part[i].word) || RUPEE.test(part[i].word!))) last.l.push(part[i])
      else bits.push({ l: [part[i]], q: false, unit: false, rs: false })
    }
    if (!bits.length) continue
    // Only a quantity so far ("एक किलो और 250 ग्राम चीनी"): it belongs to what follows.
    if (bits.every((b) => b.q)) { carry.push(...bits); continue }
    const line = [...carry, ...bits]
    carry = []
    const lead = line[0].q
    let one: Bit[] = []
    line.forEach((b, i) => {
      const done = lead ? b.q && one.some((x) => !x.q) && i < line.length - 1 : !b.q && one.some((x) => x.q)
      if (done) { items.push(one); one = [] }
      one.push(b)
    })
    items.push(one)
  }
  if (carry.length && items.length) items[items.length - 1].push(...carry)
  if (!items.length) return
  const bits = items.flat()
  // Units are left out of the search: "किलो" is also in the name "चीनी 1 किलो पैकेट".
  const name = (l: Bit[]) => ranked(products, say(l.filter((b) => !b.q).flatMap((b) => b.l).filter((x) => !isUnit(x.word) && !RUPEE.test(x.word!))), productFields)
  const measured = bits.some((b) => b.unit)
  if (!measured) {
    if (bits.some((b) => b.rs) && /मिले|मिला|दिए|दिये|दिया|चुका|आए|mile|diye|diya/i.test(text)) return
    if (!bits.some((b) => b.q) && !/जोड़|लिख|डाल|चढ़ा|ऐड|एड|दे|jod|likh|add|da+l|chad/i.test(text.normalize('NFC'))) return
    // "200 पुराना लिखो" is money; only an item's real name turns it into goods.
    if (!items.some((l) => name(l).top >= 60)) return
  }
  return {
    customers: who,
    items: items.map((l) => {
      // Weighed goods get the shop's own price; a sum spoken beside the weight does not change the weight.
      const spoken = say(l.filter((b) => !b.rs || !l.some((x) => x.unit)).flatMap((b) => b.l))
      const t = tokens(spoken)
      const [size, { best, sure }] = [qtyIn(t), name(l)]
      // Asked for by packet, "चीनी" also means the item named "चीनी 1 किलो पैकेट".
      const packets = size && PACKET.test(spoken) ? sure.filter((p) => p.mode === 'packed' && p.netQty === size) : []
      let matches = prefer(prefer(packets.length ? packets : best, (p) => !p.offBill), (p) => p.pricePaise > 0)
      if (size && !PACKET.test(spoken)) matches = prefer(matches, (p) => p.mode !== 'packed')
      const rs = before(t, RUPEE)
      return { spoken, matches, ...(rs ? { amountPaise: Math.round(rs * 100) } : {}) }
    }),
  }
}

type ServiceName = { id: number; name: string; nameEn?: string | null; active?: boolean }
const ONLINE = /ऑनलाइन|ओनलाइन|ऑन लाइन|online|ई[ -]?मित्र|emitra|सीएससी|csc/i
/** "नया ऑनलाइन काम जोड़ो", "महिपाल का पैन कार्ड का काम लिखो": opens the form, with whatever was named already filled in. */
function jobIn(text: string, services: ServiceName[], customers: Customer[]): { service?: number; q?: string; customerUuid?: string } | undefined {
  const said = text.normalize('NFC')
  const words = tokens(said).flatMap((x) => (x.word ? [x.word] : []))
  const work = words.some((x) => /^(काम|कार्य|kaam|kam|फॉर्म|फार्म|form|आवेदन)$/.test(x))
  if (!/जोड़|लिख|डाल|चढ़ा|ऐड|एड|नया|नयी|नई|बना|भर|कर|jod|likh|add|naya|nayi|bana|bhar/i.test(said)) return
  const plain = words.filter((x) => !EMPTY_WORDS.has(x) && !KHATA.has(x) && !UDHAR.has(x) && !ONLINE.test(x) && !/^(काम|कार्य|kaam|kam|नया|नयी|नई|naya|nayi|बनाना|बनाओ|बनवाना|भरना|भरो|banana|banao|bharna|bharo)$/.test(x))
  const keys = plain.map(soundKey)
  const scored = services.filter((s) => s.active !== false).map((s) => {
    const names = [s.name, s.nameEn ?? ''].map((n) => soundKey(n).split(' ').filter(Boolean))
    return { s, hit: Math.max(...names.map((n) => n.filter((x) => keys.includes(x)).length)), part: Math.max(...names.map((n) => (n.length ? n.filter((x) => keys.includes(x)).length / n.length : 0))) }
  }).filter((r) => r.hit > 0 && r.part >= 0.5).sort((a, b) => b.hit - a.hit || b.part - a.part)
  if (!(ONLINE.test(said) && work) && !(scored.length && (work || /बनाना|बनाओ|बनवा|भरना|भरो|banana|banwa/.test(said)))) return
  const same = scored.filter((r) => r.hit === scored[0].hit && r.part === scored[0].part)
  const used = new Set(scored.slice(0, 1).flatMap(({ s }) => soundKey(`${s.name} ${s.nameEn ?? ''}`).split(' ')))
  const who = ranked(customers, plain.filter((x) => !used.has(soundKey(x))).join(' '), (c) => [c.name, c.nickname])
  return {
    ...(same.length === 1 ? { service: same[0].s.id } : same.length ? { q: plain.filter((x) => used.has(soundKey(x))).join(' ') } : {}),
    ...(who.top >= 60 && who.best.length === 1 ? { customerUuid: who.best[0].uuid } : {}),
  }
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
  /** Things given on credit. No customers: the name was not found, so it is asked. */
  | { kind: 'goods'; customers: Customer[]; items: GoodsItem[] }
  /** Start writing an online job. */
  | { kind: 'job'; service?: number; q?: string; customerUuid?: string }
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
export function understand(text: string, data: { products: Product[]; customers: Customer[]; expenseCategories: string[]; groups?: Group[]; services?: ServiceName[] }): Ask {
  const t = tokens(withoutDo(text))
  // The five of "5 किलो" is never five rupees.
  const rs = before(t, RUPEE) ?? t.find((x, i) => x.num !== undefined && !isUnit(t[i + 1]?.word))?.num
  const paise = rs ? Math.round(rs * 100) : 0
  const ask = /कितन|बताओ|बताइए|बता |क्या|बाकी है|kitna|kitne/i.test(text)
  const customers = findIn(data.customers, text, customerFields)
  const method = /यूपीआई|ऑनलाइन|फोन ?पे|गूगल|upi/i.test(text) ? 'upi' as const : 'cash' as const
  if (paise && /खर्च|kharch/i.test(text)) {
    const c = findIn(data.expenseCategories, text.replace(/खर्चा?|खर्चे/g, ' '), (x) => [x])[0] ?? 'अन्य खर्च'
    return { kind: 'expense', category: c, paise, note: text }
  }
  if (!ask && !/मिले|दिए|दिये|चुका/.test(text)) { const job = jobIn(text, data.services ?? [], data.customers); if (job) return { kind: 'job', ...job } }
  if (!ask) { const goods = goodsIn(text, data.products, data.customers); if (goods) return { kind: 'goods', ...goods } }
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
