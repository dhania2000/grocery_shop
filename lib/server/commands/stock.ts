import { z } from 'zod'
import { unitsPer } from '@/lib/core'
import { ATTRS, variantName } from '@/lib/library'
import { UserError } from '../errors'
import {
  audit, byUuid, can, childId, command, consumeBatches, cr, dr, exec, insert, modeOf, moveMoney, moveStock, moveSupplier, nextNo, one, own, post, rows, type Ctx, type Line, type Row,
} from '../engine'
import { OFF_BILL, offBillIds } from '../off-bill'
import { json, libraryReady, needLibrary } from '../library'
import { groupOf } from './library'
import { date, id, mobile, money, moveTenders, optDate, optText, paise, positive, qty, sum, tender, text, uuid } from './shared'

const MODE = { weight: ['loose_weight', 'g', 'kg'], volume: ['loose_volume', 'ml', 'l'], packed: ['packed', 'pc', 'pc'] } as const

const product = z.object({
  uuid: uuid.nullish(),
  nameHi: text(150).min(1, 'सामान का नाम डालें'),
  nameEn: optText(150),
  category: text(100).default('अन्य सामान'),
  subcategory: optText(100),
  mode: z.enum(['weight', 'volume', 'packed']),
  unit: optText(20),
  brand: optText(100),
  description: optText(500),
  /** 0 = not known yet: it is kept, but cannot be sold. */
  pricePaise: paise,
  costPaise: paise.optional(),
  mrpPaise: paise.nullish(),
  wholesalePaise: paise.nullish(),
  minStock: z.number().min(0).max(1e9).default(0),
  reorderQty: z.number().min(0).max(1e9).default(0),
  openingStock: z.number().min(0).max(1e9).default(0),
  taxConfigId: id.nullish(),
  hsn: optText(10),
  trackExpiry: z.boolean().default(false),
  favorite: z.boolean().default(false),
  active: z.boolean().default(true),
  aliases: z.array(text(120)).max(30).default([]),
  image: optText(500),
  packLabel: optText(40),
  packQty: z.number().positive().max(1e9).nullish(),
  supplierUuid: uuid.nullish(),
  // Place in the library. Left out = stays as it is, so an older phone or a CSV file never undoes it.
  groupUuid: uuid.nullish(),
  masterUuid: uuid.nullish(),
  netQty: z.number().positive().max(1e9).nullish(),
  netUnit: z.enum(['g', 'ml', 'pc']).nullish(),
  attrs: z.partialRecord(z.enum(ATTRS.map(([k]) => k)), text(60)).nullish(),
})
type ProductInput = z.output<typeof product>

export async function categoryId(ctx: Ctx, name: string, parent: number | null = null) {
  const found = await one(ctx, 'SELECT id FROM product_categories WHERE shop_id=? AND name_hi=? AND parent_id <=> ? AND deleted_at IS NULL', [ctx.me.shopId, name, parent])
  return found?.id ?? (await insert(ctx, 'product_categories', { shop_id: ctx.me.shopId, name_hi: name, parent_id: parent, sort_order: 100 }))
}

async function placeOf(ctx: Ctx, i: ProductInput) {
  const set: Record<string, unknown> = {}
  if (!(await libraryReady())) {
    if (i.groupUuid) await needLibrary()
    return set
  }
  if (i.groupUuid !== undefined) {
    const g = i.groupUuid ? await groupOf(ctx, i.groupUuid) : null
    const v = g && i.masterUuid ? await one(ctx, 'SELECT id FROM catalog_variants WHERE uuid=? AND group_id=?', [i.masterUuid, g.id]) : null
    if (i.masterUuid && !v) throw new UserError('यह सामान मास्टर सूची में नहीं मिला')
    Object.assign(set, { group_id: g?.id ?? null }, i.masterUuid !== undefined || !g ? { master_variant_id: v?.id ?? null } : {})
  }
  if (i.netQty !== undefined) Object.assign(set, { net_qty: i.mode === 'packed' ? i.netQty : null, net_unit: i.mode === 'packed' && i.netQty ? i.netUnit ?? 'g' : null })
  if (i.attrs !== undefined) set.attributes = i.attrs && Object.values(i.attrs).some(Boolean) ? JSON.stringify(Object.fromEntries(Object.entries(i.attrs).filter(([, v]) => v))) : null
  return set
}

/** The first stock of an item: goods the owner already had, never a purchase. */
async function openStock(ctx: Ctx, productId: number, stock: number, costPaise: number) {
  const p = (await one(ctx, 'SELECT * FROM products WHERE id=?', [productId]))!
  const value = Math.round((costPaise * stock) / unitsPer(modeOf(p)))
  await moveStock(ctx, p, { type: 'opening', qty: stock, valuePaise: value, refType: 'opening', refId: productId })
  await post(ctx, 'stock_opening', productId, `${p.name_hi}: शुरुआती माल`, [dr('1200', value), cr('3900', value)])
}

async function saveProduct(ctx: Ctx, i: ProductInput, newUuid: string) {
  const [sellMode, base, unit] = MODE[i.mode]
  const cat = await categoryId(ctx, i.category || 'अन्य सामान')
  const unitRow = await one(ctx, 'SELECT id FROM product_units WHERE code=? AND base_code=? AND (shop_id IS NULL OR shop_id=?)', [i.mode === 'packed' ? i.unit ?? unit : unit, base, ctx.me.shopId])
    ?? (await one(ctx, 'SELECT id FROM product_units WHERE code=?', [unit]))
  await own(ctx, 'tax_configurations', i.taxConfigId, 'टैक्स')
  const old = i.uuid ? await byUuid(ctx, 'products', i.uuid, 'सामान') : null
  const seesCost = can(ctx, 'product.view_cost')
  const data = {
    category_id: cat, subcategory_id: i.subcategory ? await categoryId(ctx, i.subcategory, cat) : null, name_hi: i.nameHi, name_en: i.nameEn, brand: i.brand, description: i.description,
    sale_unit_id: unitRow!.id, base_unit_code: base, sell_mode: sellMode, selling_price_paise: i.pricePaise, mrp_paise: i.mrpPaise ?? null, wholesale_price_paise: i.wholesalePaise ?? null,
    min_stock: i.minStock, reorder_qty: i.reorderQty, tax_config_id: i.taxConfigId ?? null, hsn_code: i.hsn, track_expiry: i.trackExpiry, track_batch: i.trackExpiry, is_favorite: i.favorite, is_active: i.active,
    pack_label: i.packLabel, pack_base_qty: i.packQty ?? null, ...(await placeOf(ctx, i)),
    ...(i.supplierUuid ? { default_supplier_id: (await byUuid(ctx, 'suppliers', i.supplierUuid, 'सप्लायर')).id } : {}),
    // Someone who may not see the purchase price also cannot overwrite it on an existing product.
    ...(i.costPaise !== undefined && (seesCost || !old) ? { purchase_price_paise: i.costPaise } : {}),
  }
  let productId: number
  if (old) {
    if (old.sell_mode !== sellMode) {
      const used = await one(ctx, 'SELECT 1 FROM inventory_movements WHERE product_id=? LIMIT 1', [old.id])
      if (used) throw new UserError('बिक चुके सामान की नाप नहीं बदल सकते, नया सामान बनाएँ')
    }
    productId = old.id
    await exec(ctx, 'UPDATE products SET ?, version=version+1 WHERE id=?', [data, productId])
    const changes: [string, number | null, number | null | undefined][] = [
      ['selling', old.selling_price_paise, i.pricePaise], ['purchase', old.purchase_price_paise, seesCost ? i.costPaise : undefined], ['mrp', old.mrp_paise, i.mrpPaise ?? undefined], ['wholesale', old.wholesale_price_paise, i.wholesalePaise ?? undefined]]
    for (const [field, before, after] of changes)
      if (after !== undefined && after !== null && after !== before)
        await insert(ctx, 'price_history', { product_id: productId, field, old_price_paise: before, new_price_paise: after, changed_by: ctx.me.id, changed_at: new Date() })
    await audit(ctx, 'product_update', 'product', productId, { old: { name: old.name_hi, price: old.selling_price_paise }, new: { name: i.nameHi, price: i.pricePaise } })
  } else {
    const dup = await one(ctx, 'SELECT is_active FROM products WHERE shop_id=? AND name_hi=? AND deleted_at IS NULL', [ctx.me.shopId, i.nameHi])
    if (dup) throw new UserError(`"${i.nameHi}" पहले से है${dup.is_active ? '' : ' (बंद सामान में, वहाँ से चालू करें)'}`)
    productId = await insert(ctx, 'products', { ...data, uuid: newUuid, shop_id: ctx.me.shopId, opening_stock: i.openingStock, created_by: ctx.me.id, created_at: ctx.at })
    await insert(ctx, 'inventory_balances', { product_id: productId, shop_id: ctx.me.shopId })
    if (i.openingStock > 0) await openStock(ctx, productId, i.openingStock, i.costPaise ?? 0)
    await audit(ctx, 'product_create', 'product', productId, { new: { name: i.nameHi, price: i.pricePaise } })
  }
  const aliases = [...new Set([i.nameHi, i.nameEn ?? '', ...i.aliases].map((a) => a.trim().toLowerCase()).filter(Boolean))]
  await exec(ctx, 'DELETE FROM product_aliases WHERE product_id=?', [productId])
  await exec(ctx, 'INSERT IGNORE INTO product_aliases (product_id, alias) VALUES ?', [aliases.map((a) => [productId, a])])
  if (i.image) {
    await exec(ctx, 'DELETE FROM product_images WHERE product_id=?', [productId])
    await insert(ctx, 'product_images', { product_id: productId, url: i.image, source: i.image.startsWith('/products/') ? 'illustration' : 'upload' })
  }
  return productId
}

const LOSS: Record<string, 'damage' | 'expiry' | 'theft' | 'own_use' | 'adjustment' | 'stock_count'> = {
  damage: 'damage', expiry: 'expiry', theft: 'theft', own_use: 'own_use', count_difference: 'stock_count', correction: 'adjustment', other: 'adjustment',
}

/** Changes stock without a sale or purchase. Own use goes to the owner's drawings, never to expenses. */
export async function adjust(ctx: Ctx, p: Row, change: number, reason: string, note: string | null, tag: string) {
  const m = await moveStock(ctx, p, { type: LOSS[reason], qty: change, refType: 'stock_adjustment', refId: null, note: note ?? undefined })
  if (change < 0) await consumeBatches(ctx, p.id, -change, true)
  const signed = change > 0 ? m.value : -m.value
  const adjId = await insert(ctx, 'stock_adjustments', {
    uuid: childId(ctx.id, tag), shop_id: ctx.me.shopId, product_id: p.id, reason, qty_change: change, value_paise: signed, note, status: 'approved', requested_by: ctx.me.id, approved_by: ctx.me.id,
  })
  await post(ctx, 'stock_adjustment', adjId, `${p.name_hi}: ${note ?? reason}`, [dr('1200', signed), cr(reason === 'own_use' ? '3010' : '5200', signed)])
  await audit(ctx, 'stock_adjust', 'product', p.id, { old: m.qtyAfter - change, new: m.qtyAfter, reason: `${reason} ${note ?? ''}`.trim() })
}

const purchaseLine = z.object({
  productUuid: uuid, qtyBase: qty, freeQtyBase: z.number().min(0).max(1e9).default(0), linePaise: positive, qtyLabel: optText(60),
  batchNo: optText(60), mfgDate: optDate, expiryDate: optDate, taxPaise: paise.default(0),
})

export const stockCommands = {
  'product.save': command({
    perm: ['product.manage'],
    schema: product,
    async run(ctx, i) {
      await saveProduct(ctx, i, ctx.id)
      return { uuid: i.uuid ?? ctx.id }
    },
  }),

  /** Puts chosen entries of the shared library into this shop: name, photo, unit and place, but no price and no stock. Ones already there are left alone. */
  'product.activate': command({
    perm: ['product.manage'],
    schema: z.object({ masters: z.array(uuid).min(1).max(1000) }),
    async run(ctx, i) {
      await needLibrary()
      const list = await rows(ctx, `SELECT v.*, g.uuid gu, COALESCE(o.name_hi, g.name_hi) name, COALESCE(o.name_en, g.name_en) name_en, COALESCE(o.aliases, g.aliases) aliases, COALESCE(po.category, p.category) category
          FROM catalog_variants v JOIN catalog_groups g ON g.id=v.group_id JOIN catalog_groups p ON p.id=g.parent_id LEFT JOIN catalog_groups o ON o.master_id=g.id AND o.shop_id=? LEFT JOIN catalog_groups po ON po.master_id=p.id AND po.shop_id=? WHERE v.uuid IN (?)`, [ctx.me.shopId, ctx.me.shopId, i.masters])
      const by = new Map(list.map((v) => [v.uuid as string, v]))
      const have = await rows(ctx, 'SELECT master_variant_id m, name_hi n FROM products WHERE shop_id=? AND deleted_at IS NULL', [ctx.me.shopId])
      const [ids, names] = [new Set(have.map((h) => h.m)), new Set(have.map((h) => h.n))]
      const added: string[] = []
      for (const [n, u] of [...new Set(i.masters)].entries()) {
        const v = by.get(u)
        if (!v) throw new UserError('यह सामान मास्टर सूची में नहीं मिला')
        const mode = modeOf(v)
        const nameHi = variantName(v.name, { mode, netQty: v.net_qty === null ? null : Number(v.net_qty), netUnit: v.net_unit, brand: v.brand ?? undefined, attrs: json(v.attributes, {}) }).slice(0, 150)
        if (ids.has(v.id) || names.has(nameHi)) continue
        names.add(nameHi)
        const id = childId(ctx.id, `a${n}`)
        await saveProduct(ctx, product.parse({ nameHi, nameEn: v.name_en, category: v.category, mode, brand: v.brand, pricePaise: 0, aliases: json<string[]>(v.aliases, []).slice(0, 30), groupUuid: v.gu, masterUuid: u, netQty: v.net_qty === null ? null : Number(v.net_qty), netUnit: v.net_unit, attrs: json(v.attributes, null) }), id)
        added.push(id)
      }
      return { added, skipped: i.masters.length - added.length }
    },
  }),

  /** Prices and first stock for many items at once, right after they were chosen from the library. */
  'product.fill': command({
    perm: ['product.manage'],
    schema: z.object({ rows: z.array(z.object({ uuid, pricePaise: positive, costPaise: paise.optional(), stock: z.number().min(0).max(1e9).default(0) })).min(1).max(1000) }),
    async run(ctx, i) {
      for (const r of i.rows) {
        const p = await byUuid(ctx, 'products', r.uuid, 'सामान')
        if (p.deleted_at) throw new UserError(`"${p.name_hi}" हटाया जा चुका है`)
        // Someone who may not see purchase prices can write the first one, never change one that is there.
        const cost = r.costPaise !== undefined && (can(ctx, 'product.view_cost') || !p.purchase_price_paise) ? r.costPaise : p.purchase_price_paise
        await exec(ctx, 'UPDATE products SET selling_price_paise=?, purchase_price_paise=?, opening_stock=opening_stock+?, version=version+1 WHERE id=?', [r.pricePaise, cost, r.stock, p.id])
        for (const [field, before, after] of [['selling', p.selling_price_paise, r.pricePaise], ['purchase', p.purchase_price_paise, cost]] as const)
          if (before !== after) await insert(ctx, 'price_history', { product_id: p.id, field, old_price_paise: before, new_price_paise: after, changed_by: ctx.me.id, changed_at: new Date() })
        if (r.stock > 0) {
          if (await one(ctx, 'SELECT 1 FROM inventory_movements WHERE product_id=? LIMIT 1', [p.id])) throw new UserError(`"${p.name_hi}" का माल पहले लिखा जा चुका है`)
          await openStock(ctx, p.id, r.stock, cost)
        }
      }
      await audit(ctx, 'product_fill', 'product', null, { new: { count: i.rows.length } })
      return { count: i.rows.length }
    },
  }),

  /** All rows or none. The preview the user saw is checked again here. */
  'product.import': command({
    perm: ['product.manage'],
    schema: z.object({ rows: z.array(product.refine((r) => r.pricePaise > 0, 'बेचने का भाव डालें')).min(1).max(2000) }),
    async run(ctx, i) {
      let added = 0
      let updated = 0
      for (const [n, r] of i.rows.entries()) {
        const same = await one(ctx, 'SELECT uuid FROM products WHERE shop_id=? AND name_hi=? AND deleted_at IS NULL', [ctx.me.shopId, r.nameHi])
        try {
          await saveProduct(ctx, { ...r, uuid: same?.uuid ?? null }, childId(ctx.id, `p${n}`))
        } catch (e) {
          throw e instanceof UserError ? new UserError(`लाइन ${n + 1}: ${e.message}`) : e
        }
        if (same) updated++
        else added++
      }
      return { added, updated }
    },
  }),

  'product.bulk': command({
    perm: ['product.manage'],
    schema: z.object({ uuids: z.array(uuid).min(1).max(2000), percent: z.number().min(-50).max(100).optional(), category: optText(100), active: z.boolean().optional(), favorite: z.boolean().optional() }),
    async run(ctx, i) {
      const list = await rows(ctx, 'SELECT * FROM products WHERE shop_id=? AND uuid IN (?)', [ctx.me.shopId, i.uuids])
      const cat = i.category ? await categoryId(ctx, i.category) : null
      for (const p of list) {
        const set: Record<string, unknown> = {}
        if (cat) set.category_id = cat
        if (i.active !== undefined) set.is_active = i.active
        if (i.favorite !== undefined) set.is_favorite = i.favorite
        if (i.percent && p.selling_price_paise > 0) {
          // Whole rupees are what people actually pay; small prices keep 50 paise steps.
          const step = p.selling_price_paise >= 1000 ? 100 : 50
          const next = Math.max(step, Math.round((p.selling_price_paise * (100 + i.percent)) / 100 / step) * step)
          set.selling_price_paise = next
          await insert(ctx, 'price_history', { product_id: p.id, field: 'selling', old_price_paise: p.selling_price_paise, new_price_paise: next, changed_by: ctx.me.id, reason: `${i.percent}%`, changed_at: new Date() })
        }
        if (Object.keys(set).length) await exec(ctx, 'UPDATE products SET ?, version=version+1 WHERE id=?', [set, p.id])
      }
      await audit(ctx, 'product_bulk', 'product', null, { new: { ...i, uuids: i.uuids.length } })
      return { count: list.length }
    },
  }),

  /** Off the selling screen or back on it. Stock, price, catalog and old bills stay as they are. */
  'product.offBill': command({
    perm: ['product.manage'],
    schema: z.object({ uuids: z.array(uuid).min(1).max(2000), off: z.boolean() }),
    async run(ctx, i) {
      const list = await rows(ctx, 'SELECT id FROM products WHERE shop_id=? AND uuid IN (?)', [ctx.me.shopId, i.uuids])
      const ids = offBillIds(ctx.settings[OFF_BILL])
      for (const p of list) if (i.off) ids.add(p.id); else ids.delete(p.id)
      const value = [...ids].join(',')
      if (value.length > 60_000) throw new UserError('एक साथ इतने सामान नहीं हटा सकते')
      await exec(ctx, 'INSERT INTO shop_settings (shop_id, setting_key, setting_value, updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value), updated_by=VALUES(updated_by)', [ctx.me.shopId, OFF_BILL, value, ctx.me.id])
      await audit(ctx, 'product_off_bill', 'product', null, { new: { off: i.off, count: list.length } })
      return { count: list.length }
    },
  }),

  'product.offer': command({
    perm: ['product.manage'],
    schema: z.object({ productUuid: uuid, pricePaise: positive, until: date }),
    async run(ctx, i) {
      const p = await byUuid(ctx, 'products', i.productUuid, 'सामान')
      await exec(ctx, `UPDATE product_prices SET valid_to=UTC_TIMESTAMP() WHERE product_id=? AND price_type='offer' AND valid_to > UTC_TIMESTAMP()`, [p.id])
      await insert(ctx, 'product_prices', { product_id: p.id, price_type: 'offer', price_paise: i.pricePaise, valid_from: ctx.at, valid_to: new Date(`${i.until}T23:59:59+05:30`) })
      await audit(ctx, 'product_offer', 'product', p.id, { new: i })
    },
  }),

  'stock.adjust': command({
    perm: ['stock.adjust'],
    schema: z.object({ productUuid: uuid, change: z.number().refine((n) => n !== 0, 'मात्रा डालें'), reason: z.enum(['damage', 'expiry', 'theft', 'own_use', 'correction', 'other']), note: optText(255) }),
    async run(ctx, i) {
      const p = await byUuid(ctx, 'products', i.productUuid, 'सामान')
      const b = await one(ctx, 'SELECT qty_on_hand q FROM inventory_balances WHERE product_id=?', [p.id])
      if (i.change < 0 && -i.change > (b?.q ?? 0)) throw new UserError('इतना माल दुकान में नहीं है')
      await adjust(ctx, p, i.change, i.reason, i.note, 'adj')
    },
  }),

  'stock.count': command({
    perm: ['stock.adjust'],
    schema: z.object({ items: z.array(z.object({ productUuid: uuid, counted: z.number().min(0).max(1e9) })).min(1).max(2000), note: optText(255) }),
    async run(ctx, i) {
      const countId = await insert(ctx, 'stock_counts', { shop_id: ctx.me.shopId, status: 'approved', counted_by: ctx.me.id, approved_by: ctx.me.id, note: i.note, approved_at: new Date() })
      let changed = 0
      for (const [n, it] of i.items.entries()) {
        const p = await byUuid(ctx, 'products', it.productUuid, 'सामान')
        const q = Number((await one(ctx, 'SELECT qty_on_hand q FROM inventory_balances WHERE product_id=?', [p.id]))?.q ?? 0)
        await insert(ctx, 'stock_count_items', { stock_count_id: countId, product_id: p.id, system_qty: q, counted_qty: it.counted })
        const diff = Math.round((it.counted - q) * 1000) / 1000
        if (diff === 0) continue
        changed++
        await adjust(ctx, p, diff, 'count_difference', i.note ?? 'गिनती', `count${n}`)
      }
      return { changed }
    },
  }),

  /* ---------------- suppliers and purchases ---------------- */

  'supplier.save': command({
    perm: ['purchase.manage', 'supplier.pay'],
    schema: z.object({
      uuid: uuid.nullish(), name: text(150).min(1, 'सप्लायर का नाम डालें'), contact: optText(120), mobile, village: optText(300), gstin: optText(15),
      termsDays: z.number().int().min(0).max(365).default(0), openingPaise: z.number().int().min(-1e11).max(1e11).default(0), notes: optText(500),
    }),
    async run(ctx, i) {
      if (i.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(i.gstin)) throw new UserError('GST नंबर गलत है')
      const data = { name: i.name, contact_person: i.contact, mobile: i.mobile, address: i.village, gstin: i.gstin, payment_terms_days: i.termsDays, notes: i.notes }
      if (i.uuid) {
        const s = await byUuid(ctx, 'suppliers', i.uuid, 'सप्लायर')
        await exec(ctx, 'UPDATE suppliers SET ?, version=version+1 WHERE id=?', [data, s.id])
        return { uuid: i.uuid }
      }
      const sid = await insert(ctx, 'suppliers', { ...data, uuid: ctx.id, shop_id: ctx.me.shopId, opening_balance_paise: i.openingPaise, created_at: ctx.at })
      if (i.openingPaise) {
        const lines = await moveSupplier(ctx, sid, { type: 'opening', paise: i.openingPaise, ref: { type: 'opening', id: sid }, note: 'पुराना बाकी' })
        await post(ctx, 'supplier_opening', sid, `${i.name}: पुराना बाकी`, [...lines, dr('3900', i.openingPaise)])
      }
      return { uuid: ctx.id }
    },
  }),

  'supplier.pay': command({
    perm: ['supplier.pay'],
    schema: z.object({ supplierUuid: uuid, tender, note: optText(255), referenceNo: optText(80) }),
    async run(ctx, i) {
      const s = await byUuid(ctx, 'suppliers', i.supplierUuid, 'सप्लायर')
      const pid = await insert(ctx, 'supplier_payments', {
        uuid: ctx.id, shop_id: ctx.me.shopId, supplier_id: s.id, amount_paise: i.tender.paise, method: i.tender.method, bank_account_id: i.tender.method === 'bank' ? i.tender.accountId : null,
        reference_no: i.referenceNo, paid_by: ctx.me.id, paid_at: ctx.at,
      })
      const ref = { type: 'supplier_payment', id: pid }
      const out = await moveMoney(ctx, i.tender, -i.tender.paise, 'other', { ...ref, note: s.name })
      const lines = await moveSupplier(ctx, s.id, { type: 'payment', paise: -i.tender.paise, method: i.tender.method, ref, note: i.note ?? (i.tender.paise > s.balance_paise ? 'एडवांस दिया' : 'पैसे दिए') })
      await post(ctx, 'supplier_payment', pid, `${s.name} को पैसे दिए`, [out, ...lines])
      await audit(ctx, 'supplier_pay', 'supplier', s.id, { new: i.tender })
    },
  }),

  'purchase.create': command({
    perm: ['purchase.manage'],
    schema: z.object({
      supplierUuid: uuid.nullish(), lines: z.array(purchaseLine).min(1, 'कम से कम एक सामान जोड़ें').max(300), discountPaise: paise.default(0), freightPaise: paise.default(0), otherPaise: paise.default(0),
      payments: z.array(tender).max(6).default([]), invoiceNo: optText(60), dueDate: optDate, orderUuid: uuid.nullish(), attachmentId: id.nullish(), note: optText(255),
    }),
    async run(ctx, i) {
      const s = i.supplierUuid ? await byUuid(ctx, 'suppliers', i.supplierUuid, 'सप्लायर') : null
      await own(ctx, 'attachments', i.attachmentId, 'बिल की फोटो')
      const subtotal = i.lines.reduce((t, l) => t + l.linePaise, 0)
      const tax = i.lines.reduce((t, l) => t + l.taxPaise, 0)
      const total = subtotal + tax - i.discountPaise + i.freightPaise + i.otherPaise
      const paid = sum(i.payments)
      const credit = total - paid
      if (i.discountPaise > subtotal) throw new UserError('छूट बिल से ज़्यादा है')
      if (credit < 0) throw new UserError('ज़्यादा पैसे लिखे हैं')
      if (credit > 0 && !s) throw new UserError('उधार माल के लिए सप्लायर चुनें')
      if (s && i.invoiceNo && (await one(ctx, 'SELECT 1 FROM purchase_invoices WHERE supplier_id=? AND supplier_invoice_no=?', [s.id, i.invoiceNo])))
        throw new UserError('यह बिल नंबर पहले चढ़ चुका है')
      const gst = ctx.settings.gst_enabled === '1'
      const no = await nextNo(ctx, 'purchase', 'PU')
      const pid = await insert(ctx, 'purchase_invoices', {
        uuid: ctx.id, shop_id: ctx.me.shopId, supplier_id: s?.id ?? null, purchase_no: no, supplier_invoice_no: i.invoiceNo, invoice_date: ctx.date, due_date: i.dueDate, subtotal_paise: subtotal, discount_paise: i.discountPaise,
        tax_paise: tax, freight_paise: i.freightPaise, other_charges_paise: i.otherPaise, total_paise: total, paid_paise: paid, status: credit === 0 ? 'paid' : paid > 0 ? 'partially_paid' : 'posted',
        bill_attachment_id: i.attachmentId ?? null, note: i.note, created_by: ctx.me.id, created_at: ctx.at,
      })
      // Freight, discount (and tax, when it cannot be claimed back) become part of the goods' cost.
      const extra = i.freightPaise + i.otherPaise - i.discountPaise
      let left = extra
      let stock = 0
      for (const [n, l] of i.lines.entries()) {
        const p = await byUuid(ctx, 'products', l.productUuid, 'सामान')
        const share = n === i.lines.length - 1 ? left : Math.round((extra * l.linePaise) / subtotal)
        left -= share
        const landed = l.linePaise + share + (gst ? 0 : l.taxPaise)
        const got = l.qtyBase + l.freeQtyBase
        const itemId = await insert(ctx, 'purchase_invoice_items', {
          purchase_invoice_id: pid, product_id: p.id, unit_id: p.sale_unit_id, qty: got / unitsPer(modeOf(p)), base_qty: got, rate_paise: Math.round((l.linePaise * unitsPer(modeOf(p))) / l.qtyBase),
          tax_paise: l.taxPaise, landed_cost_paise: landed, batch_no: l.batchNo, expiry_date: l.expiryDate, qty_label: l.qtyLabel,
        })
        const { qtyAfter } = await moveStock(ctx, p, { type: 'purchase', qty: got, valuePaise: landed, refType: 'purchase', refId: pid })
        stock += landed
        // What was sold before these goods were written down has already left this batch.
        const kept = Math.max(0, Math.min(got, qtyAfter))
        if (l.expiryDate || l.batchNo)
          await insert(ctx, 'product_batches', {
            product_id: p.id, batch_no: l.batchNo, mfg_date: l.mfgDate, expiry_date: l.expiryDate, qty_received: got, qty_remaining: kept, ...(kept > 0 ? {} : { status: 'exhausted' }),
            unit_cost_paise: Math.round((landed * unitsPer(modeOf(p))) / got), purchase_invoice_item_id: itemId,
          })
        const rate = Math.round((landed * unitsPer(modeOf(p))) / got)
        if (rate !== p.purchase_price_paise) {
          await insert(ctx, 'price_history', { product_id: p.id, field: 'purchase', old_price_paise: p.purchase_price_paise, new_price_paise: rate, changed_by: ctx.me.id, reason: no, changed_at: new Date() })
          await exec(ctx, 'UPDATE products SET purchase_price_paise=?, default_supplier_id=COALESCE(?, default_supplier_id) WHERE id=?', [rate, s?.id ?? null, p.id])
        }
        if (gst && l.taxPaise) {
          const half = Math.floor(l.taxPaise / 2)
          await insert(ctx, 'tax_transaction_details', { shop_id: ctx.me.shopId, source_type: 'purchase', source_id: pid, hsn_code: p.hsn_code, taxable_paise: l.linePaise, rate_bp: Math.round((l.taxPaise * 10000) / l.linePaise), cgst_paise: l.taxPaise - half, sgst_paise: half })
        }
      }
      const ref = { type: 'purchase', id: pid, no }
      const lines: Line[] = await moveTenders(ctx, i.payments, -1, ref)
      if (s && credit > 0) lines.push(...(await moveSupplier(ctx, s.id, { type: 'purchase', paise: credit, ref, note: `खरीद ${no}` })))
      await post(ctx, 'purchase', pid, `माल खरीदा ${no}`, [dr('1200', stock), dr('1310', gst ? tax : 0), ...lines])
      await insert(ctx, 'purchase_receipts', { shop_id: ctx.me.shopId, purchase_invoice_id: pid, received_by: ctx.me.id, received_at: ctx.at })
      if (i.orderUuid) {
        const o = await byUuid(ctx, 'purchase_orders', i.orderUuid, 'ऑर्डर')
        await exec(ctx, `UPDATE purchase_orders SET status='received' WHERE id=?`, [o.id])
        await exec(ctx, 'UPDATE purchase_invoices SET purchase_order_id=? WHERE id=?', [o.id, pid])
      }
      return { purchaseNo: no, totalPaise: total }
    },
  }),

  'purchase.return': command({
    perm: ['purchase.manage'],
    schema: z.object({ purchaseUuid: uuid, productUuid: uuid, qtyBase: qty, amountPaise: paise, refund: z.union([money, z.object({ method: z.literal('khata') })]), reason: optText(255) }),
    async run(ctx, i) {
      const pu = await byUuid(ctx, 'purchase_invoices', i.purchaseUuid, 'खरीद')
      const p = await byUuid(ctx, 'products', i.productUuid, 'सामान')
      const bought = (await one(ctx, 'SELECT COALESCE(SUM(base_qty),0) q FROM purchase_invoice_items WHERE purchase_invoice_id=? AND product_id=?', [pu.id, p.id]))!.q
      const gone = (await one(ctx, 'SELECT COALESCE(SUM(base_qty),0) q FROM purchase_returns WHERE purchase_invoice_id=? AND product_id=?', [pu.id, p.id]))!.q
      const have = (await one(ctx, 'SELECT qty_on_hand q FROM inventory_balances WHERE product_id=?', [p.id]))?.q ?? 0
      if (i.qtyBase > bought - gone) throw new UserError('इस खरीद में इतना माल नहीं आया था')
      if (i.qtyBase > have) throw new UserError('इतना माल दुकान में नहीं है')
      if (i.refund.method === 'khata' && !pu.supplier_id) throw new UserError('सप्लायर नहीं है, पैसे वापस लें')
      const rid = await insert(ctx, 'purchase_returns', { uuid: ctx.id, shop_id: ctx.me.shopId, supplier_id: pu.supplier_id, purchase_invoice_id: pu.id, product_id: p.id, base_qty: i.qtyBase, amount_paise: i.amountPaise, reason: i.reason, created_by: ctx.me.id })
      const m = await moveStock(ctx, p, { type: 'purchase_return', qty: -i.qtyBase, refType: 'purchase_return', refId: rid })
      await consumeBatches(ctx, p.id, i.qtyBase, true)
      const ref = { type: 'purchase_return', id: rid }
      const lines = i.refund.method === 'khata'
        ? await moveSupplier(ctx, pu.supplier_id, { type: 'return', paise: -i.amountPaise, ref, note: `${p.name_hi} वापस` })
        : [await moveMoney(ctx, i.refund, i.amountPaise, 'refund', ref)]
      await post(ctx, 'purchase_return', rid, `${p.name_hi}: सप्लायर को वापस`, [...lines, cr('1200', m.value), dr('5000', m.value - i.amountPaise)])
      await audit(ctx, 'purchase_return', 'purchase', pu.id, { new: { product: p.name_hi, qty: i.qtyBase, amount: i.amountPaise }, reason: i.reason ?? undefined })
    },
  }),

  'order.create': command({
    perm: ['purchase.manage'],
    schema: z.object({ supplierUuid: uuid, items: z.array(z.object({ productUuid: uuid, qtyBase: qty })).min(1).max(300), expectedDate: optDate, note: optText(255) }),
    async run(ctx, i) {
      const s = await byUuid(ctx, 'suppliers', i.supplierUuid, 'सप्लायर')
      const no = await nextNo(ctx, 'po', 'PO')
      const oid = await insert(ctx, 'purchase_orders', { uuid: ctx.id, shop_id: ctx.me.shopId, supplier_id: s.id, po_number: no, status: 'sent', expected_date: i.expectedDate, note: i.note, created_by: ctx.me.id, created_at: ctx.at })
      let total = 0
      for (const it of i.items) {
        const p = await byUuid(ctx, 'products', it.productUuid, 'सामान')
        const n = it.qtyBase / unitsPer(modeOf(p))
        total += Math.round(n * p.purchase_price_paise)
        await insert(ctx, 'purchase_order_items', { purchase_order_id: oid, product_id: p.id, unit_id: p.sale_unit_id, qty: n, rate_paise: p.purchase_price_paise })
      }
      await exec(ctx, 'UPDATE purchase_orders SET total_paise=? WHERE id=?', [total, oid])
      return { orderNo: no }
    },
  }),

  'order.cancel': command({
    perm: ['purchase.manage'],
    schema: z.object({ orderUuid: uuid }),
    async run(ctx, i) {
      const o = await byUuid(ctx, 'purchase_orders', i.orderUuid, 'ऑर्डर')
      if (o.status === 'received') throw new UserError('माल आ चुका है')
      await exec(ctx, `UPDATE purchase_orders SET status='cancelled' WHERE id=?`, [o.id])
    },
  }),
}
