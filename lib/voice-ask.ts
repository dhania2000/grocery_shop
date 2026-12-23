import type { Customer, Product, Supplier } from './db'
import { groupFields, type Group } from './library'
import { customerFields, productFields, soundKey } from './search'
import { before, findIn, GRAM, KILO, LITRE, ML, near, PACKET, PIECE, prefer, qtyIn, ranked, RUPEE, SCALE, spokenQty, tokens, type Tok } from './voice'

/** What this phone learnt when a misheard name was put right by hand: "p:<sound>" or "c:<sound>" → uuid. */
export type Learned = Record<string, string>

/** One item of "महिपाल के खाते में 5 किलो चीनी और 2 किलो चावल जोड़ो". No matches: the name was not understood. */
export type GoodsItem = { spoken: string; name: string; matches: Product[]; amountPaise?: number }
const set = (s: string) => new Set(s.normalize('NFC').split(' '))
const KHATA = set('खाते खाता खातें खाते में khate khata khaate khaata khatey')
KHATA.delete('में')
const UDHAR = set('उधार उधारी udhar udhaar udhari')
/** Said with "दो", these make "do it", not the number two. */
const DOING = set('कर लिख जोड़ डाल दे चढ़ा बढ़ा लगा ऐड एड kar kr likh jod daal dal de chadha chada laga add')
const EMPTY_WORDS = set('के की का को ने में मे पर से भी तो यह ये वो जी भाई है हैं था करो करदो करना कर लिखो लिखना लिख लिखदो जोड़ो जोड़ना जोड़ जोड़दो ऐड एड डालो डालना डाल डालदो चढ़ाओ चढ़ा चढ़ादो बढ़ाओ बढ़ा लगाओ लगा दे देना दिया दिये दिए दी दीजिए ले लिया लिये लिए ली गया गए गयी सामान माल नाम भर और बिल बनाओ ले गई लेकर नकद नगद ke ki ka ko ne me mein mai main par se bhi hai karo kro karna kar kr krdo kardo likho likhna likh jodo jod add daalo dalo daal chadhao chadha chada chadao laga lagao de dena diya diye dedo le liya li gaya saman naam')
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
/** "सरसों तेल" is "सरसों का तेल": the small words are lost on the way, so a name also counts without them. */
const itemFields = (p: Product) => productFields(p).flatMap((f) => (f && / (का|की|के|ka|ki|ke) /.test(f) ? [f, f.replace(/ (का|की|के|ka|ki|ke) /g, ' ')] : [f]))
type Line = { items: GoodsItem[]; measured: boolean; counted: boolean; money: boolean; sure: boolean }
const isWord = (x: Tok, s: Set<string>) => x.word !== undefined && s.has(x.word)
const say = (l: Tok[]) => l.map((x) => x.word ?? String(x.num)).join(' ')
/** Every part keeps its commas and "और" as a border between two items. */
const split = (text: string) => withoutDo(text).split(/[,،;+](?!\d)|\s(?:और|तथा|एवं|aur|and)\s/i).map(tokens).flatMap((p, i): Tok[] => (i ? [{ word: '|' }, ...p] : p))

/** Reads items out of what is left when the names of people and the verbs are gone. */
function itemsIn(l: Tok[], products: Product[], learned: Learned = {}): Line | undefined {
  const rest = l.filter((x) => x.num !== undefined || !(isWord(x, EMPTY_WORDS) || isWord(x, KHATA) || isWord(x, UDHAR)))
    // "किलो चीनी" is one kilo.
    .flatMap((x, i, a) => (x.word && (KILO.test(x.word) || LITRE.test(x.word)) && a[i - 1]?.num === undefined && !RUPEE.test(a[i - 1]?.word ?? '') && a[i + 1]?.word && a[i + 1].word !== '|' ? [{ num: 1 }, x] : [x]))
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
  const title = (l: Bit[]) => say(l.filter((b) => !b.q).flatMap((b) => b.l).filter((x) => !isUnit(x.word) && !RUPEE.test(x.word!)))
  const key = (l: Bit[]) => `p:${soundKey(title(l))}`
  const name = (l: Bit[]) => ranked(products, title(l), itemFields)
  const measured = bits.some((b) => b.unit)
  return {
    measured, counted: bits.some((b) => b.q), money: bits.some((b) => b.rs), sure: items.some((l) => name(l).top >= 60 || !!learned[key(l)]),
    items: items.map((l) => {
      // Weighed goods get the shop's own price; a sum spoken beside the weight does not change the weight.
      const spoken = say(l.filter((b) => !b.rs || !l.some((x) => x.unit)).flatMap((b) => b.l))
      const t = tokens(spoken)
      const [size, { best, sure }] = [qtyIn(t), name(l)]
      // Asked for by packet, "चीनी" also means the item named "चीनी 1 किलो पैकेट".
      const known = products.find((p) => p.uuid === learned[key(l)])
      const packets = size && PACKET.test(spoken) ? sure.filter((p) => p.mode === 'packed' && p.netQty === size) : []
      let matches = prefer(prefer(packets.length ? packets : best.length ? best : known ? [known] : near(products, title(l), itemFields), (p) => !p.offBill), (p) => p.pricePaise > 0)
      if (size && !PACKET.test(spoken)) matches = prefer(matches, (p) => p.mode !== 'packed')
      const rs = before(t, RUPEE)
      return { spoken, name: title(l), matches, ...(rs ? { amountPaise: Math.round(rs * 100) } : {}) }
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

export type Period = 'today' | 'yesterday' | 'daybefore' | 'week' | 'month'
export type Ask =
  /** No customers: nobody of that name; \`name\` is what was said. */
  | { kind: 'credit' | 'payment'; customers: Customer[]; paise: number; method: 'cash' | 'upi'; name?: string }
  /** Things given on credit, perhaps with something paid at once. */
  | { kind: 'goods'; customers: Customer[]; items: GoodsItem[]; name?: string; paidPaise?: number; method: 'cash' | 'upi' }
  /** Start writing an online job. */
  | { kind: 'job'; service?: number; q?: string; customerUuid?: string }
  | { kind: 'balance' | 'history' | 'call' | 'remind'; customers: Customer[] }
  | { kind: 'newcustomer'; name: string; mobile: string; village: string }
  | { kind: 'paysupplier'; suppliers: Supplier[]; paise: number; method: 'cash' | 'upi' }
  | { kind: 'stock'; products: Product[] }
  | { kind: 'setprice'; products: Product[]; paise: number }
  /** Goods that came into the shop. \`paise\`: what all of it cost; \`ratePaise\`: what one kilo, litre or piece cost. */
  | { kind: 'instock'; items: GoodsItem[]; paise?: number; ratePaise?: number }
  | { kind: 'quote'; items: GoodsItem[] }
  | { kind: 'expense'; category: string; paise: number; note: string }
  | { kind: 'sale'; text: string }
  | { kind: 'period'; period: Period; what: 'sales' | 'credit' | 'received' | 'expense' | 'profit' }
  | { kind: 'withdraw'; paise: number }
  | { kind: 'dues' | 'lowstock' | 'topdues' | 'best' | 'cash' | 'help' }
  | { kind: 'open'; screen: string }
  /** Look at a family in the library, or add something to it. */
  | { kind: 'library'; q: string; add?: boolean; group?: Group }
  | { kind: 'unknown' }
export type VoiceData = { products: Product[]; customers: Customer[]; suppliers?: Supplier[]; expenseCategories: string[]; groups?: Group[]; services?: ServiceName[]; learned?: Learned }

const SCREENS: [RegExp, string][] = [
  [/पुराने बिल|पुराना बिल|सारे बिल|बिल दिखा/, 'sales'], [/नया सामान|नया आइटम|आइटम जोड/, 'product'], [/लाइब्रेरी|सारा सामान दिखा/, 'library'], [/रिपोर्ट/, 'reports'], [/गल्ल/, 'galla'], [/सेटिंग/, 'settings'], [/सप्लायर/, 'suppliers'], [/कर्मचारी|स्टाफ/, 'staff'], [/खरीद/, 'purchase'], [/ऑनलाइन|प्रमाण|फॉर्म|ई ?मित्र|सीएससी/, 'services'], [/पैसे निकाल|आधार|बैंक/, 'banking'],
  [/ग्राहक|खाते|खाता|उधार/, 'khata'], [/स्टॉक|माल/, 'stock'], [/खर्च/, 'expense'], [/बिल|बेच|बिक्री/, 'pos'], [/हिसाब/, 'today'],
]
/** Without the dot under a letter, so that ज़्यादा and ज्यादा, जोड़ and जोड are one. */
const flat = (text: string) => text.normalize('NFC').toLowerCase().replace(/\u093c/g, '').replace(/[।?!.](?!\d)/g, ' ').replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(/\s+/g, ' ').trim()
const ASKING = 'कितना कितनी कितने क्या कौन कौनसा कौनसी किस किसका किसके किसकी कब कैसा कैसी कैसे कहाँ कहां बताओ बताइए बताना बता बचा बची बचे बाकी दिखाओ दिखा दिखाना kitna kitni kitne kya kaun batao bacha bachi baki dikhao'
const QUESTION = set(ASKING)
const PRICE = set('भाव दाम रेट कीमत मूल्य rate price bhav bhaav daam')
const STOCKED = set('आया आई आए आयी आयीं खरीदा खरीदी खरीदे मंगाया मंगाई मंगवाया चढ़ाओ चढ़ा स्टॉक स्टाक नया aaya aayi kharida kharidi stock')
const SELL = set('बेचो बेचा बेच बेचना बेची बिका दिखाओ becho')
const MARK = /^(के|का|की|को|ने|से|ke|ka|ki|ko|ne|se)$/

/** The words before the first "के / को / ने / से", and which of them it was. */
function personIn(text: string) {
  const w = text.normalize('NFC').replace(/[।?!,]/g, ' ').split(/\s+/).filter(Boolean)
  const at = w.findIndex((x, i) => i > 0 && MARK.test(x.toLowerCase()))
  const said = at > 0 ? w.slice(0, at) : []
  const bad = said.length > 4 || said.some((x) => tokens(x).some((k) => k.num !== undefined) || QUESTION.has(x))
  return { name: bad ? '' : said.join(' '), mark: at > 0 ? w[at].toLowerCase().replace('ke', 'के').replace(/^k[ai]$/, 'का').replace('ko', 'को').replace('ne', 'ने').replace('se', 'से') : '' }
}
function peopleIn<T>(list: T[], name: string, fields: (x: T) => (string | undefined | null)[]) {
  const r = ranked(list, name, fields)
  return { list: r.best.length ? r.best : near(list, name, fields), sure: r.top >= 60 }
}

/** Understands one spoken sentence. Nothing is saved here: the assistant always shows it and asks first. */
export function understand(text: string, data: VoiceData): Ask {
  const X = flat(text)
  const has = (re: RegExp) => re.test(X)
  const learned = data.learned ?? {}
  const t = tokens(withoutDo(text))
  // The five of "5 किलो" is never five rupees.
  const spokenRs = before(t, RUPEE)
  const rs = spokenRs ?? t.find((x, i) => x.num !== undefined && !isUnit(t[i + 1]?.word))?.num
  const paise = rs ? Math.round(rs * 100) : 0
  const ask = has(/कितन|बताओ|बताइए|बता |बता$|क्या|बाकी है|किस|कौन|कब |kitn|kya |batao|kaun/)
  const method = has(/यूपीआई|ऑनलाइन|फोन ?पे|गूगल|पेटीएम|upi|paytm/) ? 'upi' as const : 'cash' as const
  const khata = t.some((x) => isWord(x, KHATA) || isWord(x, UDHAR))

  const said = personIn(text)
  const own = data.customers.find((c) => c.uuid === learned[`c:${soundKey(said.name)}`])
  const person = said.name ? peopleIn(data.customers, said.name, customerFields) : { list: [], sure: false }
  const whole = ranked(data.customers, text, customerFields)
  const customers = person.list.length ? person.list : own ? [own] : whole.best
  const sure = person.sure || !!own || whole.top >= 60
  /** The item named, once questions, prices and verbs are out of the way. */
  const without = (...s: Set<string>[]) => split(text).filter((x) => x.num !== undefined || !s.some((o) => isWord(x, o)))
  const item = (...s: Set<string>[]) => itemsIn(without(QUESTION, ...s), data.products, learned)

  if (has(/^(मदद|हेल्प|help|madad)( |$)|(क्या|kya)[- ]?(क्या|kya)? ?(कर|बोल|kar) ?(सकत|सकूं|sakt)/)) return { kind: 'help' }

  if (has(/(नया|नयी|नई|नए|naya|new) (ग्राहक|कस्टमर|खाता|grahak|customer|khata)|(ग्राहक|कस्टमर|grahak) (जोड|बना|jod)/)) {
    const mobile = X.replace(/(\d)[ -](?=\d)/g, '$1').match(/(?:^|\D)(?:91)?([6-9]\d{9})(?!\d)/)?.[1] ?? ''
    const village = X.match(/(?:गांव|गाँव|मोहल्ला|gaon)(?: का नाम)? ([^\s\d]+)/)?.[1] ?? ''
    const drop = set('नया नयी नई नए naya new ग्राहक कस्टमर खाता खाते grahak customer मोबाइल मोबाईल फोन नंबर नम्बर number mobile phone गांव गाँव मोहल्ला gaon खोलो खोल खोलना बनाओ बना बनाना उसका उसकी जिसका एक नाम')
    // The name as it was spoken, dots and all.
    const name = text.normalize('NFC').replace(/[।,?!.]/g, ' ').split(/\s+/).filter((w) => w && !/\d|[०-९]/.test(w) && !drop.has(w.toLowerCase()) && !EMPTY_WORDS.has(w.toLowerCase()) && flat(w) !== village).join(' ')
    return { kind: 'newcustomer', name, mobile, village }
  }
  if (customers.length && !paise) {
    if (has(/(फोन|कॉल|काल|call|phone)( |$)/) && has(/लगा|कर|मिला|lag|kar/)) return { kind: 'call', customers }
    if (has(/व्हाट्स|वॉट्स|वाट्स|whats|याद दिला|तकादा|तगादा|मैसेज|मेसेज|संदेश|message|yaad dila/)) return { kind: 'remind', customers }
  }
  if (!khata && !ask && t.some((x) => isWord(x, PRICE)) && paise && has(/कर|रख|बदल|लगा|हो गया|हुआ|kar|kr|rakh|badal/) && !has(/खरीद/)) {
    const l = itemsIn(without(PRICE, set('बदलो बदल रखो रख हो गया हुआ नया badlo rakho naya')).filter((x, i, a) => x.num === undefined && !RUPEE.test(a[i].word!) && !isUnit(x.word)), data.products, learned)
    if (l?.items.length === 1 && l.items[0].matches.length) return { kind: 'setprice', products: l.items[0].matches, paise }
  }
  if (!ask && !khata && has(/निकाल|निकले|nikal|nikaal/) && !has(/गल्ल/) && (paise || has(/आधार|एईपीएस|aeps/))) return { kind: 'withdraw', paise }

  if (paise && has(/खर्च|kharch/)) return { kind: 'expense', category: findIn(data.expenseCategories, text.replace(/खर्चा?|खर्चे/g, ' '), (x) => [x])[0] ?? 'अन्य खर्च', paise, note: text }
  if (paise && !ask && !khata && !(sure && /^(को|ने|से)$/.test(said.mark)) && has(/भरा|भरे|दिया|दिये|दिए|चुका|लगे|लगा|हुए|बिल|किराया|bhara|diya|diye|bill|kiraya/)) {
    const c = ranked(data.expenseCategories.filter((x) => !/^अन्य/.test(x)), text.replace(/बिल|दुकान/g, ' '), (x) => [x])
    if (c.top >= 60 && (!item()?.sure || has(/बिजली|किराया|पेट्रोल|डीजल|रिचार्ज| में लग/))) return { kind: 'expense', category: c.best[0], paise, note: text }
  }
  if (paise && !ask && said.mark === 'को' && !person.sure && data.suppliers?.length && has(/दिया|दिये|दिए|चुका|भेज|diye|diya/)) {
    const s = peopleIn(data.suppliers, said.name, (x) => [x.name, x.contact, x.mobile])
    if (s.list.length && (s.sure || !person.list.length)) return { kind: 'paysupplier', suppliers: s.list, paise, method }
  }
  if (!ask && !has(/मिले|दिए|दिये|चुका/)) { const job = jobIn(text, data.services ?? [], data.customers); if (job) return { kind: 'job', ...job } }

  if (!paise && sure && has(/क्या[- ]?क्या|आखिरी|आखरी|पिछल|कब |लेन ?-?देन|पूरा हिसाब|पिछला|(कितना|क्या) (लिया|ले गया|ले गए)|kya kya/)) return { kind: 'history', customers }

  if (!khata && !ask && has(/आया|आई( |$)|आए|आयी|खरीद|मंगाय|मंगवाय|aaya|aayi|kharid/) || (has(/(माल|स्टॉक|स्टाक|stock).*(चढा|जोड|डाल)/) && !khata && !ask)) {
    const l = without(STOCKED)
    // "700 का", "2000 में": the price of all of it, when a weight was said too.
    const money = l.findIndex((x, i) => x.num !== undefined && (RUPEE.test(l[i + 1]?.word ?? '') || (/^(का|की|के|में|मे|ka|ki|me)$/.test(l[i + 1]?.word ?? '') && l.some((y, j) => j !== i && y.num !== undefined))))
    const each = money >= 0 && l.slice(money + 2, money + 4).some((x) => x.word && (isUnit(x.word) || isWord(x, PRICE) || /^(प्रति|हर)$/.test(x.word)))
    const price = money >= 0 ? Math.round(l[money].num! * 100) : undefined
    const r = itemsIn(l.filter((x, i) => !(money >= 0 && i >= money && i <= money + 1) && !(each && i > money && i <= money + 3) && !isWord(x, PRICE)), data.products, learned)
    if (r?.counted && (r.sure || r.measured) && !(sure && said.mark === 'ने')) return { kind: 'instock', items: r.items, ...(price ? (each ? { ratePaise: price } : { paise: price }) : {}) }
  }
  if (!khata && has(/(कितने|कितना|kitne|kitna) ?(की|का|के|में|पैसे|रुपये|रुपए|हुआ|हुए|होगा|होंगे|लगेंगे|ki|ka|ke|paise|hua)|क्या (भाव|दाम) (हुआ|होगा)|(रुपये|रुपए).*(कितनी|कितना|कितने).*(आएगी|आएगा|आएंगे|आती|आता|मिलेगी|मिलेगा|होगी)/)) {
    const r = item(PRICE, set('पैसे रुपये रुपए हुए हुआ होगा होंगे लगेंगे आएगी आएगा आएंगे आती आता मिलेगी मिलेगा होगी कुल paise hua hue'))
    if (r?.counted && r.sure) return { kind: 'quote', items: r.items }
  }

  if (!ask) { const goods = goodsIn(text, data, customers, sure, said.mark, method); if (goods) return goods }

  // Which way the money went: "को … दिए" is given, "ने … दिए" and "से … मिले" is received.
  if (paise && !ask) {
    const back = has(/वापस|लौटा|जमा|चुका|मिले|मिला|वसूल|(ने .*भेज)|vapas|wapas|jama|mile/)
    const gave = has(/दिए|दिये|दिया|दे दि|diye|diya|de di/)
    const took = has(/लिए|लिये|लिया|ले गया|ले गई|liye|liya/)
    const way = said.mark === 'को' && (gave || has(/दो$|उधार|udhar|लौटा/)) ? 'credit' : said.mark === 'ने' && took && !back ? 'credit' : said.mark === 'से' && (took || back || has(/आए|आये|aaye/)) ? 'payment' : back || gave || has(/ आए|आये|aaye/) ? 'payment' : khata || has(/लिख|चढा|के नाम|likh|chadh/) ? 'credit' : undefined
    if (way && customers.length) return { kind: way, customers, paise, method }
    // Nobody of that name yet: the name is kept, and the customer is chosen or added.
    if (way && said.name && (khata || spokenRs) && !item()?.sure) return { kind: way, customers: [], paise, method, name: said.name }
  }

  if (ask && has(/गल्ल|कैश|नकद|cash|galla/) && !customers.length) return { kind: 'cash' }
  if (!sure && has(/(सबसे|किस|कौन|kis|kaun).*(उधार|बाकी|लेने|लेना|देना|udhar|baki)/)) return { kind: 'topdues' }
  if (has(/(सबसे|ज्यादा).*(बिक|चलता|चलती)|(क्या|कौन).*(बिकता|बिक रहा)/)) return { kind: 'best' }
  if (ask && !sure && has(/कुल.*(उधार|बाकी)|सब.*(उधार|बाकी)|लेना/)) return { kind: 'dues' }
  // The phone holds only the last weeks, so older days are looked up in the reports.
  if (!sure && has(/बिक्री|कमाई|मुनाफ|खर्च|उधार|bikri|kamai/) && has(/पिछल\S* (महीन|माह)|तारीख|साल|नरसों|tarikh|pichl\S* mahin/)) return { kind: 'open', screen: 'reports' }
  const period: Period | undefined = has(/परसों|parso/) ? 'daybefore' : has(/कल |yesterday|kal /) ? 'yesterday' : has(/हफ्त|सप्ताह|week|hafte/) ? 'week' : has(/महीन|माह |month|mahine/) ? 'month' : has(/आज|aaj|today/) ? 'today' : undefined
  if (!sure && (period || ask)) {
    const what = has(/मुनाफ|कमाई|कमाया|profit|kamai/) ? 'profit' : has(/खर्च|kharch/) ? 'expense' : has(/उधार|udhar/) ? 'credit' : has(/बिक्री|बिका|बेचा|bikri|हिसाब/) ? 'sales' : has(/(पैसे|रुपये|रुपए|paise).*(आए|आये|मिले|aaye|mile)/) ? 'received' : undefined
    if (what && (period || what !== 'credit')) return { kind: 'period', period: period ?? 'today', what }
  }
  if (ask && customers.length && (sure || !item()?.sure) && has(/बाकी|उधार|खाता|खाते|हिसाब|देना|लेना|baki|udhar|hisab/)) return { kind: 'balance', customers }
  if (has(/कम (माल|स्टॉक|सामान)|(माल|स्टॉक|सामान).*(कम|खत्म)|मंगान|मंगवान|(क्या|कौन).*खत्म/)) return { kind: 'lowstock' }

  // "चीनी दिखाओ" opens the family; "नया साबुन जोड़ो" starts a new one in it.
  const fresh = has(/नया|नयी|नई|naya/) && has(/जोड|डाल|बना|jod/)
  const goods = item(PRICE, STOCKED, SELL)
  if (data.groups && (fresh || (has(/दिखा|dikha/) && !ask))) {
    const group = findIn(data.groups, text, groupFields)[0]
    if (fresh && group && !has(/नया (सामान|आइटम|ग्राहक)/)) return { kind: 'library', q: '', add: true, group }
    if (!fresh && (goods?.sure || (group && !SCREENS.some(([re]) => has(re))))) return { kind: 'library', q: text }
  }
  const found = goods?.items.flatMap((i) => i.matches) ?? []
  const named = !!found.length && (goods!.sure || goods!.measured || goods!.items.every((i) => i.matches.length <= 3))
  if (ask && found.length && (goods!.sure || (named && !SCREENS.some(([re]) => has(re))))) return { kind: 'stock', products: [...new Set(found)] }
  if (named && (goods!.counted || has(/जोड|बेच|bech|jod/)) && !has(/नया/)) return { kind: 'sale', text }
  if (customers.length && sure && !has(/नया/)) return { kind: 'balance', customers }
  for (const [re, screen] of SCREENS) if (has(re)) return { kind: 'open', screen }
  if (named) return { kind: 'stock', products: [...new Set(found)] }
  if (customers.length && !has(/नया/)) return { kind: 'balance', customers }
  return { kind: 'unknown' }
}

/** Goods on someone's account: "महिपाल के खाते में 5 किलो चीनी जोड़ो", "महिपाल ने 5 किलो चीनी ली, 100 रुपये दिए". */
function goodsIn(text: string, data: VoiceData, everyone: Customer[], sure: boolean, mark: string, method: 'cash' | 'upi'): Extract<Ask, { kind: 'goods' }> | undefined {
  const X = flat(text)
  const all = split(text)
  const w = all.map((x) => x.word ?? '')
  const khata = w.some((x) => KHATA.has(x) || UDHAR.has(x))
  const gave = mark === 'को' && sure && all.some((x, i) => x.num !== undefined && isUnit(all[i + 1]?.word)) && /(^| )(दी|दिया|दिए|दे|di|diya|de)( |$)/.test(X)
  const left = /(^| )(ले (गया|ले|गए|गई)|le (gaya|gayi))( |$)/.test(X) && findIn(everyone, text, customerFields).length > 0
  const took = gave || left || mark === 'ने' && sure && /(^| )(ली|लिया|लिए|लिये|ले गया|ले गए|ले गई|li|liya|le gaya)( |$)/.test(X)
  if (!khata && !took) return
  if (/वापस|लौटा|wapas|vapas/.test(X)) return
  // "… 100 रुपये दिए": paid at once, and not a part of the goods.
  let paidPaise: number | undefined
  const units = all.some((x, i) => x.num !== undefined && isUnit(all[i + 1]?.word))
  if (units) {
    const i = all.findIndex((x, n) => x.num !== undefined && !isUnit(all[n + 1]?.word) && all.slice(n + 1, n + 5).some((y) => /^(दिए|दिये|दिया|जमा|नकद|नगद|diye|diya|jama|cash)$/.test(y.word ?? '')))
    if (i >= 0) { paidPaise = Math.round(all[i].num! * 100); all.splice(i, RUPEE.test(all[i + 1]?.word ?? '') ? 2 : 1); w.length = 0; w.push(...all.map((x) => x.word ?? '')) }
  } else if (/जमा|jama/.test(X)) return

  // The name stands before "के खाते", or before "को" / "ने".
  const first = (ok: (x: string, i: number) => boolean) => w.findIndex((x, i) => i > 0 && ok(x, i))
  const owner = first((x, i) => /^(के|का|की|ke|ka|ki)$/.test(x) && KHATA.has(w[i + 1] ?? ''))
  const given = first((x) => /^(को|ने|ko|ne)$/.test(x))
  const word = first((x) => KHATA.has(x) || UDHAR.has(x))
  if (word < 0 && !took) return
  const at = owner > 0 ? owner : given > 0 ? given : word > 0 ? word : all.length
  const plain = (x: Tok) => x.num === undefined && x.word !== '|' && !isUnit(x.word) && !RUPEE.test(x.word!) && !UDHAR.has(x.word!) && !KHATA.has(x.word!)
  let from = at === all.length ? 0 : at
  while (from > 0 && plain(all[from - 1])) from--
  let to = at === all.length ? 0 : at
  const spoken = say(all.slice(from, to))
  let who = findIn(data.customers, spoken, customerFields)
  const known = data.customers.find((c) => c.uuid === data.learned?.[`c:${soundKey(spoken)}`])
  if (!who.length) {
    // "महिपाल 5 किलो चीनी उधार": the name comes first of all.
    let n = 0
    while (n < at && plain(all[n])) n++
    const start = n ? findIn(data.customers, say(all.slice(0, n)), customerFields) : []
    // The last word before "के" is the name's, even when it was not heard quite right.
    const last = to > from ? near(data.customers, all[to - 1].word!, customerFields) : []
    if (start.length) { who = start; from = 0; to = n }
    else if (known) who = [known]
    else if (last.length) { who = last; if (from > 0) from = to - 1 }
    else if (from > 0) from = to > from + 1 ? to - 1 : to // goods came first: only the word next to "के" can be a name
  } else if (from > 0) { let n = to; while (n > from && findIn(who, all[n - 1].word!, customerFields).length) n--; from = n < to ? n : from } // only the words of the name go, the goods before it stay
  const r = itemsIn([...all.slice(0, from), ...all.slice(to)], data.products, data.learned)
  if (!r) return
  if (!r.measured) {
    if (r.money && /मिले|मिला|दिए|दिये|दिया|चुका|आए|mile|diye|diya/.test(X)) return
    if (!r.counted && !/जोड|लिख|डाल|चढा|ऐड|एड|दे|ली|jod|likh|add|da+l|chad/.test(X)) return
    // "200 पुराना लिखो" is money; only an item's real name turns it into goods.
    if (!r.sure) return
  }
  const name = say(all.slice(from, to))
  return { kind: 'goods', customers: who, items: r.items, method, ...(who.length || !name ? {} : { name }), ...(paidPaise ? { paidPaise } : {}) }
}

/** Items alone, for a bill or to add to what is on the screen: "2 किलो चीनी और 1 किलो चावल". */
export const goodsOf = (text: string, products: Product[], learned?: Learned) => {
  const r = itemsIn(split(text).filter((x) => x.num !== undefined || !(isWord(x, SELL) || isWord(x, QUESTION))), products, learned)
  return r && (r.sure || r.measured || r.items.some((i) => i.matches.length)) ? r.items : []
}

/** What the last sentences were about, so that "उसने", "उसके खाते में" and "उसका भाव" find their person or item. */
export type Memory = { customer?: string; product?: string }
export function recall(text: string, m: Memory) {
  const word = /(^|\s)(उस|इस|us|is)(ने|को|का|की|के|से|ne|ko|ka|ki|ke|se)(?=\s|$)|(^|\s)(उसे|इसे|use)(?=\s|$)/i
  const hit = text.normalize('NFC').match(word)
  if (!hit) return text
  const thing = /भाव|दाम|रेट|कीमत|स्टॉक|कितना बचा|कितनी बची/.test(text)
  const name = thing ? m.product ?? m.customer : m.customer ?? m.product
  return name ? text.normalize('NFC').replace(word, `${hit[1] ?? hit[4] ?? ''}${name} ${hit[3] ?? 'को'}`) : text
}
const short = (text: string) => flat(text).split(' ').length <= 4 && !/\d/.test(flat(text))
export const isYes = (text: string) => short(text) && /^(हां|हाँ|हा|जी|ठीक|सही|पक्का|ओके|ok|okay|yes|haan|han|ha|सेव|लिख दो|कर दो)( |$)/.test(flat(text)) && !/नही|मत/.test(text)
export const isNo = (text: string) => short(text) && /^(नही|नहीं|ना|मत|रहने|छोड|कैंसिल|गलत|cancel|no|nahi|nahin)/.test(flat(text))
/** "नहीं 3 किलो", "300 कर दो": only a number, meant for what is on the screen. */
export function onlyNumber(text: string): { num: number; unit: boolean; spoken: string } | undefined {
  const l = tokens(withoutDo(text)).filter((x) => x.num !== undefined || !(isWord(x, EMPTY_WORDS) || /^(नहीं|नही|ना|बल्कि|सिर्फ|केवल|nahi|sirf|रुपये|रुपए|रुपया|rupaye)$/.test(x.word!)))
  const nums = l.filter((x) => x.num !== undefined)
  return nums.length && l.every((x) => x.num !== undefined || isUnit(x.word)) ? { num: nums[0].num!, unit: l.some((x) => isUnit(x.word)), spoken: say(l) } : undefined
}

/** The phone offers several hearings of one sentence. The one that names a real customer or item wins; between equals, the phone's own first. */
export function bestHearing(texts: string[], data: VoiceData, m: Memory = {}) {
  const worth = (a: Ask) => {
    if (a.kind === 'unknown') return 0
    if (a.kind === 'open' || a.kind === 'library' || a.kind === 'help') return 2
    if (a.kind === 'credit' || a.kind === 'payment') return a.customers.length === 1 ? 9 : a.customers.length ? 8 : 4
    if (a.kind === 'goods') return 3 + (a.customers.length === 1 ? 3 : a.customers.length ? 2 : 0) + 3 * (a.items.filter((i) => i.matches.length && spokenQty(i.spoken, i.matches[0]) !== undefined).length / a.items.length)
    if (a.kind === 'instock' || a.kind === 'quote') return a.items.every((i) => i.matches.length) ? 6 : 3
    return 5
  }
  return texts.map((text) => { const full = recall(text, m); const ask = understand(full, data); return { text: full, ask, n: worth(ask) } }).reduce((a, b) => (b.n > a.n ? b : a))
}
