const MAP: Record<string, string> = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ए: 'e', ऐ: 'e', ओ: 'o', औ: 'o', ऑ: 'o', क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'c', छ: 'c', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 's', ष: 's', स: 's', ह: 'h', ळ: 'l', 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'e', 'ो': 'o', 'ौ': 'o', 'ॉ': 'o', 'ं': 'n', 'ँ': 'n', 'ः': '', '्': '', '़': '',
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
}

/** One sound-based spelling for Hindi and English letters: चीनी, cheeni, chini and "Chinee" all meet. */
const heard = new Map<string, string>()
const boned = new Map<string, string>()
/** The same few thousand names are compared on every letter typed, so each is worked out once. */
const once = (m: Map<string, string>, k: string, f: (s: string) => string) => { let v = m.get(k); if (v === undefined) { if (m.size > 40000) m.clear(); m.set(k, (v = f(k))) } return v }
export const soundKey = (s: string) => once(heard, s, makeKey)
function makeKey(s: string) {
  // Hindi leaves a short "a" unwritten inside a word: चावल is cha-va-l.
  const spoken = s.normalize('NFD').toLowerCase().replace(/([क-हळ]़?)(?=[क-हळं])/g, '$1अ')
  const roman = [...spoken].map((c) => MAP[c] ?? c).join('')
  return roman.replace(/chh|ch/g, 'c').replace(/sh/g, 's').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k').replace(/ee|ea/g, 'i').replace(/oo/g, 'u').replace(/ai|ay/g, 'e').replace(/au/g, 'o')
    .replace(/(.)\1+/g, '$1').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
}
/** Consonants only: forgives the unwritten "a" of Hindi (चावल = chaval = chawal). */
const bones = (k: string) => once(boned, k, (x) => x.replace(/[aeiou]/g, '').replace(/(\D)\1+/g, '$1'))

export function scoreOf(query: string, fields: (string | undefined | null)[]) {
  const q = soundKey(query)
  if (!q) return 1
  let best = 0
  for (const f of fields) {
    if (!f) continue
    const k = soundKey(f)
    if (k === q) best = Math.max(best, 100)
    else if (k.startsWith(q)) best = Math.max(best, 80)
    else if (k.includes(` ${q}`)) best = Math.max(best, 70)
    else if (q.length >= 2 && k.includes(q)) best = Math.max(best, 50)
    else {
      const [bq, bk] = [bones(q), bones(k)]
      if (bq.length >= 2 && !/^\d+$/.test(q) && (bk === bq || bk.split(' ').includes(bq))) best = Math.max(best, 45)
      else if (bq.length >= 3 && bk.startsWith(bq)) best = Math.max(best, 40)
    }
  }
  return best
}
export function search<T>(list: T[], query: string, fields: (x: T) => (string | undefined | null)[]) {
  if (!query.trim()) return list
  return list.map((x) => ({ x, s: scoreOf(query, fields(x)) })).filter((r) => r.s > 0).sort((a, b) => b.s - a.s).map((r) => r.x)
}
export const productFields = (p: { nameHi: string; nameEn: string; aliases: string[]; brand?: string; family?: string[] }) => [p.nameHi, p.nameEn, p.brand, ...p.aliases, ...(p.family ?? [])]
export const customerFields = (c: { name: string; nickname?: string; mobile?: string; village?: string }) => [c.name, c.nickname, c.mobile, c.village]
