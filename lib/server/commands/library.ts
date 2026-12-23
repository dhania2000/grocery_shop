import { z } from 'zod'
import { netLabel } from '@/lib/library'
import { UserError } from '../errors'
import { audit, byUuid, command, consumeBatches, exec, insert, modeOf, moveStock, one, rows, type Ctx, type Row } from '../engine'
import { needLibrary } from '../library'
import { HOST_SHOP } from '../mysql'
import { id, optText, qty, text, uuid } from './shared'

const MODES = { weight: 'loose_weight', volume: 'loose_volume', packed: 'packed' } as const

/** A parent or type this shop may use: its own or a shared one. Another shop's is "not found". */
export async function groupOf(ctx: Ctx, uuid: string): Promise<Row> {
  await needLibrary()
  const g = await one(ctx, 'SELECT * FROM catalog_groups WHERE uuid=? AND master_id IS NULL AND (shop_id IS NULL OR shop_id=?)', [uuid, ctx.me.shopId])
  if (!g) throw new UserError('मुख्य सामान या प्रकार नहीं मिला')
  return g
}

/** What is physically inside: 3 packets of 500 g = 1500 g. null = nobody has written what a packet holds. */
const inside = (p: Row, q: number) => (modeOf(p) === 'packed' ? (p.net_qty ? { unit: p.net_unit as string, qty: q * Number(p.net_qty) } : null) : { unit: p.base_unit_code as string, qty: q })

export const libraryCommands = {
  /** Makes or changes a parent product or a type. A shared one is never changed: the shop gets its own wording for it. */
  'group.save': command({
    perm: ['product.manage'],
    schema: z.object({
      uuid: uuid.nullish(), level: z.enum(['parent', 'type']), parentUuid: uuid.nullish(), nameHi: text(150).min(1, 'नाम डालें'), nameEn: optText(150), roman: optText(150), aliases: z.array(text(120)).max(30).default([]),
      category: text(100).default('अन्य सामान'), description: optText(500), image: optText(500), mode: z.enum(['weight', 'volume', 'packed']).default('packed'), active: z.boolean().default(true),
    }),
    async run(ctx, i) {
      await needLibrary()
      const g = i.uuid ? await groupOf(ctx, i.uuid) : null
      if (g && g.level !== i.level) throw new UserError('यह नहीं बदल सकते')
      const parent = i.level === 'type' ? await groupOf(ctx, i.parentUuid ?? '') : null
      if (parent && parent.level !== 'parent') throw new UserError('प्रकार को मुख्य सामान के अंदर ही रखें')
      const mine = g && !g.shop_id ? await one(ctx, 'SELECT * FROM catalog_groups WHERE shop_id=? AND master_id=?', [ctx.me.shopId, g.id]) : g
      // Looks at names the shop really sees: its own wording first, the shared one otherwise.
      const same = await one(ctx, `SELECT 1 FROM catalog_groups g LEFT JOIN catalog_groups o ON o.master_id=g.id AND o.shop_id=? WHERE g.master_id IS NULL AND (g.shop_id IS NULL OR g.shop_id=?) AND g.level=? AND COALESCE(o.name_hi,g.name_hi)=? AND COALESCE(o.is_active,g.is_active)=1 AND g.id<>? ${parent ? 'AND COALESCE(o.parent_id,g.parent_id)=?' : ''} LIMIT 1`,
        [ctx.me.shopId, ctx.me.shopId, i.level, i.nameHi, g?.id ?? 0, ...(parent ? [parent.id] : [])])
      if (same && i.active) throw new UserError(`"${i.nameHi}" पहले से है`)
      const data = {
        parent_id: parent?.id ?? null, category: parent ? parent.category : i.category, name_hi: i.nameHi, name_en: i.nameEn, name_roman: i.roman, aliases: JSON.stringify([...new Set(i.aliases.filter(Boolean))]), description: i.description, image: i.image, sell_mode: MODES[i.mode], is_active: i.active,
      }
      const old = mine ?? g
      if (mine) await exec(ctx, 'UPDATE catalog_groups SET ? WHERE id=?', [data, mine.id])
      else await insert(ctx, 'catalog_groups', { ...data, uuid: ctx.id, shop_id: ctx.me.shopId, master_id: g?.id ?? null, level: i.level, sort_order: g?.sort_order ?? 5000, created_by: ctx.me.id, created_at: ctx.at })
      await audit(ctx, g ? (old!.is_active && !i.active ? 'group_archive' : 'group_update') : 'group_create', 'catalog_group', g?.id ?? null, { old: old ? { name: old.name_hi, parent: old.parent_id, active: !!old.is_active } : undefined, new: { name: i.nameHi, parent: parent?.name_hi, active: i.active } })
      return { uuid: g?.uuid ?? ctx.id }
    },
  }),

  /** Puts items the shop already has into a family. Nothing but the link changes: stock, price and history stay as they are. */
  'product.group': command({
    perm: ['product.manage'],
    schema: z.object({ items: z.array(z.object({ productUuid: uuid, groupUuid: uuid.nullable() })).min(1).max(2000) }),
    async run(ctx, i) {
      for (const it of i.items) {
        const p = await byUuid(ctx, 'products', it.productUuid, 'सामान')
        const g = it.groupUuid ? await groupOf(ctx, it.groupUuid) : null
        await exec(ctx, 'UPDATE products SET group_id=?, master_variant_id=IF(group_id<=>?, master_variant_id, NULL), version=version+1 WHERE id=?', [g?.id ?? null, g?.id ?? null, p.id])
        await audit(ctx, 'product_group', 'product', p.id, { old: { group: p.group_id }, new: { group: g?.id ?? null, name: g?.name_hi } })
      }
      return { count: i.items.length }
    },
  }),

  /** Loose goods filled into packets, or a packet opened into loose goods. The only way stock crosses from one variant to another. */
  'stock.repack': command({
    perm: ['stock.adjust'],
    schema: z.object({ fromUuid: uuid, fromQty: qty, toUuid: uuid, toQty: qty, note: optText(200) }),
    async run(ctx, i) {
      await needLibrary()
      const [a, b] = [await byUuid(ctx, 'products', i.fromUuid, 'सामान'), await byUuid(ctx, 'products', i.toUuid, 'सामान')]
      if (a.id === b.id) throw new UserError('दो अलग सामान चुनें')
      const fam = async (p: Row) => (p.group_id ? (await one(ctx, 'SELECT COALESCE(o.parent_id, g.parent_id, g.id) f FROM catalog_groups g LEFT JOIN catalog_groups o ON o.master_id=g.id AND o.shop_id=? WHERE g.id=?', [ctx.me.shopId, p.group_id]))!.f : null)
      const f = await fam(a)
      if (!f || f !== (await fam(b))) throw new UserError('दोनों एक ही मुख्य सामान के होने चाहिए')
      for (const [p, q] of [[a, i.fromQty], [b, i.toQty]] as const) if (modeOf(p) === 'packed' && !Number.isInteger(q)) throw new UserError('पैकेट पूरे गिनती में लिखें')
      const [x, y] = [inside(a, i.fromQty), inside(b, i.toQty)]
      if (!x || !y) throw new UserError('पहले लिखें कि एक पैकेट में कितना माल आता है')
      if (x.unit !== y.unit) throw new UserError('दोनों की नाप अलग है')
      if (y.qty > x.qty + 0.001) throw new UserError(`${netLabel(x.qty, x.unit)} माल से ${netLabel(y.qty, y.unit)} नहीं बन सकता`)
      const have = Number((await one(ctx, 'SELECT qty_on_hand q FROM inventory_balances WHERE product_id=?', [a.id]))?.q ?? 0)
      if (i.fromQty > have) throw new UserError('इतना माल दुकान में नहीं है')
      // The new goods keep the earliest date of what they were made from.
      const [first] = await rows(ctx, `SELECT expiry_date d FROM product_batches WHERE product_id=? AND qty_remaining>0 AND expiry_date IS NOT NULL AND status IN ('active','expired') ORDER BY expiry_date LIMIT 1`, [a.id])
      const note = `${a.name_hi} → ${b.name_hi}${i.note ? `: ${i.note}` : ''}`
      const out = await moveStock(ctx, a, { type: 'transfer', qty: -i.fromQty, refType: 'repack', refId: b.id, note })
      await consumeBatches(ctx, a.id, i.fromQty, true)
      const into = await moveStock(ctx, b, { type: 'transfer', qty: i.toQty, valuePaise: out.value, refType: 'repack', refId: a.id, note })
      if (first?.d) await insert(ctx, 'product_batches', { product_id: b.id, expiry_date: first.d, qty_received: i.toQty, qty_remaining: i.toQty, unit_cost_paise: Math.round((out.value * (modeOf(b) === 'packed' ? 1 : 1000)) / i.toQty) })
      await audit(ctx, 'stock_repack', 'product', a.id, { old: { from: a.name_hi, qty: i.fromQty }, new: { to: b.name_hi, qty: i.toQty, valuePaise: out.value, lost: Math.round((x.qty - y.qty) * 1000) / 1000 }, reason: i.note ?? undefined })
      return { left: out.qtyAfter, made: into.qtyAfter }
    },
  }),

  /** Offers a parent, type or variant this shop made to the shared library. Prices, stock and suppliers are never part of it. */
  'library.propose': command({
    perm: ['product.manage'],
    schema: z.object({ groupUuid: uuid.nullish(), productUuid: uuid.nullish() }).refine((x) => !!x.groupUuid !== !!x.productUuid, 'एक चीज़ चुनें'),
    async run(ctx, i) {
      await needLibrary()
      const g = i.groupUuid ? await groupOf(ctx, i.groupUuid) : null
      const p = i.productUuid ? await byUuid(ctx, 'products', i.productUuid, 'सामान') : null
      if (g && !g.shop_id) throw new UserError('यह पहले से सबकी सूची में है')
      if (p && (!p.group_id || p.master_variant_id)) throw new UserError(p.master_variant_id ? 'यह पहले से सबकी सूची में है' : 'पहले इसे किसी मुख्य सामान में रखें')
      if (await one(ctx, `SELECT 1 FROM catalog_reviews WHERE shop_id=? AND status='pending' AND (group_id=? OR product_id=?)`, [ctx.me.shopId, g?.id ?? 0, p?.id ?? 0])) throw new UserError('यह पहले ही भेजा जा चुका है')
      await insert(ctx, 'catalog_reviews', { shop_id: ctx.me.shopId, group_id: g?.id ?? null, product_id: p?.id ?? null, requested_by: ctx.me.id, created_at: ctx.at })
      await audit(ctx, 'library_propose', g ? 'catalog_group' : 'product', g?.id ?? p!.id, { new: { name: g?.name_hi ?? p!.name_hi } })
    },
  }),

  'library.decide': command({
    perm: ['settings.manage'],
    schema: z.object({ id, approve: z.boolean(), note: optText(255) }),
    async run(ctx, i) {
      await needLibrary()
      if (ctx.me.shopId !== HOST_SHOP) throw new UserError('सबकी सूची सिर्फ पहली दुकान का मालिक बदल सकता है')
      const r = await one(ctx, `SELECT * FROM catalog_reviews WHERE id=? AND status='pending' FOR UPDATE`, [i.id])
      if (!r) throw new UserError('यह पहले ही देखा जा चुका है')
      if (i.approve && r.group_id) {
        const g = (await one(ctx, 'SELECT g.*, p.shop_id owner FROM catalog_groups g LEFT JOIN catalog_groups p ON p.id=g.parent_id WHERE g.id=?', [r.group_id]))!
        if (g.level === 'type' && g.owner) throw new UserError('पहले इसका मुख्य सामान मंज़ूर करें')
        if (await one(ctx, 'SELECT 1 FROM catalog_groups WHERE shop_id IS NULL AND level=? AND name_hi=? AND parent_id<=>?', [g.level, g.name_hi, g.parent_id])) throw new UserError(`"${g.name_hi}" सबकी सूची में पहले से है`)
        // The row itself becomes shared, so everything already linked to it stays linked.
        await exec(ctx, 'UPDATE catalog_groups SET shop_id=NULL WHERE id=?', [g.id])
      }
      if (i.approve && r.product_id) {
        const p = (await one(ctx, 'SELECT p.*, g.shop_id owner, i.url FROM products p JOIN catalog_groups g ON g.id=p.group_id LEFT JOIN product_images i ON i.product_id=p.id AND i.is_primary=1 WHERE p.id=?', [r.product_id]))
        if (!p || p.owner) throw new UserError('पहले इसका मुख्य सामान और प्रकार मंज़ूर करें')
        const v = await insert(ctx, 'catalog_variants', { uuid: ctx.id, group_id: p.group_id, sell_mode: p.sell_mode, net_qty: p.net_qty, net_unit: p.net_unit, brand: p.brand, attributes: p.attributes, image: p.url, sort_order: 500 })
        await exec(ctx, 'UPDATE products SET master_variant_id=? WHERE id=?', [v, p.id])
      }
      await exec(ctx, 'UPDATE catalog_reviews SET status=?, note=?, decided_by=?, decided_at=UTC_TIMESTAMP() WHERE id=?', [i.approve ? 'approved' : 'rejected', i.note, ctx.me.id, r.id])
      await audit(ctx, i.approve ? 'library_approve' : 'library_reject', r.group_id ? 'catalog_group' : 'product', r.group_id ?? r.product_id, { reason: i.note ?? undefined })
    },
  }),
}
