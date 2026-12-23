import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import mysql from 'mysql2/promise'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { Product } from '@/lib/db'
import { buildView, chooseFirst, familyNames, searchLibrary, stateOf, suggest, variantName, type Library } from '@/lib/library'
import type { Me } from '@/lib/permissions'
import { findIn, parseVoice, spokenSize } from '@/lib/voice'
import { understand } from '@/lib/voice-ask'
import { setup, type T } from './helpers'

let t: T
let lib: Library
let dir: string
let b: Me
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const pull = async (me = t.owner) => (await import('@/lib/server/pull')).pull(me) as Promise<any>
const group = (name: string, parent?: string): Library['groups'][number] => lib.groups.find((g) => g.nameHi === name && (!parent || g.parentUuid === group(parent).uuid))!
const master = (type: string, net: number | null) => lib.variants.find((v) => v.groupUuid === group(type).uuid && (v.netQty ?? null) === net)!
const view = async (me = t.owner) => { const p = await pull(me); return buildView(lib, p.groups, p.products) }
/** What the "add from the library" screen sends. */
const activate = async (type: string, net: number | null, price: number, cost: number, stock: number, me = t.owner) => {
  const v = master(type, net)
  return (await t.ok('product.save', { nameHi: variantName(type, v), mode: v.mode, pricePaise: price, costPaise: cost, openingStock: stock, category: group(type).category, groupUuid: v.groupUuid, masterUuid: v.uuid, netQty: v.netQty ?? null, netUnit: v.netUnit ?? null }, me)).id
}
const stock = async (id: string) => (await pull()).products.find((p: Product) => p.uuid === id).stock

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'ad-lib-'))
  process.env.STORAGE_DIR = dir
  t = await setup('library')
  const { masterLibrary } = await import('@/lib/server/library')
  lib = await masterLibrary()
  const { openShop } = await import('@/lib/server/new-shop')
  const conn = await t.pool.getConnection()
  const { shopId, userId } = await openShop(conn, { shopName: 'दूसरी', name: 'ख', email: 'kha@test.in', hash: 'x' })
  conn.release()
  b = { ...t.owner, id: userId, shopId }
  await t.ok('cash.open', { openingPaise: 100000 })
}, 60000)
afterAll(async () => { await t.pool.end(); await rm(dir, { recursive: true, force: true }) })

describe('1–2 the shared library', () => {
  test('the sugar family opens with every type asked for', async () => {
    const sugar = (await view()).parents.find((p) => p.nameHi === 'चीनी')!
    expect(sugar.types.map((x) => x.nameEn)).toEqual(['White Sugar', 'Fine Sugar', 'Coarse Sugar', 'Brown Sugar', 'Powdered Sugar', 'Bura Sugar'])
    expect(sugar.photo).toBe('/products/sugar/sugar.webp')
    expect(sugar.types.every((x) => x.sample && stateOf(x.products, x.masters.length > 0) === 'master')).toBe(true)
  })
  test('every parent stands on a shelf of the list, and nothing carries a price', async () => {
    const cats = lib.cats!.map((c) => c.hi)
    expect(new Set(lib.groups.map((g) => g.category))).toEqual(new Set(cats))
    const at = new Set(lib.groups.map((g) => g.uuid))
    for (const c of lib.cats!) expect(c.also.every((u) => at.has(u)), c.code).toBe(true)
    for (const p of lib.packs!) expect(p.items.length > 20 && p.items.every((u) => at.has(u)), p.code).toBe(true)
    expect(JSON.stringify(lib)).not.toMatch(/paise/i)
    expect(new Set([...lib.groups, ...lib.variants].map((x) => x.uuid)).size).toBe(lib.groups.length + lib.variants.length)
  })
})

test('the tables add themselves to a database made earlier, and nothing in it changes', async () => {
  const db = 'ad_test_library_old'
  const { readFile } = await import('node:fs/promises')
  const admin = await mysql.createConnection({ uri: process.env.TEST_DATABASE_URL, multipleStatements: true, charset: 'utf8mb4' })
  await admin.query(`DROP DATABASE IF EXISTS ${db}; CREATE DATABASE ${db} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE ${db}`)
  // As the owner did it: both files by hand in phpMyAdmin, so there is no list of applied files.
  await admin.query(await readFile('database/apni_dukaan.sql', 'utf8'))
  await admin.query(await readFile('database/migrations/002_business_engine.sql', 'utf8'))
  const cols = 'uuid, name_hi, selling_price_paise, purchase_price_paise, category_id, is_active, version'
  const before = (await admin.query(`SELECT ${cols} FROM products ORDER BY id`))[0]
  // Half of it is already there, as after a start that was cut off.
  await admin.query((await readFile('database/migrations/003_product_library.sql', 'utf8')).split('ALTER TABLE products')[0])
  const g = globalThis as any
  const keep = [g.adPool, g.adLibrary, process.env.DATABASE_URL]
  g.adPool = g.adLibrary = undefined
  process.env.DATABASE_URL = `${process.env.TEST_DATABASE_URL!.replace(/\/$/, '')}/${db}`
  try {
    const { libraryReady } = await import('@/lib/server/library')
    expect(await Promise.all([libraryReady(), libraryReady()])).toEqual([true, true])
    g.adLibrary = undefined
    expect(await libraryReady()).toBe(true)
  } finally {
    await g.adPool?.end();
    [g.adPool, g.adLibrary, process.env.DATABASE_URL] = keep
  }
  expect((await admin.query(`SELECT ${cols} FROM products ORDER BY id`))[0]).toEqual(before)
  expect(((await admin.query('SELECT COUNT(*) n FROM catalog_groups'))[0] as any)[0].n).toBe(lib.groups.length)
  expect(((await admin.query('SELECT COUNT(*) n FROM products WHERE group_id IS NOT NULL'))[0] as any)[0].n).toBe(0)
  const { migrate } = await import('../scripts/migrate.mjs')
  await migrate(`${process.env.TEST_DATABASE_URL!.replace(/\/$/, '')}/${db}`, () => {})
  await admin.query(`DROP DATABASE ${db}`)
  await admin.end()
})

let loose: string
let packet: string
describe('3–13 activating, making and selling', () => {
  test('a variant from the library needs only prices and stock; loose and packet are separate stock', async () => {
    loose = await activate('सफेद चीनी', null, 4500, 4000, 50000)
    packet = await activate('सफेद चीनी', 1000, 5200, 4600, 10)
    const p = await pull()
    expect(p.products.find((x: Product) => x.uuid === packet)).toMatchObject({ nameHi: 'सफेद चीनी 1 किलो', groupUuid: group('सफेद चीनी').uuid, masterUuid: master('सफेद चीनी', 1000).uuid, netQty: 1000, netUnit: 'g', mode: 'packed', stock: 10, pricePaise: 5200 })
    const type = (await view()).parents.find((x) => x.nameHi === 'चीनी')!.types[0]
    expect(type.masters.filter((m) => m.product).length).toBe(2)
    expect((await t.run('product.save', { nameHi: 'सफेद चीनी 1 किलो', mode: 'packed', pricePaise: 1 })).ok).toBe(false)
    expect((await t.run('product.save', { nameHi: 'गलत', mode: 'packed', pricePaise: 1, groupUuid: group('मोटी चीनी').uuid, masterUuid: master('सफेद चीनी', 1000).uuid })).ok).toBe(false)
  })
  test('250 g, 20 rupees and one packet each leave the right stock, with no extra stock rows', async () => {
    const rows = async () => (await t.q('SELECT COUNT(*) n FROM inventory_balances WHERE shop_id=1'))[0].n
    const was = await rows()
    await t.ok('sale.create', { lines: [t.line(loose, 250, 4500)], payments: [t.cash(1100)] }).catch(async () => t.ok('sale.create', { lines: [t.line(loose, 250, 4500)], payments: [t.cash(1125)] }))
    expect([await stock(loose), await stock(packet)]).toEqual([49750, 10])
    await t.ok('sale.create', { lines: [t.line(loose, 445, 4500, { byAmount: true })], payments: [t.cash(2000)] })
    expect(await stock(loose)).toBe(49305)
    const s = await t.ok('sale.create', { lines: [t.line(packet, 1, 5200)], payments: [t.cash(5200)] })
    expect(s.totalPaise).toBe(5200)
    expect([await stock(loose), await stock(packet)]).toEqual([49305, 9])
    expect(await rows()).toBe(was)
    expect(await t.sound()).toEqual([])
  })
  test('one price changes alone, and its history is kept', async () => {
    const p = (await pull()).products.find((x: Product) => x.uuid === packet)
    // As an older phone sends it: without the new fields. The place in the library must survive.
    await t.ok('product.save', { uuid: packet, nameHi: p.nameHi, mode: 'packed', pricePaise: 5500, costPaise: 4600 })
    const after = (await pull()).products
    expect(after.find((x: Product) => x.uuid === packet)).toMatchObject({ pricePaise: 5500, groupUuid: p.groupUuid, masterUuid: p.masterUuid, netQty: 1000 })
    expect(after.find((x: Product) => x.uuid === loose).pricePaise).toBe(4500)
    expect((await t.q(`SELECT COUNT(*) n FROM price_history h JOIN products p ON p.id=h.product_id WHERE p.uuid=? AND field='selling'`, [packet]))[0].n).toBe(1)
  })
  test('own type, own parent, own variant and a plain item without variants', async () => {
    const type = (await t.ok('group.save', { level: 'type', parentUuid: group('चीनी').uuid, nameHi: 'खांडसारी', aliases: ['khandsari'], mode: 'weight' })).id
    const v = (await t.ok('product.save', { nameHi: 'देसी खांडसारी 2 किलो', brand: 'देसी', mode: 'packed', pricePaise: 12000, costPaise: 10000, openingStock: 4, groupUuid: type, netQty: 2000, netUnit: 'g', attrs: { quality: 'बढ़िया' } })).id
    const parent = (await t.ok('group.save', { level: 'parent', nameHi: 'लकड़ी की गाड़ी', category: 'अन्य सामान' })).id
    const plain = (await t.ok('product.save', { nameHi: 'लकड़ी की गाड़ी', mode: 'packed', pricePaise: 500, groupUuid: parent })).id
    const alone = (await t.ok('product.save', { nameHi: 'फूफाजी', mode: 'packed', pricePaise: 15000 })).id
    const w = await view()
    expect(w.parents.find((p) => p.nameHi === 'चीनी')!.types.find((x) => x.uuid === type)).toMatchObject({ own: true, products: [{ uuid: v, attrs: { quality: 'बढ़िया' } }] })
    expect(w.parents.find((p) => p.uuid === parent)).toMatchObject({ types: [], direct: [{ uuid: plain }] })
    expect(w.ungrouped.map((p) => p.uuid)).toContain(alone)
    expect((await t.run('group.save', { level: 'type', parentUuid: group('चीनी').uuid, nameHi: 'मोटी चीनी' })).ok).toBe(false)
    expect((await t.run('group.save', { level: 'type', parentUuid: type, nameHi: 'अंदर का अंदर' })).ok).toBe(false)
    expect((await t.run('group.save', { level: 'parent', nameHi: 'चीनी' })).ok).toBe(false)
  })
  test('without a selling price it is kept but can never be sold', async () => {
    const id = await activate('मोटी चीनी', null, 0, 0, 0)
    const r = await t.run('sale.create', { lines: [t.line(id, 1000, 0)], payments: [] })
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('भाव नहीं') })
    await t.ok('product.bulk', { uuids: [id], percent: 10 })
    expect((await pull()).products.find((p: Product) => p.uuid === id).pricePaise).toBe(0)
  })
})

describe('16 stock crosses between loose and packet only through a recorded repacking', () => {
  test('5 kg loose into 5 packets, the value moves with it and the books stay right', async () => {
    const [l, p, gl] = [await stock(loose), await stock(packet), await t.gl('1200')]
    await t.ok('stock.repack', { fromUuid: loose, fromQty: 5050, toUuid: packet, toQty: 5, note: 'शाम को' })
    expect([await stock(loose), await stock(packet), await t.gl('1200')]).toEqual([l - 5050, p + 5, gl])
    expect((await t.q(`SELECT COUNT(*) n FROM audit_logs WHERE action='stock_repack'`))[0].n).toBe(1)
    expect((await t.q(`SELECT movement_type m, qty_change q FROM inventory_movements WHERE ref_type='repack' ORDER BY id`))).toEqual([{ m: 'transfer', q: -5050 }, { m: 'transfer', q: 5 }])
    await t.ok('stock.repack', { fromUuid: packet, fromQty: 1, toUuid: loose, toQty: 1000 })
    expect(await t.sound()).toEqual([])
  })
  test('nothing out of thin air, no other family, no other unit, no permission', async () => {
    const ata = await activate('साधारण गेहूं का आटा', null, 4000, 3500, 10000)
    const bare = (await t.ok('product.save', { nameHi: 'बिना वज़न पैकेट', mode: 'packed', pricePaise: 100, groupUuid: group('सफेद चीनी').uuid })).id
    for (const [x, why] of [[{ fromUuid: loose, fromQty: 900, toUuid: packet, toQty: 1 }, 'नहीं बन सकता'], [{ fromUuid: loose, fromQty: 900000, toUuid: packet, toQty: 1 }, 'नहीं है'], [{ fromUuid: ata, fromQty: 1000, toUuid: packet, toQty: 1 }, 'एक ही'], [{ fromUuid: loose, fromQty: 1000, toUuid: bare, toQty: 1 }, 'कितना माल'], [{ fromUuid: loose, fromQty: 1000, toUuid: packet, toQty: 0.5 }, 'पूरे']] as const)
      expect(await t.run('stock.repack', x)).toMatchObject({ ok: false, error: expect.stringContaining(why) })
    expect((await t.run('stock.repack', { fromUuid: loose, fromQty: 1000, toUuid: packet, toQty: 1 }, await t.user('salesman'))).ok).toBe(false)
  })
})

describe('15 and 19 other shops and other people', () => {
  test('one shop never sees or uses what another made', async () => {
    const mine = (await t.ok('group.save', { level: 'parent', nameHi: 'गुप्त सामान', category: 'अन्य सामान' })).id
    const pb = await pull(b)
    expect(JSON.stringify(pb)).not.toMatch(/गुप्त|खांडसारी|लकड़ी की गाड़ी/)
    expect(JSON.stringify(await (await import('@/lib/server/library')).masterLibrary())).not.toMatch(/गुप्त|खांडसारी|लकड़ी की गाड़ी/)
    for (const [type, payload] of [['group.save', { uuid: mine, level: 'parent', nameHi: 'x' }], ['group.save', { level: 'type', parentUuid: mine, nameHi: 'x' }], ['product.save', { nameHi: 'x', mode: 'packed', pricePaise: 1, groupUuid: mine }], ['library.propose', { groupUuid: mine }], ['library.propose', { productUuid: loose }], ['product.group', { items: [{ productUuid: loose, groupUuid: null }] }], ['stock.repack', { fromUuid: loose, fromQty: 1000, toUuid: packet, toQty: 1 }]] as const)
      expect((await t.run(type, payload, b)).ok, type).toBe(false)
    // The same library entry becomes a separate item with its own price in the other shop.
    const theirs = await activate('सफेद चीनी', 1000, 9900, 9000, 3, b)
    expect((await pull(b)).products.find((p: Product) => p.uuid === theirs)).toMatchObject({ pricePaise: 9900, stock: 3 })
    expect((await pull()).products.find((p: Product) => p.uuid === packet).pricePaise).toBe(5500)
  })
  test('a shop may reword, hide or move a shared entry for itself only', async () => {
    const g = group('बूरा')
    await t.ok('group.save', { uuid: g.uuid, level: 'type', parentUuid: g.parentUuid, nameHi: 'तगार बूरा', aliases: ['tagar'], mode: 'weight', image: '/products/cheeni.png' })
    await t.ok('group.save', { uuid: g.uuid, level: 'type', parentUuid: group('गुड़').uuid, nameHi: 'तगार बूरा', aliases: ['tagar'], mode: 'weight' })
    expect((await view()).parents.find((p) => p.nameHi === 'गुड़')!.types.find((x) => x.uuid === g.uuid)!.nameHi).toBe('तगार बूरा')
    expect((await view(b)).parents.find((p) => p.nameHi === 'चीनी')!.types.find((x) => x.uuid === g.uuid)!.nameHi).toBe('बूरा')
    await t.ok('group.save', { uuid: group('पेंसिल').uuid, level: 'parent', nameHi: 'पेंसिल', category: 'स्टेशनरी', active: false })
    expect((await view()).parents.some((p) => p.nameHi === 'पेंसिल')).toBe(false)
    expect((await view()).hidden.map((x) => x.nameHi)).toEqual(['पेंसिल'])
    expect((await view(b)).parents.some((p) => p.nameHi === 'पेंसिल')).toBe(true)
  })
  test('staff without the right cannot change the library', async () => {
    const man = await t.user('salesman')
    for (const [type, payload] of [['group.save', { level: 'parent', nameHi: 'x' }], ['product.group', { items: [{ productUuid: loose, groupUuid: null }] }], ['library.propose', { productUuid: loose }], ['library.decide', { id: 1, approve: true }]] as const) expect(await t.run(type, payload, man)).toMatchObject({ ok: false, error: expect.stringContaining('अनुमति') })
    expect((await pull(man)).products.find((p: Product) => p.uuid === loose).costPaise).toBe(0)
  })
  test('something a shop made becomes shared only after the host says yes, without prices or stock', async () => {
    const { openFile, saveFile } = await import('@/lib/server/files')
    const { reviews, masterLibrary } = await import('@/lib/server/library')
    const pic = await saveFile(b, 'product', new File([PNG], 'a.png'))
    const secret = await saveFile(b, 'product', new File([PNG], 'b.png'))
    const third = { ...b, shopId: 1, permissions: ['sale.create'] } as Me
    await expect(openFile(third, pic.id)).rejects.toThrow('नहीं मिली')
    const parent = (await t.ok('group.save', { level: 'parent', nameHi: 'हाथ की छड़ी', category: 'अन्य सामान', image: pic.url }, b)).id
    const type = (await t.ok('group.save', { level: 'type', parentUuid: parent, nameHi: 'बेंत की छड़ी' }, b)).id
    const item = (await t.ok('product.save', { nameHi: 'बेंत की छड़ी', mode: 'packed', pricePaise: 77700, costPaise: 66600, openingStock: 9, groupUuid: type, image: secret.url }, b)).id
    await t.ok('library.propose', { groupUuid: type }, b)
    await t.ok('library.propose', { groupUuid: parent }, b)
    expect((await t.run('library.propose', { groupUuid: parent }, b)).ok).toBe(false)
    const wait = (await reviews(t.owner)).list as any[]
    expect(wait.map((r) => r.name).sort()).toEqual(['बेंत की छड़ी', 'हाथ की छड़ी'])
    await expect(openFile(t.owner, pic.id)).resolves.toBeTruthy() // the host must see what is asked
    await expect(openFile(t.owner, secret.id)).rejects.toThrow('नहीं मिली')
    const idOf = (name: string) => wait.find((r) => r.name === name).id
    expect((await t.run('library.decide', { id: idOf('हाथ की छड़ी'), approve: true }, b)).ok).toBe(false)
    expect((await t.run('library.decide', { id: idOf('बेंत की छड़ी'), approve: true })).ok).toBe(false) // its parent first
    const rev = (await pull()).ref.library
    await t.ok('library.decide', { id: idOf('हाथ की छड़ी'), approve: true })
    await t.ok('library.decide', { id: idOf('बेंत की छड़ी'), approve: true })
    await t.ok('library.propose', { productUuid: item }, b)
    await t.ok('library.decide', { id: ((await reviews(t.owner)).list as any[])[0].id, approve: true })
    expect((await pull()).ref.library).not.toBe(rev)
    const now = await masterLibrary()
    expect(now.variants.filter((v) => v.groupUuid === type).length).toBe(1)
    expect(JSON.stringify(now)).not.toMatch(/:"?(77700|66600)\b/)
    await expect(openFile(third, pic.id)).resolves.toBeTruthy()
    // The shop that made it keeps the same item, link and stock.
    expect((await pull(b)).products.find((p: Product) => p.uuid === item)).toMatchObject({ groupUuid: type, stock: 9, pricePaise: 77700 })
    await t.ok('library.propose', { productUuid: (await t.ok('product.save', { nameHi: 'कच्चा नाम', mode: 'packed', pricePaise: 1, groupUuid: type }, b)).id }, b)
    await t.ok('library.decide', { id: ((await reviews(t.owner)).list as any[])[0].id, approve: false, note: 'नाम ठीक करें' })
    expect((await reviews(b)).list[0]).toMatchObject({ status: 'rejected', note: 'नाम ठीक करें', mine: true })
  })
})

test('16, 17 and 19: placing old items changes the link only; archived items keep their history', async () => {
  const old = (await pull()).products.find((p: Product) => p.nameHi === 'सरसों तेल')
  await t.ok('stock.adjust', { productUuid: old.uuid, change: 5000, reason: 'correction' })
  await t.ok('sale.create', { lines: [t.line(old.uuid, 1000, 17000)], payments: [t.cash(17000)] })
  const facts = () => Promise.all(['sales', 'sale_items', 'inventory_movements', 'inventory_balances', 'journal_lines', 'price_history'].map((x) => t.q(`SELECT * FROM ${x} ORDER BY 1`)).concat(t.q('SELECT uuid, name_hi, category_id, selling_price_paise, purchase_price_paise, default_supplier_id, is_active FROM products ORDER BY id')))
  const before = JSON.stringify(await facts())
  const hints = suggest(await view())
  const hint = (name: string) => hints.find((h) => h.product.nameHi === name)!
  expect(hint('सरसों तेल')).toMatchObject({ sure: true, options: { 0: { group: { nameHi: 'साधारण सरसों का तेल' } } } })
  expect(hint('तूर दाल').options[0].group.nameHi).toBe('अरहर दाल')
  expect(hint('साबुन').options[0].group.nameHi).toBe('नहाने का साबुन') // the family; the type is not known
  expect(hint('फूफाजी').options).toEqual([])
  await t.ok('product.group', { items: hints.filter((h) => h.sure).map((h) => ({ productUuid: h.product.uuid, groupUuid: h.options[0].group.uuid })) })
  expect(JSON.stringify(await facts())).toBe(before)
  expect((await pull()).products.find((p: Product) => p.uuid === old.uuid)).toMatchObject({ groupUuid: hint('सरसों तेल').options[0].group.uuid, stock: 4000 })

  await t.ok('product.bulk', { uuids: [old.uuid], active: false })
  const p = await pull()
  expect(p.products.find((x: Product) => x.uuid === old.uuid).active).toBe(false)
  expect(p.sales.some((s: any) => s.items.some((i: any) => i.productUuid === old.uuid))).toBe(true)
  await t.ok('product.bulk', { uuids: [old.uuid], active: true })
  expect(await t.sound()).toEqual([])
})

describe('14 finding by name and by voice', () => {
  const data = async () => { const p = await pull(); const v = buildView(lib, p.groups, p.products); return { v, products: p.products.filter((x: Product) => x.active).map((x: Product) => ({ ...x, family: familyNames(x.groupUuid, v.groups) })) as Product[] } }
  const names = (l: { nameHi: string }[]) => l.map((x) => x.nameHi)
  test('the sentences from the request', async () => {
    const { v, products } = await data()
    const look = (q: string) => searchLibrary(v, q, spokenSize(q), findIn)
    expect(names(look('चीनी दिखाओ').parents)).toContain('चीनी')
    expect(names(look('मोटी चीनी दिखाओ').types.map((x) => x.t))[0]).toBe('मोटी चीनी')
    expect(names(look('सरसों का तेल दिखाओ').parents)[0]).toBe('सरसों का तेल')
    const kilo = look('एक किलो वाला चीनी का पैकेट दिखाओ')
    expect(names(kilo.products)).toEqual(['सफेद चीनी 1 किलो'])
    expect(kilo.masters.length).toBeGreaterThan(2)
    expect(new Set(kilo.types.map((x) => x.p.nameHi))).toEqual(new Set(['चीनी'])) // no flour because of "का"
    expect(names(look('mustard oil').parents)).toContain('सरसों का तेल')
    expect(names(look('sarso').parents)).toContain('सरसों का तेल')
    const u = (s: string) => understand(s, { products, customers: [], expenseCategories: [], groups: v.parents })
    expect(u('चीनी दिखाओ')).toMatchObject({ kind: 'library' })
    expect(u('नया साबुन जोड़ो')).toMatchObject({ kind: 'library', add: true, group: { nameHi: 'नहाने का साबुन' } })
    expect(u('नया सामान जोड़ो')).toMatchObject({ kind: 'open', screen: 'product' })
  })
  test('billing: a family name offers the choice, a clear one goes straight in, quantity fits the kind', async () => {
    const { products } = await data()
    const many = parseVoice('दो किलो चीनी', products)
    expect(many.kind === 'add' && many.matches.length).toBeGreaterThan(1)
    const one = parseVoice('एक किलो वाला चीनी का पैकेट', products)
    expect(one).toMatchObject({ kind: 'add', matches: [{ nameHi: 'सफेद चीनी 1 किलो' }] })
    expect(parseVoice('तीन पैकेट देसी खांडसारी 2 किलो', products)).toMatchObject({ matches: [{ nameHi: 'देसी खांडसारी 2 किलो' }] })
  })
})

test('22 reports by family, type and item; unlike units are never added', async () => {
  const { runReport } = await import('@/lib/server/reports')
  const run = async (k: string) => (await runReport(t.owner, k, { from: '2026-01-01', to: '2030-01-01' })).rows as any[]
  const sugar = (await run('parent_report')).find((r) => r.name === 'चीनी')
  // 250 g + 445 g loose and one 1 kg packet
  expect(Number(sugar.qty)).toBeCloseTo(1.7, 1)
  expect(sugar).toMatchObject({ unit: 'किलो', sure: 'पक्का' })
  const type = (await run('type_report')).find((r) => r.name === 'सफेद चीनी')
  const [l, k] = [await stock(loose), await stock(packet)]
  expect(Number(type.stock)).toBeCloseTo((l + k * 1000) / 1000, 1)
  const bare = (await pull()).products.find((p: Product) => p.nameHi === 'बिना वज़न पैकेट')
  await t.ok('stock.adjust', { productUuid: bare.uuid, change: 3, reason: 'correction' })
  expect((await run('type_report')).find((r) => r.name === 'सफेद चीनी').stock).toBeNull() // kilos and pieces
  const item = (await run('variant_report')).find((r) => r.name === 'सफेद चीनी 1 किलो')
  expect(item).toMatchObject({ parent: 'चीनी', total: 5200, sold: 1, profit: 600 })
  expect((await run('product_profit')).reduce((s, r) => s + Number(r.profit), 0)).toBe((await run('parent_report')).reduce((s, r) => s + Number(r.profit), 0))
})

test('5 the photo list tells the truth: ready means the file is there', async () => {
  const { existsSync, readFileSync } = await import('node:fs')
  const { manifest, promptOf } = await import('../scripts/product-images.mjs')
  const { readCatalog } = await import('../scripts/catalog.mjs')
  const { seed, errors } = readCatalog()
  expect(errors).toEqual([])
  expect(JSON.parse(readFileSync('lib/server/library-seed.json', 'utf8'))).toEqual(JSON.parse(JSON.stringify(seed)))
  const now = manifest(seed)
  expect(JSON.parse(readFileSync('docs/IMAGE_MANIFEST.json', 'utf8'))).toEqual(now)
  const has = (x: any, end: string) => existsSync(`public${x.target.replace('.webp', end)}`)
  for (const x of now.items) for (const end of ['.webp', '-256.webp', '-128.webp']) if (has(x, end) !== (x.status === 'approved')) throw new Error(x.target + end)
  expect(new Set(now.items.map(promptOf)).size).toBe(now.items.length)
  for (const g of lib.groups) if (g.image) expect(existsSync(`public${g.image}`)).toBe(true)
})

test('if the database refuses the new tables, the shop still opens and sells', async () => {
  const db = 'ad_test_library_locked'
  const { readFile } = await import('node:fs/promises')
  const admin = await mysql.createConnection({ uri: process.env.TEST_DATABASE_URL, multipleStatements: true, charset: 'utf8mb4' })
  await admin.query(`DROP DATABASE IF EXISTS ${db}; CREATE DATABASE ${db} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE ${db}`)
  await admin.query(await readFile('database/apni_dukaan.sql', 'utf8'))
  await admin.query(await readFile('database/migrations/002_business_engine.sql', 'utf8'))
  await admin.query(`DROP USER IF EXISTS 'ad_test_locked'@'%'; CREATE USER 'ad_test_locked'@'%' IDENTIFIED BY 'only-for-tests'; GRANT SELECT, INSERT, UPDATE, DELETE ON ${db}.* TO 'ad_test_locked'@'%'`)
  const g = globalThis as any
  const keep = [g.adPool, g.adLibrary, process.env.DATABASE_URL]
  g.adPool = g.adLibrary = undefined
  const u = new URL(process.env.TEST_DATABASE_URL!)
  process.env.DATABASE_URL = `mysql://ad_test_locked:only-for-tests@${u.host}/${db}`
  try {
    const { openShop } = await import('@/lib/server/new-shop')
    const { getPool } = await import('@/lib/server/mysql')
    const conn = await getPool().getConnection()
    const { shopId, userId } = await openShop(conn, { shopName: 'बंद', name: 'क', email: 'band@test.in', hash: 'x' })
    conn.release()
    const me = { ...t.owner, id: userId, shopId }
    const id = (await t.ok('product.save', { nameHi: 'माचिस', mode: 'packed', pricePaise: 200, costPaise: 100, openingStock: 5 }, me)).id
    await t.ok('cash.open', { openingPaise: 0 }, me)
    await t.ok('sale.create', { lines: [t.line(id, 1, 200)], payments: [t.cash(200)] }, me)
    expect((await pull(me)).products.find((p: Product) => p.uuid === id).stock).toBe(4)
    expect(await t.run('group.save', { level: 'parent', nameHi: 'x' }, me)).toMatchObject({ ok: false })
  } finally {
    await g.adPool?.end();
    [g.adPool, g.adLibrary, process.env.DATABASE_URL] = keep
    await admin.query(`DROP DATABASE ${db}; DROP USER 'ad_test_locked'@'%'`)
    await admin.end()
  }
})
