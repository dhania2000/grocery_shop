import type { Mode, Product } from './db'
import { scoreOf, search, soundKey } from './search'

/** Extra facts that tell one variant from another. Only the ones that matter are filled. */
export type Attrs = Partial<Record<'quality' | 'flavor' | 'packaging' | 'color' | 'material' | 'custom', string>>
export const ATTRS: [keyof Attrs, string, string][] = [
  ['quality', 'क्वालिटी', 'जैसे: अच्छी, साधारण'], ['flavor', 'स्वाद', 'जैसे: ऑरेंज, मसाला'], ['packaging', 'पैकिंग', 'जैसे: बोतल, डिब्बा'], ['color', 'रंग', 'जैसे: लाल'], ['material', 'किस चीज़ का', 'जैसे: स्टील'], ['custom', 'दूसरी पहचान', 'जैसे: बड़ा, 10 का पैक'],
]
export type Group = {
  uuid: string; parentUuid: string | null; level: 'parent' | 'type'; category: string; nameHi: string; nameEn?: string; roman?: string; aliases: string[]; description?: string; image?: string
  mode: Mode; sort: number; active: boolean
  /** Made by this shop. Everything else comes from the shared master library. */
  own?: boolean
}
export type MasterVariant = { uuid: string; groupUuid: string; mode: Mode; netQty?: number | null; netUnit?: string | null; brand?: string; attrs?: Attrs; image?: string }
/** A shelf of the shared list. also = things that live on another shelf and are shown here as well (सेंधा नमक under व्रत). */
export type Cat = { code: string; hi: string; en: string; optional?: boolean; also: string[] }
/** Ready-made choice for a kind of shop. first: which size is offered first. Items are parents or types. */
export type Pack = { code: string; hi: string; en: string; first: 'loose' | 'packed' | 'bulk'; items: string[] }
export type Library = { rev: string; groups: Group[]; variants: MasterVariant[]; /** Missing in a list fetched by an older app. */ cats?: Cat[]; packs?: Pack[] }

type Sized = { mode: Mode; netQty?: number | null; netUnit?: string | null; attrs?: Attrs; brand?: string }
const num = (n: number) => String(Math.round(n * 1000) / 1000)
export const netLabel = (q: number, unit?: string | null) => (unit === 'pc' ? `${num(q)} पीस` : q >= 1000 ? `${num(q / 1000)} ${unit === 'ml' ? 'लीटर' : 'किलो'}` : `${num(q)} ${unit === 'ml' ? 'मिली' : 'ग्राम'}`)
const extras = (v: Sized) => [v.attrs?.quality, v.attrs?.flavor, v.attrs?.color, v.attrs?.material, v.attrs?.custom, v.attrs?.packaging].filter(Boolean) as string[]
/** The big line on a variant's card: "500 ग्राम", "खुला". */
export const sizeLabel = (v: Sized) => (v.mode !== 'packed' ? 'खुला' : v.netQty ? netLabel(v.netQty, v.netUnit) : extras(v)[0] ?? '1 पीस')
export const smallLabel = (v: Sized) => [v.brand, ...extras(v).filter((x) => x !== sizeLabel(v))].filter(Boolean).join(' · ') || (v.mode === 'weight' ? 'तौलकर' : v.mode === 'volume' ? 'नापकर' : v.netQty ? 'पैकेट' : '')
/** Loose goods carry no brand and no size in their name. "साधारण" only sets a type apart from its neighbours; on a bill nobody says it. */
export const variantName = (type: string, v: Sized, group = type.replace(/^साधारण (?=\S)/, '')) => (v.mode !== 'packed' ? [group, ...extras(v)] : [v.brand, group, ...extras(v), v.netQty && !(v.netUnit === 'pc' && v.netQty === 1) ? netLabel(v.netQty, v.netUnit) : '']).filter(Boolean).join(' ')

export type TypeView = Group & { photo?: string; sample: boolean; products: Product[]; masters: { v: MasterVariant; product?: Product }[] }
export type ParentView = Group & { photo?: string; sample: boolean; types: TypeView[]; /** Sold directly, without a type. */ direct: Product[]; products: Product[] }
export type View = { parents: ParentView[]; ungrouped: Product[]; groups: Map<string, Group>; hidden: Group[] }

/** The size to offer first: loose goods for a small shop, the biggest for a wholesaler, else the packet nearest to what most people buy. */
export function chooseFirst(list: MasterVariant[], first: Pack['first']) {
  const packs = list.filter((v) => v.mode === 'packed').sort((a, b) => (a.netQty ?? 1) - (b.netQty ?? 1))
  const loose = list.find((v) => v.mode !== 'packed')
  if (first === 'bulk' && packs.length) return packs[packs.length - 1]
  if (first === 'loose' && loose) return loose
  const near = (v: MasterVariant) => Math.abs(Math.log((v.netQty ?? 1) / (v.netUnit === 'pc' ? 1 : 500)))
  return packs.length ? packs.reduce((a, b) => (near(b) < near(a) ? b : a)) : loose
}

/** The shop's own rows win over the shared ones with the same uuid. */
export function buildView(lib: Library | undefined, own: Group[], products: Product[], /** Codes of optional shelves this shop switched on. */ extra: string[] = []): View {
  const off = new Set((lib?.cats ?? []).filter((c) => c.optional && !extra.includes(c.code)).map((c) => c.hi))
  const groups = new Map<string, Group>()
  for (const g of lib?.groups ?? []) groups.set(g.uuid, g)
  for (const g of own) groups.set(g.uuid, g)
  const by = <T,>(list: T[], key: (x: T) => string | null | undefined) => { const m = new Map<string, T[]>(); for (const x of list) { const k = key(x); if (k) m.set(k, [...(m.get(k) ?? []), x]) } return m }
  const goods = by(products, (p) => (p.groupUuid && groups.has(p.groupUuid) ? p.groupUuid : null))
  const masters = by(lib?.variants ?? [], (v) => v.groupUuid)
  const kids = by([...groups.values()].filter((g) => g.level === 'type'), (g) => g.parentUuid)
  const picture = (g: Group, list: Product[], parent?: string) => { const real = g.image ?? list.find((p) => p.image)?.image; return { photo: real ?? parent, sample: !real } }
  const order = (a: Group, b: Group) => a.sort - b.sort || a.nameHi.localeCompare(b.nameHi, 'hi')
  const parents: ParentView[] = []
  const hidden: Group[] = []
  for (const g of [...groups.values()].filter((x) => x.level === 'parent').sort(order)) {
    const direct = goods.get(g.uuid) ?? []
    const all = [...direct, ...(kids.get(g.uuid) ?? []).flatMap((t) => goods.get(t.uuid) ?? [])]
    if (!g.active && !all.some((p) => p.active)) { hidden.push(g); continue }
    if (off.has(g.category) && !g.own && !all.length) continue
    const pic = picture(g, all)
    const types = (kids.get(g.uuid) ?? []).sort(order).flatMap((t): TypeView[] => {
      const mine = goods.get(t.uuid) ?? []
      if (!t.active && !mine.some((p) => p.active)) { hidden.push(t); return [] }
      return [{ ...t, category: g.category, ...picture(t, mine, pic.photo), products: mine, masters: (masters.get(t.uuid) ?? []).map((v) => ({ v, product: mine.find((p) => p.masterUuid === v.uuid) })) }]
    })
    parents.push({ ...g, ...pic, types, direct, products: all })
  }
  return { parents, ungrouped: products.filter((p) => !p.groupUuid || !groups.has(p.groupUuid)), groups, hidden }
}

/** What a card says about a thing, with a sign and words, never by colour alone. */
export type State = 'added' | 'empty' | 'master' | 'none'
export const stateOf = (products: Product[], inMaster: boolean): State => { const on = products.filter((p) => p.active); return on.length ? (on.some((p) => p.stock > 0) ? 'added' : 'empty') : inMaster ? 'master' : 'none' }

export const groupFields = (g: Pick<Group, 'nameHi' | 'nameEn' | 'roman' | 'aliases'>) => [g.nameHi, g.nameEn, g.roman, ...g.aliases]
/** Every name this item answers to, with its family's names, so that search and voice find it by any of them. */
export function familyNames(groupUuid: string | null | undefined, groups: Map<string, Group>) {
  const t = groupUuid ? groups.get(groupUuid) : undefined
  const p = t?.parentUuid ? groups.get(t.parentUuid) : undefined
  return [t, p].flatMap((g) => (g ? groupFields(g) : [])).filter(Boolean) as string[]
}

/** Things already in the shop or the library that sound the same as a new name. */
export function lookalikes(view: View, name: string, products: Product[]) {
  if (soundKey(name).length < 2) return { products: [], parents: [], types: [] }
  const near = (f: (string | undefined)[]) => scoreOf(name, f) >= 80
  return {
    products: products.filter((p) => near([p.nameHi, p.nameEn, ...p.aliases])).slice(0, 6),
    parents: view.parents.filter((g) => near(groupFields(g))).slice(0, 4),
    types: view.parents.flatMap((p) => p.types.filter((t) => near(groupFields(t))).map((t) => ({ t, p }))).slice(0, 6),
  }
}

export type Suggestion = { product: Product; options: { group: Group; parent: Group; score: number }[]; sure: boolean }
/** Where an item the shop already sells probably belongs. Only a suggestion: a person confirms every one. */
export function suggest(view: View, list = view.ungrouped): Suggestion[] {
  const all = view.parents.flatMap((p) => [{ group: p as Group, parent: p as Group }, ...p.types.map((t) => ({ group: t as Group, parent: p as Group }))])
  return list.map((product) => {
    const names = [product.nameHi, product.nameEn, ...product.aliases].filter(Boolean)
    const options = all.map((o) => {
      const s = Math.max(// The name on the item says more than its spoken aliases, which are often just "तेल".
        scoreOf(product.nameHi, groupFields(o.group)) + 5, ...names.map((n) => scoreOf(n, groupFields(o.group))), ...groupFields(o.group).map((n) => (n && soundKey(n).length > 2 && ` ${soundKey(product.nameHi)} `.includes(` ${soundKey(n)} `) ? 60 : 0)))
      return { ...o, score: s >= 65 || s === 60 ? s + (o.parent.category === product.category ? 10 : 0) : 0 }
    }).filter((o) => o.score > 0).sort((a, b) => b.score - a.score).slice(0, 4)
    // A bare family name ("साबुन") does not tell the type, so it goes to the family itself.
    return { product, options, sure: options.length > 0 && options[0].score >= 110 && (options.length === 1 || options[1].score < options[0].score) }
  })
}

const SHOW = /\s*(दिखाओ|दिखाइए|दिखाना|दिखा दो|खोलो|dikhao|kholo|चाहिए|दे दो)\s*/gi
export const cleanQuery = (q: string) => q.replace(/[।.?!]/g, ' ').replace(SHOW, ' ').replace(/\s+/g, ' ').trim()
/** "500 ग्राम", "एक किलो" → 500, 1000 in grams or ml; the number words are read by lib/voice. */
export type Found = { parents: ParentView[]; types: { t: TypeView; p: ParentView }[]; products: Product[]; masters: { v: MasterVariant; t: TypeView }[] }
export function searchLibrary(view: View, q: string, size?: number, find?: <T>(list: T[], text: string, fields: (x: T) => (string | undefined | null)[]) => T[]): Found {
  const text = cleanQuery(q)
  const types = view.parents.flatMap((p) => p.types.map((t) => ({ t, p })))
  const goods = [...view.parents.flatMap((p) => p.products), ...view.ungrouped]
  const own = (p: Product) => [p.nameHi, p.nameEn, p.brand, ...p.aliases]
  let found: Found = { parents: search(view.parents, text, groupFields), types: search(types, text, (x) => groupFields(x.t)), products: search(goods, text, own), masters: [] }
  // A whole sentence matches nothing letter by letter: look for the names inside it.
  if (find && !found.parents.length && !found.types.length && !found.products.length) found = { parents: find(view.parents, text, groupFields), types: find(types, text, (x) => groupFields(x.t)), products: find(goods, text, own), masters: [] }
  if (size) {
    // "चीनी का पैकेट" names the family, so another family's type with that word in it (कबाब चीनी) is not meant.
    const inside = found.types.filter((x) => found.parents.includes(x.p))
    if (inside.length) found = { ...found, types: inside }
    const near = found.types.length && !found.parents.length ? found.types : [...found.types, ...found.parents.flatMap((p) => p.types.map((t) => ({ t, p })))]
    const uniq = [...new Map(near.map((x) => [x.t.uuid, x.t])).values()]
    const mine = new Set([...uniq.flatMap((t) => t.products), ...found.parents.flatMap((p) => p.direct), ...found.products])
    found = { ...found, products: [...mine].filter((p) => p.mode === 'packed' && p.netQty === size), masters: uniq.flatMap((t) => t.masters.filter((m) => !m.product && m.v.mode === 'packed' && m.v.netQty === size).map((m) => ({ v: m.v, t }))) }
  }
  return found
}
