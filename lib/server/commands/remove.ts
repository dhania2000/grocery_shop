import { z } from 'zod'
import { UserError } from '../errors'
import { audit, byUuid, can, command, dr, exec, moveCustomer, moveMoney, moveSupplier, one, post, rows, type Ctx, type Line } from '../engine'
import { needLibrary } from '../library'
import { adjust } from './stock'
import { id, text, uuid } from './shared'

/**
 * Taking things out of the shop. Whatever a bill, a khata or the books point at is only put away (deleted_at) and can be
 * brought back; a wrong payment or credit is cancelled by an opposite entry. Only things nothing points at are really deleted.
 */
const WHAT = { product: ['products', 'सामान'], customer: ['customers', 'ग्राहक'], supplier: ['suppliers', 'सप्लायर'] } as const
const reason = text(255).min(3, 'कारण लिखें')
const inUse = (e: unknown) => ['ER_ROW_IS_REFERENCED_2', 'ER_ROW_IS_REFERENCED'].includes((e as { code?: string }).code ?? '')

/** Deletes the row when nothing points at it; otherwise says so and leaves it to be switched off. */
async function drop(ctx: Ctx, sqls: [string, unknown[]][]) {
  await exec(ctx, 'SAVEPOINT remove_row')
  try { for (const [sql, args] of sqls) await exec(ctx, sql, args); return true } catch (e) {
    if (!inUse(e)) throw e
    await exec(ctx, 'ROLLBACK TO SAVEPOINT remove_row')
    return false
  }
}

export const removeCommands = {
  'product.delete': command({
    perm: ['product.manage'],
    schema: z.object({ uuids: z.array(uuid).min(1).max(500), /** Yes: what is left on the shelf is written off as a loss. */ writeOff: z.boolean().default(false) }),
    async run(ctx, i) {
      for (const [n, u] of [...new Set(i.uuids)].entries()) {
        const p = await byUuid(ctx, 'products', u, 'सामान')
        if (p.deleted_at) continue
        const left = Number((await one(ctx, 'SELECT qty_on_hand q FROM inventory_balances WHERE product_id=?', [p.id]))?.q ?? 0)
        if (left !== 0) {
          if (!can(ctx, 'stock.adjust')) throw new UserError(`"${p.name_hi}" का माल बचा है। माल घटाने की अनुमति आपको नहीं है।`)
          if (!i.writeOff) throw new UserError(`"${p.name_hi}" का माल बचा है। पहले हाँ करें कि बचा माल हिसाब से हटाना है।`)
          await adjust(ctx, p, -left, 'correction', 'सामान हटाया', `del${n}`)
        }
        await exec(ctx, 'UPDATE products SET deleted_at=UTC_TIMESTAMP(), is_active=0, is_favorite=0, version=version+1 WHERE id=?', [p.id])
        await audit(ctx, 'product_delete', 'product', p.id, { old: { name: p.name_hi, stock: left } })
      }
      return { count: i.uuids.length }
    },
  }),

  'customer.delete': command({
    perm: ['customer.manage'],
    schema: z.object({ uuid }),
    async run(ctx, i) {
      const c = await byUuid(ctx, 'customers', i.uuid, 'ग्राहक')
      if (c.deleted_at) return
      if (c.balance_paise || c.temp_balance_paise || c.monthly_balance_paise) throw new UserError(c.balance_paise < 0 ? 'ग्राहक का जमा पैसा आपके पास है। पहले हिसाब शून्य करें।' : 'इस ग्राहक का उधार बाकी है। पहले हिसाब शून्य करें।')
      if (await one(ctx, `SELECT 1 FROM service_requests WHERE customer_id=? AND status NOT IN ('delivered','cancelled','refunded') LIMIT 1`, [c.id])) throw new UserError('इस ग्राहक का ऑनलाइन काम चल रहा है। पहले उसे पूरा या रद्द करें।')
      await exec(ctx, 'UPDATE customers SET deleted_at=UTC_TIMESTAMP(), is_active=0, version=version+1 WHERE id=?', [c.id])
      await audit(ctx, 'customer_delete', 'customer', c.id, { old: { name: c.name } })
    },
  }),

  'supplier.delete': command({
    perm: ['purchase.manage', 'supplier.pay'],
    schema: z.object({ uuid }),
    async run(ctx, i) {
      const s = await byUuid(ctx, 'suppliers', i.uuid, 'सप्लायर')
      if (s.deleted_at) return
      if (s.balance_paise) throw new UserError(s.balance_paise > 0 ? 'इस सप्लायर को पैसे देने बाकी हैं। पहले हिसाब शून्य करें।' : 'इस सप्लायर को एडवांस दिया हुआ है। पहले हिसाब शून्य करें।')
      if (await one(ctx, `SELECT 1 FROM purchase_orders WHERE supplier_id=? AND status IN ('draft','sent','partial') LIMIT 1`, [s.id])) throw new UserError('इस सप्लायर का ऑर्डर आना बाकी है। पहले उसे रद्द करें।')
      await exec(ctx, 'UPDATE products SET default_supplier_id=NULL WHERE default_supplier_id=? AND shop_id=?', [s.id, ctx.me.shopId])
      await exec(ctx, 'UPDATE suppliers SET deleted_at=UTC_TIMESTAMP(), is_active=0, version=version+1 WHERE id=?', [s.id])
      await audit(ctx, 'supplier_delete', 'supplier', s.id, { old: { name: s.name } })
    },
  }),

  /** Brings back what was put away, with all its history. Stock that was written off stays written off. */
  'item.restore': command({
    perm: ['product.manage', 'customer.manage', 'purchase.manage', 'supplier.pay'],
    schema: z.object({ kind: z.enum(['product', 'customer', 'supplier']), uuids: z.array(uuid).min(1).max(500) }),
    async run(ctx, i) {
      if (!(i.kind === 'product' ? can(ctx, 'product.manage') : i.kind === 'customer' ? can(ctx, 'customer.manage') : can(ctx, 'purchase.manage') || can(ctx, 'supplier.pay'))) throw new UserError('आपको यह काम करने की अनुमति नहीं है')
      const [table, label] = WHAT[i.kind]
      for (const u of i.uuids) {
        const r = await byUuid(ctx, table, u, label)
        if (r.merged_into_id) throw new UserError('यह खाता दूसरे खाते में मिल चुका है')
        if (i.kind === 'product' && (await one(ctx, 'SELECT 1 FROM products WHERE shop_id=? AND name_hi=? AND deleted_at IS NULL AND id<>?', [ctx.me.shopId, r.name_hi, r.id]))) throw new UserError(`"${r.name_hi}" नाम का सामान पहले से है`)
        await exec(ctx, `UPDATE ${table} SET deleted_at=NULL, is_active=1, version=version+1 WHERE id=?`, [r.id])
        await audit(ctx, `${i.kind}_restore`, i.kind, r.id, { new: { name: r.name_hi ?? r.name } })
      }
    },
  }),

  /** A family or a type this shop made itself. Shared ones can only be hidden. */
  'group.delete': command({
    perm: ['product.manage'],
    schema: z.object({ uuid }),
    async run(ctx, i) {
      await needLibrary()
      const g = await one(ctx, 'SELECT * FROM catalog_groups WHERE uuid=? AND shop_id=? AND master_id IS NULL', [i.uuid, ctx.me.shopId])
      if (!g) throw new UserError('सिर्फ अपना बनाया हुआ हटा सकते हैं। सबकी सूची वाले को छुपा सकते हैं।')
      const ids = [...(await rows(ctx, 'SELECT id FROM catalog_groups WHERE parent_id=? AND shop_id=?', [g.id, ctx.me.shopId])).map((r) => r.id as number), g.id as number]
      if (await one(ctx, 'SELECT 1 FROM products WHERE group_id IN (?) AND deleted_at IS NULL LIMIT 1', [ids])) throw new UserError('इसमें सामान है। पहले सामान हटाएँ या दूसरी जगह रखें।')
      await exec(ctx, 'UPDATE products SET group_id=NULL, master_variant_id=NULL WHERE group_id IN (?) AND shop_id=?', [ids, ctx.me.shopId])
      await exec(ctx, 'DELETE FROM catalog_reviews WHERE group_id IN (?)', [ids])
      await exec(ctx, 'DELETE FROM catalog_groups WHERE id IN (?) ORDER BY parent_id IS NULL', [ids])
      await audit(ctx, 'group_delete', 'catalog_group', g.id, { old: { name: g.name_hi } })
    },
  }),

  /** kept: true = old work points at it, so it was switched off instead. */
  'service.delete': command({
    perm: ['settings.manage'],
    schema: z.object({ id }),
    async run(ctx, i) {
      const s = await one(ctx, 'SELECT * FROM service_catalog WHERE id=? AND shop_id=?', [i.id, ctx.me.shopId])
      if (!s) throw new UserError('सेवा नहीं मिली')
      const gone = await drop(ctx, [['DELETE FROM service_pricing WHERE service_id=?', [s.id]], ['DELETE FROM service_catalog WHERE id=?', [s.id]]])
      if (!gone) await exec(ctx, 'UPDATE service_catalog SET is_active=0 WHERE id=?', [s.id])
      await audit(ctx, 'service_delete', 'service_catalog', s.id, { old: { name: s.name_hi } })
      return { kept: !gone }
    },
  }),

  'provider.delete': command({
    perm: ['settlement.manage'],
    schema: z.object({ id }),
    async run(ctx, i) {
      const p = await one(ctx, 'SELECT * FROM banking_providers WHERE id=? AND shop_id=?', [i.id, ctx.me.shopId])
      if (!p) throw new UserError('कंपनी नहीं मिली')
      if (await one(ctx, 'SELECT 1 FROM wallet_accounts WHERE provider_id=? AND balance_paise<>0 LIMIT 1', [p.id])) throw new UserError('इस कंपनी के वॉलेट में पैसे हैं, पहले दूसरी जगह भेजें')
      const gone = await drop(ctx, [['DELETE FROM commission_rates WHERE provider_id=?', [p.id]], ['DELETE FROM wallet_accounts WHERE provider_id=?', [p.id]], ['DELETE FROM banking_providers WHERE id=?', [p.id]]])
      if (!gone) { await exec(ctx, 'UPDATE banking_providers SET is_active=0 WHERE id=?', [p.id]); await exec(ctx, 'UPDATE wallet_accounts SET is_active=0 WHERE provider_id=?', [p.id]) }
      await audit(ctx, 'provider_delete', 'provider', p.id, { old: { name: p.name } })
      return { kept: !gone }
    },
  }),

  'rate.delete': command({
    perm: ['settlement.manage'],
    schema: z.object({ id }),
    async run(ctx, i) {
      const r = await one(ctx, 'SELECT r.* FROM commission_rates r JOIN banking_providers p ON p.id=r.provider_id WHERE r.id=? AND p.shop_id=?', [i.id, ctx.me.shopId])
      if (!r) throw new UserError('रेट नहीं मिला')
      await exec(ctx, 'DELETE FROM commission_rates WHERE id=?', [r.id])
      await audit(ctx, 'rate_delete', 'commission_rate', r.id, { old: r })
    },
  }),

  'account.delete': command({
    perm: ['account.manage'],
    schema: z.object({ kind: z.enum(['bank', 'wallet']), id }),
    async run(ctx, i) {
      const table = i.kind === 'bank' ? 'bank_accounts' : 'wallet_accounts'
      const a = await one(ctx, `SELECT * FROM ${table} WHERE id=? AND shop_id=?`, [i.id, ctx.me.shopId])
      if (!a) throw new UserError('खाता नहीं मिला')
      if (a.balance_paise) throw new UserError('खाते में पैसे हैं, पहले दूसरी जगह भेजें')
      const gone = await drop(ctx, [[`DELETE FROM ${table} WHERE id=?`, [a.id]]])
      if (!gone) await exec(ctx, `UPDATE ${table} SET is_active=0 WHERE id=?`, [a.id])
      await audit(ctx, 'account_delete', i.kind, a.id, { old: { name: a.name ?? a.account_label } })
      return { kept: !gone }
    },
  }),

  /** Only a job title the shop made itself, and only when nobody holds it. */
  'role.delete': command({
    perm: ['user.manage'],
    schema: z.object({ code: z.string().regex(/^[a-z0-9_]{1,40}$/) }),
    async run(ctx, i) {
      const r = await one(ctx, 'SELECT * FROM roles WHERE code=? AND shop_id=? AND is_system=0', [i.code, ctx.me.shopId])
      if (!r) throw new UserError('यह काम ऐप के साथ आया है, इसे नहीं हटा सकते')
      if (await one(ctx, 'SELECT 1 FROM role_assignments a JOIN users u ON u.id=a.user_id WHERE a.role_id=? AND u.deleted_at IS NULL LIMIT 1', [r.id])) throw new UserError('यह काम किसी कर्मचारी को दिया हुआ है। पहले उस कर्मचारी को हटाएँ।')
      await exec(ctx, 'DELETE FROM role_assignments WHERE role_id=?', [r.id])
      await exec(ctx, 'DELETE FROM roles WHERE id=?', [r.id])
      await audit(ctx, 'role_delete', 'role', r.id, { old: { name: r.name_hi } })
    },
  }),

  /** A credit or a payment written by mistake. The wrong entry stays visible; an opposite one takes it out of the balance and the cash. */
  'credit.reverse': command({
    perm: ['credit.write_off'],
    schema: z.object({ entryUuid: uuid, reason }),
    async run(ctx, i) {
      const e = await byUuid(ctx, 'customer_credit_transactions', i.entryUuid, 'एंट्री')
      const c = (await one(ctx, 'SELECT * FROM customers WHERE id=?', [e.customer_id]))!
      if (c.merged_into_id) throw new UserError('यह खाता दूसरे खाते में मिल चुका है')
      if (e.txn_type === 'quick_credit') {
        if (await one(ctx, `SELECT 1 FROM customer_credit_transactions WHERE customer_id=? AND ref_type='credit_undo' AND ref_id=? LIMIT 1`, [c.id, e.id])) throw new UserError('यह एंट्री पहले ही हट चुकी है')
        const lines = await moveCustomer(ctx, c.id, { type: 'reversal', khata: e.khata, paise: -e.amount_paise, settle: [e.id], ref: { type: 'credit_undo', id: e.id }, note: `उधार हटाया: ${i.reason}` })
        await post(ctx, 'credit_undo', e.id, `${c.name}: उधार हटाया`, [...lines, dr('4000', e.amount_paise)])
      } else if (e.txn_type === 'payment' && e.ref_type === 'customer_payment') {
        const p = (await one(ctx, 'SELECT * FROM customer_payments WHERE id=? FOR UPDATE', [e.ref_id]))!
        if (p.status === 'reversed') throw new UserError('यह एंट्री पहले ही हट चुकी है')
        const back = await moveMoney(ctx, { method: p.method, accountId: p.bank_account_id }, -p.amount_paise, 'other', { type: 'payment_undo', id: p.id, note: `${c.name}: पैसे मिले हटाया` })
        const lines: Line[] = []
        for (const r of await rows(ctx, `SELECT khata, amount_paise FROM customer_credit_transactions WHERE customer_id=? AND txn_type='payment' AND ref_type='customer_payment' AND ref_id=?`, [c.id, p.id]))
          lines.push(...(await moveCustomer(ctx, c.id, { type: 'reversal', khata: r.khata, paise: -r.amount_paise, ref: { type: `payment_undo_${r.khata}`, id: p.id }, note: `पैसे मिले हटाया: ${i.reason}` })))
        await post(ctx, 'payment_undo', p.id, `${c.name}: पैसे मिले हटाया`, [back, ...lines])
        await exec(ctx, `UPDATE customer_payments SET status='reversed' WHERE id=?`, [p.id])
      } else throw new UserError(e.ref_type === 'sale' ? 'बिल को "पुराने बिल" से रद्द करें' : 'इस एंट्री को यहाँ से नहीं हटा सकते')
      await audit(ctx, 'credit_reverse', 'customer', c.id, { old: { type: e.txn_type, paise: e.amount_paise }, reason: i.reason })
    },
  }),

  'supplier.reverse': command({
    perm: ['supplier.pay'],
    schema: z.object({ entryUuid: uuid, reason }),
    async run(ctx, i) {
      const e = await byUuid(ctx, 'supplier_ledger', i.entryUuid, 'एंट्री')
      if (e.txn_type !== 'payment' || e.ref_type !== 'supplier_payment') throw new UserError('इस एंट्री को यहाँ से नहीं हटा सकते')
      const p = (await one(ctx, 'SELECT * FROM supplier_payments WHERE id=? FOR UPDATE', [e.ref_id]))!
      if (p.status === 'reversed') throw new UserError('यह एंट्री पहले ही हट चुकी है')
      if (p.method === 'wallet') throw new UserError('वॉलेट से दिए पैसे "हिसाब ठीक करें" से बदलें')
      const s = (await one(ctx, 'SELECT * FROM suppliers WHERE id=?', [e.supplier_id]))!
      const back = await moveMoney(ctx, { method: p.method, accountId: p.bank_account_id }, p.amount_paise, 'other', { type: 'spayment_undo', id: p.id, note: `${s.name}: पैसे दिए हटाया` })
      const lines = await moveSupplier(ctx, s.id, { type: 'reversal', paise: p.amount_paise, ref: { type: 'spayment_undo', id: p.id }, note: `पैसे दिए हटाया: ${i.reason}` })
      await post(ctx, 'spayment_undo', p.id, `${s.name}: पैसे दिए हटाया`, [back, ...lines])
      await exec(ctx, `UPDATE supplier_payments SET status='reversed' WHERE id=?`, [p.id])
      await audit(ctx, 'supplier_reverse', 'supplier', s.id, { old: p.amount_paise, reason: i.reason })
    },
  }),
}
