// Lists every photo the product library needs, and which ones really exist. Writes docs/IMAGE_MANIFEST.json and .md.
// `node scripts/image-manifest.mjs --use` also puts the photos found in public/products/library/ into the library list.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SEED = path.join(root, 'lib/server/library-seed.json')
const target = (code) => `/products/library/${code}.webp`
const there = (url) => !!url && existsSync(path.join(root, 'public', url))
const prompt = (en) => `Photorealistic product photo of ${en}, as sold in an Indian grocery shop. Square, 800 x 800, centred, whole subject visible, soft shadow, plain white or light neutral background. If packed: plain packaging without any brand name, logo or text. No watermark, no people, no price.`

export function manifest(seed) {
  return seed.flatMap((p) => [
    { code: p.code, level: 'parent', nameHi: p.hi, nameEn: p.en, image: p.image },
    ...p.types.map((t) => ({ code: `${p.code}-${t.code}`, level: 'type', nameHi: t.hi, nameEn: t.en, image: t.image, parent: p.hi })),
  ]).map(({ image, ...x }) => ({ ...x, target: image ?? target(x.code), status: there(image) ? 'ready' : 'pending', prompt: prompt(x.nameEn) }))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const seed = JSON.parse(readFileSync(SEED, 'utf8'))
  if (process.argv.includes('--use')) {
    for (const p of seed) {
      if (there(target(p.code))) p.image = target(p.code)
      for (const t of p.types) if (there(target(`${p.code}-${t.code}`))) t.image = target(`${p.code}-${t.code}`)
    }
    const line = (o) => `{${Object.entries(o).map(([k, v]) => `"${k}": ${Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(', ')}]` : JSON.stringify(v)}`).join(', ')}}`
    writeFileSync(SEED, `[\n${seed.map(({ types, ...p }) => ` ${line(p).slice(0, -1)}, "types": [\n${types.map((t) => `  ${line(t)}`).join(',\n')}\n ]}`).join(',\n')}\n]\n`)
  }
  const list = manifest(seed)
  const ready = list.filter((x) => x.status === 'ready')
  writeFileSync(path.join(root, 'docs/IMAGE_MANIFEST.json'), `${JSON.stringify(list, null, 1)}\n`)
  writeFileSync(path.join(root, 'docs/IMAGE_MANIFEST.md'), `# Photos of the product library

**${ready.length} of ${list.length} photos exist. ${list.length - ready.length} are pending.** No image generator is connected to this project, so none were generated.

Until a type has its own photo, the app shows its parent's photo, faded and marked "नमूना फोटो". Without any photo it shows the first letter and "फोटो बाकी". A shopkeeper can put a real photo on any parent, type or item inside the app; it is then used in that shop.

To add photos for every shop: save them under the target name (square, WebP, about 800 px, under 100 KB), run \`node scripts/image-manifest.mjs --use\`, commit and deploy. Prompts are in \`IMAGE_MANIFEST.json\`. For branded packets use only the shopkeeper's own or the company's authorised photo.

| Photo | English | Kind | File in public/ | Status |
|---|---|---|---|---|
${list.map((x) => `| ${x.parent ? `${x.parent} › ` : ''}${x.nameHi} | ${x.nameEn} | ${x.level} | \`${x.target}\` | ${x.status} |`).join('\n')}
`)
  console.log(`${ready.length} ready, ${list.length - ready.length} pending`)
}
