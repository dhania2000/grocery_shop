// Turns database/catalog/*.txt (written by hand, easy to extend) into lib/server/library-seed.json and docs/CATALOG_REPORT.md.
// `node scripts/catalog.mjs` writes both; `--check` only checks. Safe to run again: the same text always gives the same ids.
//
//   # code|हिंदी|English|sizes          a category ("?" after the code = switched off until a shop asks for it)
//   code|हिंदी|English|aliases|sizes|type;type;…    a parent; type = हिंदी=English[=aliases][@sizes]
//   + code,code:type                    things from other categories that this one shows as well
//   code!                               a brand's own product: its packet is photographed by the shop, never drawn
//   ^old/id                             keeps the id this entry had in the first library, so shops' links stay whole
//   sizes: g|m|n then numbers (0 = loose), n = pieces in the pack, p = one piece
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIR = path.join(root, 'database/catalog')
export const SEED = path.join(root, 'lib/server/library-seed.json')
const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const list = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean)
const uniq = (a, not) => [...new Set(a)].filter((x) => !not.includes(x))

export function readCatalog() {
  const errors = []
  const categories = []
  const parents = []
  let cat
  for (const f of readdirSync(DIR).filter((x) => /^\d.*\.txt$/.test(x)).sort()) for (const [n, raw] of readFileSync(path.join(DIR, f), 'utf8').split(/\r?\n/).entries()) {
    const line = raw.trim()
    const bad = (why) => errors.push(`${f}:${n + 1} ${why}: ${line.slice(0, 60)}`)
    if (!line) continue
    if (line.startsWith('# ')) {
      const [c, hi, en, sizes] = line.slice(2).split('|')
      cat = { code: c.replace('?', ''), hi, en, ...(c.endsWith('?') ? { optional: true } : {}), sizes, also: [] }
      categories.push(cat)
    } else if (line.startsWith('+ ')) cat.also.push(...list(line.slice(2)))
    else {
      const p = line.split('|')
      if (p.length !== 6) { bad(`${p.length} parts, not 6`); continue }
      const [name, old] = p[0].split('^')
      const code = name.replace('!', '')
      const brand = name.endsWith('!')
      const size = p[4] || cat.sizes
      const photo = (name) => { const url = `/products/${cat.code}/${name}.webp`; return existsSync(path.join(root, 'public', url)) ? url : undefined }
      const types = (p[5] ? p[5].split(';') : [`${p[1]}=${p[2]}`]).map((t) => {
        const m = /^([^=^@]+)=([^=^@]+)(?:=([^^@]*))?((?:[\^@][^\^@]+)*)$/.exec(t)
        if (!m) { bad(`cannot read type "${t}"`); return null }
        const extra = (c) => (m[4].match(new RegExp(`[${c}]([^\\^@]+)`)) ?? [])[1]
        const was = extra('\\^')
        const tc = slug(m[2])
        const image = photo(`${code}--${tc}`)
        return { id: was ?? `${code}/${tc}`, code: tc, hi: m[1].trim(), en: m[2].trim(), aliases: uniq(list(m[3]), [m[1], m[2]]), ...(extra('@') && extra('@') !== size ? { sizes: extra('@') } : {}), ...(image ? { image } : {}) }
      }).filter(Boolean)
      const image = photo(code)
      parents.push({ id: old ?? code, code, hi: p[1], en: p[2], category: cat.hi, aliases: uniq(list(p[3]), [p[1], p[2]]), sizes: size, ...(brand ? { brand } : {}), ...(image ? { image } : {}), types })
    }
  }
  const byCode = new Map(parents.map((p) => [p.code, p]))
  /** "rice" or "rice:regular-rice" → the entry's id; a parent of its own when only the parent is named. */
  const find = (ref, where) => {
    const [c, t] = ref.split(':')
    const p = byCode.get(c)
    const type = t && p?.types.find((x) => x.code === t || x.id === `${c}/${t}`)
    if (!p || (t && !type)) { errors.push(`${where}: "${ref}" is not in the catalog`); return null }
    return t ? type.id : p.id
  }
  for (const c of categories) { delete c.sizes; c.also = [...new Set(c.also)].map((r) => find(r, c.code)).filter(Boolean) }
  const packs = []
  for (const raw of readFileSync(path.join(DIR, 'packs.txt'), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#'))) {
    const [code, hi, en, first, from, items] = raw.split('|')
    const base = from ? packs.find((p) => p.code === from) : null
    if (from && !base) errors.push(`packs: ${code} starts from unknown ${from}`)
    packs.push({ code, hi, en, first, items: [...new Set([...(base?.items ?? []), ...list(items).map((r) => find(r, `pack ${code}`)).filter(Boolean)])] })
  }

  // Quality checks: whatever would confuse a shopkeeper or break a link stops the build.
  const twice = (a) => a.filter((x, i) => a.indexOf(x) !== i)
  for (const x of twice(parents.map((p) => p.code))) errors.push(`parent code twice: ${x}`)
  for (const x of twice(parents.map((p) => p.hi))) errors.push(`parent name twice: ${x}`)
  for (const x of twice([...parents.map((p) => p.id), ...parents.flatMap((p) => p.types.map((t) => t.id))])) errors.push(`id twice: ${x}`)
  const at = new Map()
  for (const p of parents) for (const t of p.types) { if (at.has(t.hi)) errors.push(`type name twice: ${t.hi} (${at.get(t.hi)}, ${p.code})`); at.set(t.hi, p.code) }
  for (const p of parents) for (const a of p.aliases) if (parents.some((o) => o !== p && (o.hi === a || o.en.toLowerCase() === a.toLowerCase()))) errors.push(`alias "${a}" of ${p.code} is the name of another parent`)
  for (const x of [...parents, ...parents.flatMap((p) => p.types)]) {
    if (!/[\u0900-\u097f]/.test(x.hi)) errors.push(`no Hindi name: ${x.id}`)
    if (!/^[\x20-\x7e]+$/.test(x.en)) errors.push(`English name not plain: ${x.id} ${x.en}`)
    if (/जैसा|जैसी/.test(x.hi)) errors.push(`vague name: ${x.hi}`)
    if (x.sizes && !/^(p|[gmn]( \d+(\.\d+)?)+)$/.test(x.sizes)) errors.push(`sizes: ${x.id} "${x.sizes}"`)
  }
  return { seed: { categories, parents, packs }, errors }
}
const count = (s) => (s === 'p' ? 1 : s.split(' ').length - 1)

/** Real numbers only, counted from the lists themselves. */
export function report(seed) {
  const { categories, parents, packs } = seed
  const types = parents.flatMap((p) => p.types)
  const variants = parents.reduce((n, p) => n + p.types.reduce((m, t) => m + count(t.sizes ?? p.sizes), 0), 0)
  const photo = (l) => l.filter((x) => x.image && existsSync(path.join(root, 'public', x.image))).length
  const broken = [...parents, ...types].filter((x) => x.image && !existsSync(path.join(root, 'public', x.image)))
  // A type that is the only one of its parent uses the parent's photo.
  const looks = parents.filter((p) => p.types.length > 1).flatMap((p) => p.types)
  const brands = parents.filter((p) => p.brand)
  const drawn = parents.filter((p) => !p.brand)
  const row = (c) => { const ps = parents.filter((p) => p.category === c.hi); return `| ${c.hi}${c.optional ? ' (off until asked)' : ''} | ${c.en} | ${ps.length}${c.also.length ? ` + ${c.also.length} shared` : ''} | ${ps.reduce((n, p) => n + p.types.length, 0)} | ${ps.reduce((n, p) => n + p.types.reduce((m, t) => m + count(t.sizes ?? p.sizes), 0), 0)} |` }
  return `# Catalog report

Written by \`node scripts/catalog.mjs\` from \`database/catalog/*.txt\`. The numbers are counted, not typed.

| | Count | Target |
|---|---|---|
| Categories | ${categories.length} | 40+ |
| Parent products | ${parents.length} | 500+ |
| Product types | ${types.length} | 1,500+ |
| Variant templates | ${variants} | 3,000+ |
| Starter packs | ${packs.length} | 10 |
| Parents with a photo of their own | ${photo(parents)} of ${parents.length} | all |
| Types with a photo of their own | ${photo(looks)} of ${looks.length} | every one that looks different |
| Broken photo links | ${broken.length} | 0 |

**Photos: ${drawn.length + looks.length - photo(drawn) - photo(looks)} are pending.** No new photo was generated; see IMAGE_MANIFEST.md. The shop photographs ${brands.length} branded products itself (${brands.map((p) => p.en).join(', ')}).

Checked by the script on every run: names in Hindi and English, no parent or type name used twice, no id used twice, no alias that is another parent's name, sizes that can be read, starter packs and shared shelves that point at real entries.

| Category | English | Parents | Types | Variants |
|---|---|---|---|---|
${categories.map(row).join('\n')}

| Starter pack | English | Items |
|---|---|---|
${packs.map((p) => `| ${p.hi} | ${p.en} | ${p.items.length} |`).join('\n')}
`
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { seed, errors } = readCatalog()
  for (const e of errors) console.error(e)
  if (errors.length) { console.error(`${errors.length} problems, nothing written`); process.exit(1) }
  const lines = (a) => `[\n${a.map((x) => JSON.stringify(x)).join(',\n')}\n]`
  const text = `{"categories": ${lines(seed.categories)},\n"packs": ${lines(seed.packs)},\n"parents": ${lines(seed.parents)}}\n`
  if (process.argv.includes('--check')) { if (readFileSync(SEED, 'utf8') !== text) { console.error('library-seed.json is older than database/catalog: run node scripts/catalog.mjs'); process.exit(1) } }
  else { writeFileSync(SEED, text); writeFileSync(path.join(root, 'docs/CATALOG_REPORT.md'), report(seed)) }
  console.log(report(seed).split('\n').slice(5, 14).join('\n'))
}
