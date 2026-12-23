// Photos of the shared product library: what is needed, making them in batches, checking them, and putting them in the app.
//
//   node scripts/product-images.mjs list                       writes docs/IMAGE_MANIFEST.json and .md (free)
//   node scripts/product-images.mjs estimate [--parents]       how many are left and what they would cost (free)
//   node scripts/product-images.mjs generate --limit 20 --max-cost 1 --yes [--parents] [--model …] [--quality …] [--price …]
//                                                              PAID. Needs IMAGE_API_KEY of the owner's own account. Stops by itself at --max-cost.
//   node scripts/product-images.mjs import <folder>            takes photos made or taken any other way, named <code>.png/.jpg/.webp
//   node scripts/product-images.mjs review                     writes product-images/review.html to look at them
//   node scripts/product-images.mjs approve <code…|--all>  |  reject <code…>  |  redo <code…>
//   node scripts/product-images.mjs publish                    approved ones → public/products in 512, 256 and 128 px WebP, then the catalog
//   node scripts/product-images.mjs check                      broken files, missing sizes, the same photo used twice
//
// Work files (1024 px masters and state.json) stay in product-images/, outside git. Stopping half way loses nothing: every photo is written down as soon as it is there.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readCatalog, report, root, SEED } from './catalog.mjs'

export const TEMPLATE = 'Premium photorealistic Indian grocery product catalog photography of [PRODUCT NAME]. Show the exact product in its natural recognizable form, accurate color, accurate texture, centered composition, clean pure white studio background, soft professional lighting, subtle natural shadow, consistent camera angle, square 1:1 composition, sharp product details, commercial e-commerce photography, no text overlay, no watermark, no fake brand logo, no unrelated objects. The image must remain recognizable at small mobile thumbnail sizes.'
const WORK = path.join(root, 'product-images')
const STATE = path.join(WORK, 'state.json')
const PUB = path.join(root, 'public')
const SIZES = [[512, ''], [256, '-256'], [128, '-128']]
const read = (f) => readFileSync(path.join(root, f), 'utf8').split(/\r?\n/)
const looks = () => new Map(read('database/catalog/looks.txt').filter((l) => l && !l.startsWith('#')).map((l) => l.split('|')))

/** One line for every parent, and for every type that is not simply the parent itself. */
export function wanted(seed) {
  const look = looks()
  const shelf = new Map(seed.categories.map((c) => [c.hi, c.code]))
  // A brand's packet is never drawn: the shop takes a photo of the real one.
  return seed.parents.filter((p) => !p.brand).flatMap((p) => {
    const cat = shelf.get(p.category)
    const base = (en) => (look.get(p.code) ?? look.get(`*${cat}`) ?? 'Show {x} as it is seen on the counter of an Indian shop, as one single item without any label or writing.').replaceAll('{x}', en)
    const row = (x, code, level) => ({ code, level, hi: x.hi, en: x.en, category: cat, target: `/products/${cat}/${code}.webp`, look: level === 'type' ? `${base(x.en)} This is the kind called "${x.en}"; show what makes it different from other kinds of ${p.en}.` : base(x.en) })
    return [row(p, p.code, 'parent'), ...(p.types.length > 1 ? p.types.map((t) => row(t, `${p.code}--${t.code}`, 'type')) : [])]
  })
}
export const promptOf = (x) => `${TEMPLATE.replace('[PRODUCT NAME]', x.en)} ${x.look}`

const load = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {})
const save = (s) => { mkdirSync(WORK, { recursive: true }); writeFileSync(`${STATE}.new`, JSON.stringify(s, null, 1)); renameSync(`${STATE}.new`, STATE) }
const published = (x) => existsSync(path.join(PUB, x.target))
const status = (x, s) => (published(x) && !['generated', 'rejected'].includes(s[x.code]?.status) ? 'approved' : s[x.code]?.status ?? 'pending')
export function totals(list, s = {}) {
  const n = { total: list.length, approved: 0, generated: 0, rejected: 0, failed: 0, pending: 0 }
  for (const x of list) n[status(x, s)]++
  return n
}
/** What goes into git: only what the repository itself can prove. The state of a half-done batch stays on the machine that runs it. */
export const manifest = (seed) => ({ template: TEMPLATE, items: wanted(seed).map((x) => ({ ...x, status: published(x) ? 'approved' : 'pending' })) })

const sharp = () => { try { return createRequire(createRequire(import.meta.url).resolve('next/package.json'))('sharp') } catch { throw new Error('sharp is missing. It comes with next as an optional part: pnpm install') } }
/** 8×8 brightness pattern: nearly equal for the same photo even after resizing. */
async function look64(file) {
  const px = await sharp()(file).resize(9, 8, { fit: 'fill' }).greyscale().raw().toBuffer()
  let h = ''
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) h += px[y * 9 + x] < px[y * 9 + x + 1] ? 1 : 0
  return h
}
const far = (a, b) => [...a].reduce((n, c, i) => n + (c !== b[i]), 0)

async function master(buf, x, s, how) {
  const m = await sharp()(buf).metadata()
  if (Math.min(m.width, m.height) < 300) throw new Error(`${x.code}: only ${m.width}×${m.height}`)
  mkdirSync(path.join(WORK, 'master'), { recursive: true })
  const file = path.join(WORK, 'master', `${x.code}.png`)
  const side = Math.min(1024, Math.max(m.width, m.height))
  await sharp()(buf).resize(side, side, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).png().toFile(file)
  s[x.code] = { status: 'generated', how, at: new Date().toISOString(), sha: createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16), look: await look64(file) }
  const same = Object.entries(s).find(([c, o]) => c !== x.code && o.look && o.status !== 'rejected' && far(o.look, s[x.code].look) <= 2)
  if (same) s[x.code].duplicateOf = same[0]
  save(s)
}

async function check(list) {
  const seen = new Map()
  const bad = []
  for (const x of list.filter(published)) for (const [w, end] of SIZES) {
    const f = path.join(PUB, x.target.replace('.webp', `${end}.webp`))
    if (!existsSync(f)) { bad.push(`${x.code}: ${w} px missing`); continue }
    try { const m = await sharp()(f).metadata(); if (m.width !== m.height || m.width > w) bad.push(`${x.code}: ${m.width}×${m.height}, not ${w}`) } catch { bad.push(`${x.code}: ${w} px file is broken`); continue }
    if (w === 512) { const sha = createHash('sha256').update(readFileSync(f)).digest('hex'); if (seen.has(sha)) bad.push(`${x.code}: the same photo as ${seen.get(sha)}`); seen.set(sha, x.code) }
  }
  return bad
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  const flag = (n, d) => { const i = rest.indexOf(`--${n}`); return i < 0 ? d : rest[i + 1] }
  const codes = rest.filter((x, i) => !x.startsWith('--') && !rest[i - 1]?.startsWith('--'))
  const { seed, errors } = readCatalog()
  if (errors.length) throw new Error('Fix the catalog first: node scripts/catalog.mjs')
  const all = wanted(seed)
  const list = rest.includes('--parents') ? all.filter((x) => x.level === 'parent') : all
  const s = load()
  const price = Number(flag('price', '0.015'))
  const show = () => console.log(Object.entries(totals(all, s)).map(([k, v]) => `${k} ${v}`).join(' · '))
  const mark = (st) => { for (const c of codes) { if (!s[c]) throw new Error(`${c}: no photo yet`); s[c].status = st } save(s); show() }

  if (cmd === 'list') {
    writeFileSync(path.join(root, 'docs/IMAGE_MANIFEST.json'), `{"template": ${JSON.stringify(TEMPLATE)},\n"items": [\n${manifest(seed).items.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`)
    writeFileSync(path.join(root, 'docs/IMAGE_MANIFEST.md'), summary(all))
    show()
  } else if (cmd === 'estimate') {
    const n = list.filter((x) => ['pending', 'failed', 'rejected'].includes(status(x, s))).length
    console.log(`${n} photos left × $${price} = about $${(n * price).toFixed(2)}, before tax and redone ones. Check the price on the provider's own page first and pass it with --price.`)
  } else if (cmd === 'generate') {
    const key = process.env.IMAGE_API_KEY
    const limit = Number(flag('limit', '0')); const max = Number(flag('max-cost', '0'))
    if (!rest.includes('--yes') || !limit || !max) throw new Error('This costs money. Give --limit, --max-cost (dollars) and --yes. See "estimate" first.')
    if (!key) throw new Error('Set IMAGE_API_KEY on this computer only. Never write it into a file of the project.')
    let spent = 0
    const todo = list.filter((x) => ['pending', 'failed'].includes(status(x, s))).slice(0, limit)
    for (const x of todo) {
      if (spent + price > max) { console.log('The cost limit is reached.'); break }
      try {
        const r = await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: flag('model', 'gpt-image-1-mini'), prompt: promptOf(x), size: '1024x1024', quality: flag('quality', 'medium'), n: 1 }) })
        const d = await r.json()
        if (!r.ok) { const e = new Error(d.error?.message ?? `HTTP ${r.status}`); e.stop = [401, 403, 429].includes(r.status); throw e }
        spent += price
        await master(Buffer.from(d.data[0].b64_json, 'base64'), x, s, flag('model', 'gpt-image-1-mini'))
        console.log(`${x.code} ✓`)
      } catch (e) { s[x.code] = { status: 'failed', error: String(e.message).slice(0, 200), at: new Date().toISOString() }; save(s); console.error(`${x.code}: ${e.message}`); if (e.stop) break }
    }
    console.log(`About $${spent.toFixed(2)} used. Now look at every one: review, then approve or reject.`); show()
  } else if (cmd === 'import') {
    if (!codes[0]) throw new Error('Which folder?')
    const by = new Map(all.map((x) => [x.code, x]))
    for (const f of readdirSync(codes[0]).filter((x) => /\.(png|jpe?g|webp)$/i.test(x))) {
      const x = by.get(f.replace(/\.\w+$/, ''))
      if (!x) { console.error(`${f}: no such code`); continue }
      try { await master(readFileSync(path.join(codes[0], f)), x, s, 'import') } catch (e) { console.error(e.message) }
    }
    show()
  } else if (cmd === 'review') {
    const rows = all.filter((x) => s[x.code]?.status === 'generated')
    const esc = (t) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
    mkdirSync(WORK, { recursive: true })
    writeFileSync(path.join(WORK, 'review.html'), `<!doctype html><meta charset="utf-8"><title>Photos to check</title><style>body{font:16px sans-serif;margin:16px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}label{border:1px solid #ccc;border-radius:12px;padding:8px}img{width:100%}img.s{width:64px;display:block}</style><p>Tick the ones that are wrong: another product, wrong colour, writing or a brand on it, or not to be recognised in the small picture.</p><main>${rows.map((x) => `<label><input type="checkbox" value="${x.code}"> ${esc(x.hi)}<br>${esc(x.en)}${s[x.code].duplicateOf ? `<br><b>looks like ${s[x.code].duplicateOf}</b>` : ''}<img src="master/${x.code}.png" loading="lazy"><img class="s" src="master/${x.code}.png" loading="lazy"></label>`).join('')}</main><pre id="o"></pre><script>const a=[...document.querySelectorAll('input')];const f=()=>{const b=a.filter(x=>x.checked).map(x=>x.value),g=a.filter(x=>!x.checked).map(x=>x.value);o.textContent=(b.length?'node scripts/product-images.mjs reject '+b.join(' ')+'\\n':'')+(g.length?'node scripts/product-images.mjs approve '+g.join(' '):'')};a.forEach(x=>x.onchange=f);f()</script>`)
    console.log(`${rows.length} photos in product-images/review.html`)
  } else if (cmd === 'approve') { if (rest.includes('--all')) codes.push(...all.filter((x) => s[x.code]?.status === 'generated').map((x) => x.code)); mark('approved') }
  else if (cmd === 'reject') mark('rejected')
  else if (cmd === 'redo') { for (const c of codes) delete s[c]; save(s); show() }
  else if (cmd === 'publish') {
    for (const x of all.filter((y) => s[y.code]?.status === 'approved' && existsSync(path.join(WORK, 'master', `${y.code}.png`)))) for (const [w, end] of SIZES) {
      const f = path.join(PUB, x.target.replace('.webp', `${end}.webp`))
      mkdirSync(path.dirname(f), { recursive: true })
      await sharp()(path.join(WORK, 'master', `${x.code}.png`)).resize(w, w, { withoutEnlargement: true }).webp({ quality: 80 }).toFile(f)
    }
    const next = readCatalog().seed
    const lines = (a) => `[\n${a.map((x) => JSON.stringify(x)).join(',\n')}\n]`
    writeFileSync(SEED, `{"categories": ${lines(next.categories)},\n"packs": ${lines(next.packs)},\n"parents": ${lines(next.parents)}}\n`)
    writeFileSync(path.join(root, 'docs/CATALOG_REPORT.md'), report(next))
    console.log('Published. Now: list, check, then commit and deploy.')
  } else if (cmd === 'check') { const bad = await check(all); for (const b of bad) console.error(b); console.log(bad.length ? `${bad.length} problems` : `${all.filter(published).length} photos, all fine`); if (bad.length) process.exitCode = 1 }
  else console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 13).join('\n'))
}
function summary(all) {
  const t = totals(all)
  const parents = all.filter((x) => x.level === 'parent')
  const cost = (n) => `$${(n * 0.005).toFixed(0)} to $${(n * 0.053).toFixed(0)}`
  return `# Photos of the product library

Written by \`node scripts/product-images.mjs list\`. Every line of IMAGE_MANIFEST.json has the code, the place in the app and what the photo must show; the full prompt is \`template\` with the name put in, followed by \`look\`.

| | Count |
|---|---|
| Photos needed | ${t.total} |
| of these, parent products | ${parents.length} |
| In the app and checked | ${t.approved} |
| Pending | ${t.pending} |

**The pending ones have not been made.** No image generator was available where this was built, and paid generation needs the owner's approval first. Until then the app shows the parent's photo marked "नमूना फोटो", or the first letter marked "फोटो बाकी". A shop's own photo always wins.

A type is listed only when its parent has more than one; sizes of the same thing share one photo.

## Making them

Any image tool will do. Either the owner's own API key with \`generate\`, or photos from anywhere else, named by code, with \`import\`. The steps are at the top of \`scripts/product-images.mjs\`: estimate → generate or import → review → approve or reject → publish → check.

Rough cost at $0.005 to $0.053 a photo (published third-party price lists, December 2026; check the provider's own page before paying): parents only ${cost(parents.filter((x) => !published(x)).length)}, everything ${cost(t.pending)}. Rejected ones cost again.

Branded packets are never generated: the shopkeeper photographs the real one.
`
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exitCode = 1 })
