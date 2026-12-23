import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { Product } from '@/lib/db'
import { buildView, chooseFirst, searchLibrary, variantName, type Library } from '@/lib/library'
import { marginPrice } from '@/lib/money'
import type { Me } from '@/lib/permissions'
import { findIn } from '@/lib/voice'
import { setup, type T } from './helpers'

let t: T
let lib: Library
let other: Me
const pull = async (me = t.owner) => (await import('@/lib/server/pull')).pull(me) as Promise<any>
const item = async (uuid: string, me = t.owner) => (await pull(me)).products.find((p: Product) => p.uuid === uuid) as Product | undefined
const packOf = (code: string) => {
  const p = lib.packs!.find((x) => x.code === code)!
  const want = new Set(p.items)
  const types = lib.groups.filter((g) => g.level === 'type')
  const firsts = new Set(lib.groups.filter((g) => want.has(g.uuid) && g.level === 'parent').map((g) => types.find((x) => x.parentUuid === g.uuid)!.uuid))
  return types.filter((g) => want.has(g.uuid) || firsts.has(g.uuid)).map((g) => chooseFirst(lib.variants.filter((v) => v.groupUuid === g.uuid), p.first)!)
}

beforeAll(async () => {
  t = await setup('setupshop')
  lib = await (await import('@/lib/server/library')).masterLibrary()
  const { openShop } = await import('@/lib/server/new-shop')
  const conn = await t.pool.getConnection()
  const { shopId, userId } = await openShop(conn, { shopName: 'दूसरी', name: 'ख', email: 'kha2@test.in', hash: 'x' })
  conn.release()
  other = { ...t.owner, id: userId, shopId }
  await t.ok('cash.open', { openingPaise: 1000000 })
}, 60000)
afterAll(() => t.pool.end())

describe('the catalog', () => {
  test('is as large as promised, with no name twice', () => {
    const parents = lib.groups.filter((g) => g.level === 'parent')
    const types = lib.groups.filter((g) => g.level === 'type')
    expect([lib.cats!.length >= 40, parents.length >= 500, types.length >= 1500, lib.variants.length >= 3000, lib.packs!.length]).toEqual([true, true, true, true, 10])
    for (const l of [parents, types]) expect(new Set(l.map((g) => g.nameHi)).size).toBe(l.length)
    const kids = new Set(types.map((g) => g.parentUuid))
    expect(parents.filter((p) => !kids.has(p.uuid))).toEqual([])
    const sized = new Set(lib.variants.map((v) => v.groupUuid))
    expect(types.filter((g) => !sized.has(g.uuid))).toEqual([])
  })
  test('things sold by the piece say so', () => {
    const names = (type: string) => { const g = lib.groups.find((x) => x.nameHi === type && x.level === 'type')!; return lib.variants.filter((v) => v.groupUuid === g.uuid).map((v) => variantName(g.nameHi, v)) }
    expect(names('छोटी माचिस')).toEqual(['छोटी माचिस', 'छोटी माचिस 10 पीस'])
    expect(names('साधारण सरसों का तेल')).toContain('सरसों का तेल 1 लीटर')
  })
  test('the tobacco shelf has what was asked for, found by everyday spellings, and no brand is to be drawn', async () => {
    const v = buildView(lib, [], [])
    expect(v.parents.filter((p) => p.category === 'तंबाकू').map((p) => p.nameHi)).toEqual(['सिगरेट', 'गणेश तंबाकू', 'दिलबाग', 'रजनीगंधा', 'तानसेन'])
    for (const [q, name] of [['cigrate', 'सिगरेट'], ['ganesh', 'गणेश तंबाकू'], ['dilbagh', 'दिलबाग'], ['rajnigandha', 'रजनीगंधा'], ['tansen', 'तानसेन']]) expect(searchLibrary(v, q, undefined, findIn).parents.map((g) => g.nameHi), q).toContain(name)
    const { wanted } = await import('../scripts/product-images.mjs')
    const { readCatalog } = await import('../scripts/catalog.mjs')
    const codes = (wanted(readCatalog().seed) as { code: string }[]).map((x) => x.code)
    expect(['cigarette', 'ganesh', 'dilbagh', 'rajnigandha', 'tansen'].filter((c) => codes.includes(c))).toEqual(['cigarette'])
  })
  test('has nothing that needs a prescription', () => {
    expect(lib.groups.filter((g) => /paracetamol|antibiotic|crocin|disprin|aspirin|ibuprofen|cough syrup|injection|tablet strip/i.test(`${g.nameEn} ${g.aliases.join(' ')}`)).map((g) => g.nameEn)).toEqual([])
  })
  test('eggs stay out of sight until the shop asks for them', () => {
    const eggs = lib.cats!.find((c) => c.optional)!
    expect(buildView(lib, [], []).parents.some((p) => p.category === eggs.hi)).toBe(false)
    expect(buildView(lib, [], [], [eggs.code]).parents.some((p) => p.category === eggs.hi)).toBe(true)
  })
  test('is found in Hindi, English and Hinglish, and fast enough to type in', () => {
    const v = buildView(lib, [], [])
    const find = (q: string) => searchLibrary(v, q, undefined, findIn).parents.slice(0, 5).map((g) => g.nameHi)
    for (const [q, name] of [['अरहर', 'अरहर दाल'], ['toor dal', 'अरहर दाल'], ['haldi', 'हल्दी पाउडर'], ['jeera', 'जीरा'], ['makhana', 'मखाना'], ['sarso ka tel', 'सरसों का तेल'], ['suji', 'सूजी']]) expect(find(q), q).toContain(name)
    find('क')
    const at = performance.now()
    for (const q of ['च', 'ची', 'चीन', 'चीनी']) find(q)
    expect((performance.now() - at) / 4).toBeLessThan(150)
  })
})

describe('setting up a shop in one go', () => {
  let added: string[]
  test('a starter pack brings names, photos and units, never a price or stock', async () => {
    const pack = packOf('village')
    expect(pack.length).toBeGreaterThan(40)
    const before = (await pull()).products.length
    const r = await t.ok('product.activate', { masters: pack.map((v) => v.uuid) })
    added = r.added
    expect(added.length + r.skipped).toBe(pack.length)
    const now = (await pull()).products as Product[]
    expect(now.length).toBe(before + added.length)
    for (const p of now.filter((x) => added.includes(x.uuid))) expect(p).toMatchObject({ pricePaise: 0, costPaise: 0, stock: 0, active: true, groupUuid: expect.any(String), masterUuid: expect.any(String) })
    expect((await t.ok('product.activate', { masters: pack.map((v) => v.uuid) })).added).toEqual([])
    expect((await pull(other)).products.some((p: Product) => added.includes(p.uuid))).toBe(false)
    expect(await t.sound()).toEqual([])
  })
  test('prices and stock are filled for many at once; stock only once', async () => {
    const all = (await pull()).products as Product[]
    const [loose, packet] = [all.find((p) => added.includes(p.uuid) && p.mode === 'weight')!, all.find((p) => added.includes(p.uuid) && p.mode === 'packed')!]
    await t.ok('product.fill', { rows: [{ uuid: loose.uuid, pricePaise: 4500, costPaise: 4000, stock: 25000 }, { uuid: packet.uuid, pricePaise: 1000, costPaise: 800, stock: 12 }] })
    expect(await item(loose.uuid)).toMatchObject({ pricePaise: 4500, costPaise: 4000, stock: 25000 })
    expect(await t.gl('1200')).toBe(4000 * 25 + 800 * 12)
    expect((await t.run('product.fill', { rows: [{ uuid: packet.uuid, pricePaise: 1100, stock: 5 }] })).ok).toBe(false)
    expect(await item(packet.uuid)).toMatchObject({ pricePaise: 1000, stock: 12 })
    for (const me of [other, await t.user('salesman')]) expect((await t.run('product.fill', { rows: [{ uuid: packet.uuid, pricePaise: 1, stock: 0 }] }, me)).ok).toBe(false)
    expect(await t.sound()).toEqual([])
  })
  test('a percentage gives a price people really pay', () => {
    expect([marginPrice(4000, 10), marginPrice(850, 10), marginPrice(10000, 12.5), marginPrice(0, 10)]).toEqual([4400, 950, 11300, 0])
  })
})

test('entries of an older list are put away, but what a shop sells stays in its place', async () => {
  const g = globalThis as any
  const p1 = (await t.pool.query(`INSERT INTO catalog_groups (uuid, level, category, name_hi, name_en, aliases, sell_mode, sort_order, seed_rev) VALUES (UUID(),'parent','पुराना','पुराना खाली','Old Empty','[]','packed',1,'old')`)) as any
  const p2 = (await t.pool.query(`INSERT INTO catalog_groups (uuid, level, category, name_hi, name_en, aliases, sell_mode, sort_order, seed_rev) VALUES (UUID(),'parent','पुराना','पुराना भरा','Old Used','[]','packed',2,'old')`)) as any
  const [{ uuid }] = await t.q('SELECT uuid FROM catalog_groups WHERE id=?', [p2[0].insertId])
  const id = (await t.ok('product.save', { nameHi: 'पुराना माल', mode: 'packed', pricePaise: 100, groupUuid: uuid })).id
  // The shop had given a type its own name while it still belonged to the family that is gone now.
  const [salt] = await t.q(`SELECT uuid FROM catalog_groups WHERE name_hi='काला नमक' AND level='type'`)
  await t.ok('group.save', { uuid: salt.uuid, level: 'type', parentUuid: uuid, nameHi: 'संचल' })
  await t.q(`UPDATE catalog_groups SET parent_id=? WHERE name_hi='संचल'`, [p1[0].insertId])
  await t.q(`UPDATE catalog_groups SET seed_rev='old' WHERE seed_rev IS NOT NULL`)
  g.adLibrary = undefined
  const now = await (await import('@/lib/server/library')).masterLibrary()
  expect([p1[0].insertId > 0, now.groups.some((x) => x.nameHi === 'पुराना खाली'), now.groups.some((x) => x.nameHi === 'पुराना भरा')]).toEqual([true, false, true])
  expect((await item(id))!.groupUuid).toBe(uuid)
  const mine = await pull()
  expect(buildView(now, mine.groups, mine.products).parents.flatMap((p) => p.types).some((x) => x.nameHi === 'संचल')).toBe(true)
  expect(now.groups.length).toBe(lib.groups.length + 1)
})
