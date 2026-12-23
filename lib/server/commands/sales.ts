import { z } from 'zod'
import { billTotals, lineAmount, taxInside } from '@/lib/core'
import { UserError } from '../errors'
import {
  audit, byUuid, can, command, consumeBatches, cr, dr, exec, insert, modeOf, moveCustomer, moveMoney, moveStock, need, nextNo, one, post,
  rows, type Ctx, type Line, type Row,
} from '../engine'
import { mobile, money, moveTenders, optDate, optText, paise, positive, qty, sum, tender, text, uuid } from './shared'

/** Selling price the server expects, including this customer's own price. */
async function priceOf(ctx: Ctx, p: Row, customerId: number | null) {
  if (customerId) {
    const own = await one(ctx, `SELECT price_paise FROM product_prices WHERE product_id=? AND customer_id=? AND price_type='customer'
        AND (valid_to IS NULL OR valid_to > ?) ORDER BY id DESC LIMIT 1`, [p.id, customerId, ctx.at])
    if (own) return own.price_paise as number
  }
  const offer = await one(ctx, `SELECT price_paise FROM product_prices WHERE product_id=? AND price_type='offer' AND (valid_from IS NULL OR valid_from <= ?)
      AND valid_to > ? ORDER BY id DESC LIMIT 1`, [p.id, ctx.at, ctx.at])
  return (offer?.price_paise ?? p.selling_price_paise) as number
}

const saleLine = z.object({
  productUuid: uuid.nullish(),
  name: text(150),
  qtyBase: qty,
  qtyLabel: text(40),
  byAmount: z.boolean().default(false),
  unitPricePaise: paise,
  discountPaise: paise.default(0),
  free: z.boolean().default(false),
  /** Only for items that are not in the catalogue. null = not known. */
  costPaise: paise.nullish(),
})

async function saleItems(ctx: Ctx, saleId: number) {
  return rows(ctx, 'SELECT * FROM sale_items WHERE sale_id=? ORDER BY id', [saleId])
}

export const salesCommands = {
  'sale.create': command({
    perm: ['sale.create'],
    schema: z.object({
      lines: z.array(saleLine).min(1, 'बिल खाली है').max(200),
      billDiscountPaise: paise.default(0),
      payments: z.array(tender).max(6).default([]),
      customerUuid: uuid.nullish(),
      dueDate: optDate,
      note: optText(255),
      cashReceivedPaise: paise.nullish(),
      igst: z.boolean().default(false),
    }),
    async run(ctx, i) {
      const customer = i.customerUuid ? await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक') : null
      if (i.billDiscountPaise > 0 || i.lines.some((l) => l.discountPaise > 0 || l.free)) need(ctx, 'sale.discount')

      const items: { p: Row | null; l: (typeof i.lines)[number]; overridden: boolean; mode: 'weight' | 'volume' | 'packed' }[] = []
      for (const l of i.lines) {
        if (!l.productUuid) {
          if (!l.name) throw new UserError('सामान का नाम डालें')
          items.push({ p: null, l, overridden: false, mode: 'packed' })
          continue
        }
        const p = await byUuid(ctx, 'products', l.productUuid, 'सामान')
        const expected = await priceOf(ctx, p, customer?.id ?? null)
        if (!l.free && l.unitPricePaise <= 0) throw new UserError(`${p.name_hi} का बेचने का भाव नहीं लिखा है`)
        const overridden = l.unitPricePaise !== expected
        if (overridden && !can(ctx, 'sale.price_override')) {
          // A phone that was offline may still carry the price that was right at that moment.
          const old = await one(ctx, `SELECT 1 FROM price_history WHERE product_id=? AND field='selling' AND old_price_paise=? AND changed_at > ?`, [p.id, l.unitPricePaise, ctx.at])
          if (!old) throw new UserError(`${p.name_hi} का भाव बदल गया है, बिल फिर से बनाएँ`)
        }
        items.push({ p, l, overridden, mode: modeOf(p) })
      }

      const calc = items.map(({ l, mode }) => ({ unitPricePaise: l.unitPricePaise, qtyBase: l.qtyBase, mode, discountPaise: l.discountPaise, free: l.free }))
      const t = billTotals(calc, i.billDiscountPaise, ctx.settings.round_bill_to_rupee === '1')
      const paid = sum(i.payments)
      const credit = t.total - paid
      if (credit < 0) throw new UserError('बिल से ज़्यादा पैसे लिखे हैं')
      if (credit > 0) {
        if (!customer) throw new UserError('उधार के लिए ग्राहक चुनें')
        need(ctx, 'credit.create')
      }

      // Tax is inside the selling price. The bill discount is shared out in proportion.
      const gst = ctx.settings.gst_enabled === '1'
      const rates = new Map((await rows(ctx, 'SELECT id, gst_rate_bp FROM tax_configurations WHERE shop_id=?', [ctx.me.shopId])).map((r) => [r.id, r.gst_rate_bp as number]))
      const lineTotals = calc.map(lineAmount)
      const taxes = items.map(({ p }, n) => {
        const bp = gst && p?.tax_config_id ? rates.get(p.tax_config_id) ?? 0 : 0
        const net = t.subtotal ? Math.round((lineTotals[n] * t.net) / t.subtotal) : 0
        return { bp, net, tax: taxInside(net, bp) }
      })
      const tax = taxes.reduce((s, x) => s + x.tax, 0)

      const invoiceNo = await nextNo(ctx, 'sale', 'AD')
      const saleId = await insert(ctx, 'sales', {
        uuid: ctx.id, shop_id: ctx.me.shopId, invoice_no: invoiceNo, customer_id: customer?.id ?? null, sale_type: gst ? 'gst_invoice' : items.every((x) => !x.p) ? 'misc' : 'retail',
        subtotal_paise: t.subtotal, item_discount_paise: i.lines.reduce((s, l) => s + l.discountPaise, 0), bill_discount_paise: t.subtotal - t.net, tax_paise: tax,
        round_off_paise: t.roundOff, total_paise: t.total, paid_paise: paid, credit_paise: credit, note: i.note, created_by: ctx.me.id, created_at: ctx.at,
        synced_at: ctx.offline ? new Date() : null, cash_received_paise: i.cashReceivedPaise ?? null,
        change_returned_paise: i.cashReceivedPaise ? Math.max(0, i.cashReceivedPaise - sum(i.payments.filter((p) => p.method === 'cash'))) : null,
      })

      let cost = 0
      let offBook = 0
      let unknown = false
      let short = false
      for (const [n, { p, l, overridden }] of items.entries()) {
        let lineCost: number | null = l.costPaise ?? null
        if (p) {
          const m = await moveStock(ctx, p, { type: 'sale', qty: -l.qtyBase, refType: 'sale', refId: saleId })
          lineCost = m.known ? m.value : null
          cost += m.value
          if (m.qtyAfter < 0) {
            short = true
            ctx.conflicts.push(`${invoiceNo}: ${p.name_hi} स्टॉक से ज़्यादा बिका`)
          }
          if ((await consumeBatches(ctx, p.id, l.qtyBase)) > 0) ctx.conflicts.push(`${invoiceNo}: ${p.name_hi} की तारीख निकल चुकी है`)
        } else if (lineCost !== null) offBook += lineCost
        if (lineCost === null) unknown = true
        await insert(ctx, 'sale_items', {
          sale_id: saleId, product_id: p?.id ?? null, item_name: p?.name_hi ?? l.name, qty_base: l.qtyBase, qty_display: l.qtyLabel, sold_by_amount: l.byAmount,
          unit_price_paise: l.unitPricePaise, discount_paise: l.discountPaise, tax_rate_bp: taxes[n].bp, tax_paise: taxes[n].tax, line_total_paise: lineTotals[n],
          unit_cost_paise: lineCost === null ? null : Math.round((lineCost * (p && modeOf(p) !== 'packed' ? 1000 : 1)) / l.qtyBase), line_cost_paise: lineCost, is_free: l.free, price_overridden: overridden,
        })
        if (gst && taxes[n].net) {
          const half = Math.floor(taxes[n].tax / 2)
          await insert(ctx, 'tax_transaction_details', {
            shop_id: ctx.me.shopId, source_type: 'sale', source_id: saleId, hsn_code: p?.hsn_code ?? null, taxable_paise: taxes[n].net - taxes[n].tax, rate_bp: taxes[n].bp,
            cgst_paise: i.igst ? 0 : taxes[n].tax - half, sgst_paise: i.igst ? 0 : half, igst_paise: i.igst ? taxes[n].tax : 0,
          })
        }
        if (overridden) await audit(ctx, 'price_override', 'sale', saleId, { old: p?.selling_price_paise, new: l.unitPricePaise, reason: p?.name_hi })
      }
      await exec(ctx, 'UPDATE sales SET cost_paise=?, has_unverified_cost=?, stock_conflict=? WHERE id=?', [cost + offBook, unknown, short, saleId])

      const ref = { type: 'sale', id: saleId, no: invoiceNo }
      const lines: Line[] = await moveTenders(ctx, i.payments, 1, ref)
      for (const p of i.payments) await insert(ctx, 'sale_payments', { sale_id: saleId, method: p.method, amount_paise: p.paise, bank_account_id: p.method === 'bank' ? p.accountId : null })
      if (credit > 0) {
        await insert(ctx, 'sale_payments', { sale_id: saleId, method: 'credit', amount_paise: credit })
        lines.push(...(await moveCustomer(ctx, customer!.id, { type: 'credit_sale', paise: credit, due: i.dueDate, ref, note: `बिल ${invoiceNo}` })))
      }
      await post(ctx, 'sale', saleId, `बिल ${invoiceNo}`, [
        ...lines, cr('4000', t.net - tax), cr('2030', tax), cr('4900', t.roundOff),
        dr('5000', cost + offBook), cr('1200', cost), cr('3900', offBook),
      ])
      return { invoiceNo, totalPaise: t.total, creditPaise: credit }
    },
  }),

  'sale.return': command({
    perm: ['sale.return'],
    schema: z.object({
      saleUuid: uuid,
      items: z.array(z.object({ index: z.number().int().min(0), qtyBase: qty, restock: z.boolean().default(true) })).min(1).max(200),
      refund: z.union([money, z.object({ method: z.literal('khata') })]),
      reason: optText(255),
    }),
    async run(ctx, i) {
      const sale = await byUuid(ctx, 'sales', i.saleUuid, 'बिल')
      if (sale.status === 'voided') throw new UserError('यह बिल रद्द हो चुका है')
      if (i.refund.method === 'khata' && !sale.customer_id) throw new UserError('इस बिल में ग्राहक नहीं है, नकद लौटाएँ')
      const items = await saleItems(ctx, sale.id)
      const returned = (await one(ctx, 'SELECT COALESCE(SUM(total_paise),0) t FROM sales_returns WHERE sale_id=?', [sale.id]))!.t as number
      const gross = items.reduce((s, x) => s + x.line_total_paise, 0)

      const work = i.items.map((r) => {
        const it = items[r.index]
        if (!it) throw new UserError('सामान नहीं मिला')
        const left = Math.round((it.qty_base - it.returned_qty_base) * 1000) / 1000
        if (r.qtyBase > left) throw new UserError(`${it.item_name}: इतना वापस नहीं हो सकता`)
        const share = r.qtyBase / it.qty_base
        return { it, r, amount: gross ? Math.round((it.line_total_paise * sale.total_paise * share) / gross) : 0, cost: Math.round((it.line_cost_paise ?? 0) * share), tax: Math.round(it.tax_paise * share), left }
      })
      if (new Set(i.items.map((x) => x.index)).size !== i.items.length) throw new UserError('एक सामान दो बार चुना है')
      const everything = items.every((it, n) => {
        const w = work.find((x) => x.r.index === n)
        return Math.abs(it.qty_base - it.returned_qty_base - (w?.r.qtyBase ?? 0)) < 0.001
      })
      const total = everything ? sale.total_paise - returned : Math.min(work.reduce((s, w) => s + w.amount, 0), sale.total_paise - returned)
      const tax = work.reduce((s, w) => s + w.tax, 0)

      const returnNo = await nextNo(ctx, 'return', 'RT')
      const retId = await insert(ctx, 'sales_returns', {
        uuid: ctx.id, shop_id: ctx.me.shopId, sale_id: sale.id, return_no: returnNo, total_paise: total, refund_method: i.refund.method === 'khata' ? 'adjust_khata' : i.refund.method === 'wallet' ? 'bank' : i.refund.method,
        reason: i.reason, approved_by: ctx.me.id, created_by: ctx.me.id, created_at: ctx.at,
      })
      const lines: Line[] = []
      for (const w of work) {
        await exec(ctx, 'UPDATE sale_items SET returned_qty_base = returned_qty_base + ? WHERE id=?', [w.r.qtyBase, w.it.id])
        await insert(ctx, 'sales_return_items', { sales_return_id: retId, sale_item_id: w.it.id, qty_base: w.r.qtyBase, amount_paise: w.amount, restock: w.r.restock })
        if (!w.it.product_id) {
          lines.push(dr('3900', w.cost), cr('5000', w.cost))
          continue
        }
        if (w.r.restock) {
          const p = (await one(ctx, 'SELECT * FROM products WHERE id=?', [w.it.product_id]))!
          await moveStock(ctx, p, { type: 'sale_return', qty: w.r.qtyBase, valuePaise: w.cost, refType: 'sales_return', refId: retId })
          lines.push(dr('1200', w.cost), cr('5000', w.cost))
        } else lines.push(dr('5200', w.cost), cr('5000', w.cost))
        if (w.tax) {
          const half = Math.floor(w.tax / 2)
          await insert(ctx, 'tax_transaction_details', { shop_id: ctx.me.shopId, source_type: 'sales_return', source_id: retId, taxable_paise: w.amount - w.tax, rate_bp: w.it.tax_rate_bp, cgst_paise: w.tax - half, sgst_paise: half })
        }
      }
      const ref = { type: 'sales_return', id: retId, no: returnNo }
      if (i.refund.method === 'khata') {
        const debt = await rows(ctx, `SELECT id FROM customer_credit_transactions WHERE ref_type='sale' AND ref_id=?`, [sale.id])
        lines.push(...(await moveCustomer(ctx, sale.customer_id, { type: 'sale_return', paise: -total, ref, note: `वापसी ${returnNo}`, settle: debt.map((d) => d.id) })))
      } else if (total > 0) {
        lines.push(await moveMoney(ctx, i.refund, -total, 'refund', ref))
        await insert(ctx, 'refunds', { uuid: ctx.id, shop_id: ctx.me.shopId, sales_return_id: retId, amount_paise: total, method: i.refund.method === 'wallet' ? 'bank' : i.refund.method, created_by: ctx.me.id })
      }
      await exec(ctx, 'UPDATE sales SET status=? WHERE id=?', [everything ? 'returned' : 'partially_returned', sale.id])
      await post(ctx, 'sales_return', retId, `माल वापसी ${returnNo}`, [...lines, dr('4000', total - tax), dr('2030', tax)])
      await audit(ctx, 'sale_return', 'sale', sale.id, { new: { returnNo, total }, reason: i.reason ?? undefined })
      return { returnNo, totalPaise: total }
    },
  }),

  'sale.void': command({
    perm: ['sale.void'],
    schema: z.object({ saleUuid: uuid, reason: text(255).min(3, 'कारण लिखें') }),
    async run(ctx, i) {
      const sale = await byUuid(ctx, 'sales', i.saleUuid, 'बिल')
      if (sale.status !== 'completed') throw new UserError('इस बिल में वापसी या रद्द पहले ही हो चुका है')
      for (const it of await saleItems(ctx, sale.id)) {
        if (!it.product_id) continue
        const p = (await one(ctx, 'SELECT * FROM products WHERE id=?', [it.product_id]))!
        await moveStock(ctx, p, { type: 'sale_return', qty: it.qty_base, valuePaise: it.line_cost_paise ?? 0, refType: 'sale_void', refId: sale.id })
      }
      // Bank and khata books get their own opposite rows; the journal is mirrored below.
      for (const p of await rows(ctx, `SELECT * FROM sale_payments WHERE sale_id=? AND method='bank'`, [sale.id]))
        await moveMoney(ctx, { method: 'bank', accountId: p.bank_account_id }, -p.amount_paise, 'refund', { type: 'sale_void', id: sale.id })
      const money = (await rows(ctx, `SELECT method, SUM(amount_paise) p FROM sale_payments WHERE sale_id=? AND method<>'credit' GROUP BY method`, [sale.id]))
        .map((r) => (r.method === 'cash' ? cr('1000', r.p) : r.method === 'upi' ? cr('1020', r.p) : cr('1010', r.p)))
      const debt = await rows(ctx, `SELECT id FROM customer_credit_transactions WHERE ref_type='sale' AND ref_id=?`, [sale.id])
      const khata = sale.credit_paise > 0
        ? await moveCustomer(ctx, sale.customer_id, { type: 'reversal', paise: -sale.credit_paise, ref: { type: 'sale_void', id: sale.id }, note: `बिल ${sale.invoice_no} रद्द`, settle: debt.map((d) => d.id) }) : []
      const inv = (await one(ctx, 'SELECT COALESCE(SUM(line_cost_paise),0) c FROM sale_items WHERE sale_id=? AND product_id IS NOT NULL', [sale.id]))!.c as number
      const net = sale.total_paise - sale.round_off_paise
      const original = await one(ctx, `SELECT id FROM journal_entries WHERE source_type='sale' AND source_id=? AND reverses_id IS NULL`, [sale.id])
      await post(ctx, 'sale', sale.id, `बिल ${sale.invoice_no} रद्द`, [
        ...money, ...khata, dr('4000', net - sale.tax_paise), dr('2030', sale.tax_paise), dr('4900', sale.round_off_paise),
        dr('1200', inv), dr('3900', sale.cost_paise - inv), cr('5000', sale.cost_paise),
      ], original?.id)
      await exec(ctx, `UPDATE sales SET status='voided' WHERE id=?`, [sale.id])
      await exec(ctx, `UPDATE sale_items SET returned_qty_base = qty_base WHERE sale_id=?`, [sale.id])
      await exec(ctx, `DELETE FROM tax_transaction_details WHERE source_type='sale' AND source_id=?`, [sale.id])
      await audit(ctx, 'sale_void', 'sale', sale.id, { old: { invoice: sale.invoice_no, total: sale.total_paise }, reason: i.reason })
    },
  }),

  /* ---------------- customers and khata ---------------- */

  'customer.save': command({
    perm: ['customer.manage'],
    schema: z.object({
      uuid: uuid.nullish(),
      name: text(150).min(1, 'नाम डालें'),
      nickname: optText(80),
      mobile,
      village: optText(120),
      address: optText(300),
      type: z.enum(['udhar', 'monthly']).default('udhar'),
      creditLimitPaise: paise.optional(),
      openingPaise: z.number().int().min(-1e11).max(1e11).default(0),
      paymentCycle: z.enum(['none', 'weekly', 'monthly', 'harvest', 'custom']).optional(),
      billingDay: z.number().int().min(1).max(31).nullish(),
      notes: optText(500),
      photo: optText(500),
      reminder: z.boolean().default(true),
      whatsappConsent: z.boolean().optional(),
    }),
    async run(ctx, i) {
      const data: Record<string, unknown> = {
        name: i.name, nickname: i.nickname, mobile: i.mobile, village: i.village, address: i.address, notes: i.notes, reminder_enabled: i.reminder,
        account_type_id: i.type === 'monthly' ? 3 : 2, payment_cycle: i.paymentCycle ?? (i.type === 'monthly' ? 'monthly' : 'none'), billing_day: i.billingDay ?? null,
        ...(i.photo ? { photo_url: i.photo } : {}),
      }
      let customerId: number
      const old = i.uuid ? await byUuid(ctx, 'customers', i.uuid, 'ग्राहक') : null
      // Raising a limit is a money decision, so it needs more than "manage customers".
      const limit = i.creditLimitPaise
      if (limit !== undefined && limit !== (old?.credit_limit_paise ?? Number(ctx.settings.default_credit_limit_paise ?? 200000)) && !can(ctx, 'credit.write_off') && !can(ctx, 'settings.manage'))
        throw new UserError('उधार सीमा सिर्फ मालिक बदल सकता है')
      if (old) {
        await exec(ctx, 'UPDATE customers SET ?, version=version+1 WHERE id=?', [{ ...data, ...(limit !== undefined ? { credit_limit_paise: limit } : {}) }, old.id])
        customerId = old.id
        await audit(ctx, 'customer_update', 'customer', old.id, { old: { name: old.name, limit: old.credit_limit_paise }, new: { name: i.name, limit } })
      } else {
        customerId = await insert(ctx, 'customers', {
          ...data, uuid: ctx.id, shop_id: ctx.me.shopId, credit_limit_paise: limit ?? Number(ctx.settings.default_credit_limit_paise ?? 200000), opening_balance_paise: i.openingPaise, created_at: ctx.at,
        })
        if (i.openingPaise !== 0) {
          need(ctx, 'credit.create')
          const lines = await moveCustomer(ctx, customerId, { type: 'opening', paise: i.openingPaise, ref: { type: 'opening', id: customerId }, note: 'पुराना बाकी' })
          await post(ctx, 'customer_opening', customerId, `${i.name}: पुराना बाकी`, [...lines, cr('3900', i.openingPaise)])
        }
        await audit(ctx, 'customer_create', 'customer', customerId, { new: { name: i.name } })
      }
      if (i.whatsappConsent !== undefined)
        await insert(ctx, 'communication_consent', { customer_id: customerId, channel: 'whatsapp', consented: i.whatsappConsent, recorded_by: ctx.me.id })
      return { uuid: i.uuid ?? ctx.id }
    },
  }),

  'credit.add': command({
    perm: ['credit.create'],
    schema: z.object({ customerUuid: uuid, paise: positive, note: optText(255), dueDate: optDate, khata: z.enum(['temporary', 'monthly']).optional() }),
    async run(ctx, i) {
      const c = await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक')
      const lines = await moveCustomer(ctx, c.id, { type: 'quick_credit', paise: i.paise, khata: i.khata, due: i.dueDate, ref: { type: 'quick_credit', id: null }, note: i.note ?? undefined })
      // Goods given without an itemised bill: income is known, their cost is not.
      await post(ctx, 'quick_credit', c.id, `${c.name}: उधार`, [...lines, cr('4000', i.paise)])
      await audit(ctx, 'credit_create', 'customer', c.id, { new: i.paise, reason: i.note ?? undefined })
    },
  }),

  'credit.collect': command({
    perm: ['credit.collect'],
    schema: z.object({ customerUuid: uuid, tender, khata: z.enum(['temporary', 'monthly']).optional(), entryUuids: z.array(uuid).max(100).default([]), note: optText(255) }),
    async run(ctx, i) {
      const c = await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक')
      const payId = await insert(ctx, 'customer_payments', {
        uuid: ctx.id, shop_id: ctx.me.shopId, customer_id: c.id, amount_paise: i.tender.paise, method: i.tender.method, bank_account_id: i.tender.method === 'bank' ? i.tender.accountId : null,
        note: i.note, received_by: ctx.me.id, received_at: ctx.at,
      })
      const settle = i.entryUuids.length ? await rows(ctx, 'SELECT id FROM customer_credit_transactions WHERE customer_id=? AND uuid IN (?)', [c.id, i.entryUuids]) : []
      const ref = { type: 'customer_payment', id: payId }
      const cash = await moveMoney(ctx, i.tender, i.tender.paise, 'other', { ...ref, note: c.name })
      const lines = await moveCustomer(ctx, c.id, {
        type: 'payment', paise: -i.tender.paise, khata: i.khata, method: i.tender.method, ref, note: i.note ?? 'पैसे वापस मिले', settle: settle.map((s) => s.id), paymentId: payId,
      })
      await post(ctx, 'customer_payment', payId, `${c.name} से पैसे मिले`, [cash, ...lines])
      await audit(ctx, 'payment_collect', 'customer', c.id, { new: i.tender })
      return { balancePaise: c.balance_paise - i.tender.paise }
    },
  }),

  'credit.adjust': command({
    perm: ['credit.write_off'],
    schema: z.object({ customerUuid: uuid, kind: z.enum(['write_off', 'increase', 'decrease']), paise: positive, reason: text(255).min(3, 'कारण लिखें') }),
    async run(ctx, i) {
      const c = await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक')
      if (i.kind === 'write_off' && i.paise > c.balance_paise) throw new UserError('बाकी से ज़्यादा माफ़ नहीं हो सकता')
      const signed = i.kind === 'increase' ? i.paise : -i.paise
      const lines = await moveCustomer(ctx, c.id, { type: i.kind === 'write_off' ? 'write_off' : 'adjustment', paise: signed, ref: { type: 'credit_adjust', id: null }, note: i.reason })
      await post(ctx, 'credit_adjust', c.id, `${c.name}: ${i.reason}`, [...lines, i.kind === 'write_off' ? dr('5400', i.paise) : cr('4900', signed)])
      await audit(ctx, i.kind === 'write_off' ? 'credit_write_off' : 'credit_adjust', 'customer', c.id, { old: c.balance_paise, new: c.balance_paise + signed, reason: i.reason })
    },
  }),

  /** छोटा उधार → महीने का खाता. The total balance does not change, so nothing reaches the journal. */
  'credit.to_monthly': command({
    perm: ['credit.create'],
    schema: z.object({ customerUuid: uuid }),
    async run(ctx, i) {
      const c = await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक')
      const amount = c.temp_balance_paise as number
      if (amount > 0) {
        await moveCustomer(ctx, c.id, { type: 'transfer', khata: 'temporary', paise: -amount, ref: { type: 'khata_out', id: c.id }, note: 'महीने के खाते में डाला' })
        await moveCustomer(ctx, c.id, { type: 'transfer', khata: 'monthly', paise: amount, ref: { type: 'khata_in', id: c.id }, note: 'छोटे उधार से आया' })
      }
      await exec(ctx, `UPDATE customers SET account_type_id=3, payment_cycle=IF(payment_cycle='none','monthly',payment_cycle) WHERE id=?`, [c.id])
      await audit(ctx, 'khata_transfer', 'customer', c.id, { old: 'temporary', new: 'monthly', reason: String(amount) })
    },
  }),

  'customer.merge': command({
    perm: ['credit.write_off'],
    schema: z.object({ fromUuid: uuid, intoUuid: uuid, reason: text(255).min(3, 'कारण लिखें') }),
    async run(ctx, i) {
      if (i.fromUuid === i.intoUuid) throw new UserError('दो अलग ग्राहक चुनें')
      const a = await byUuid(ctx, 'customers', i.fromUuid, 'ग्राहक')
      const b = await byUuid(ctx, 'customers', i.intoUuid, 'ग्राहक')
      if (a.deleted_at || b.deleted_at) throw new UserError('ग्राहक पहले ही जोड़ा जा चुका है')
      const lines: Line[] = []
      for (const [khata, amount] of [['temporary', a.temp_balance_paise], ['monthly', a.monthly_balance_paise]] as const) {
        if (!amount) continue
        lines.push(...(await moveCustomer(ctx, a.id, { type: 'transfer', khata, paise: -amount, ref: { type: `merge_out_${khata}`, id: b.id }, note: `${b.name} में जोड़ा` })))
        lines.push(...(await moveCustomer(ctx, b.id, { type: 'transfer', khata, paise: amount, ref: { type: `merge_in_${khata}`, id: a.id }, note: `${a.name} से आया` })))
      }
      await post(ctx, 'customer_merge', b.id, `${a.name} → ${b.name}`, lines)
      // Old documents keep pointing at the old record, which now points at the new one.
      await exec(ctx, 'UPDATE customers SET deleted_at=UTC_TIMESTAMP(), is_active=0, merged_into_id=? WHERE id=?', [b.id, a.id])
      await exec(ctx, 'INSERT IGNORE INTO customer_aliases (customer_id, alias) VALUES (?,?)', [b.id, a.name])
      await audit(ctx, 'customer_merge', 'customer', b.id, { old: a.uuid, new: b.uuid, reason: i.reason })
    },
  }),

  /** Freezes one billing period; the unpaid part simply carries forward. */
  'statement.close': command({
    perm: ['customer.manage'],
    schema: z.object({ customerUuid: uuid, from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
    async run(ctx, i) {
      const c = await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक')
      if (i.to < i.from || i.to > ctx.date) throw new UserError('तारीख सही चुनें')
      const s = (await one(ctx, `SELECT
          COALESCE(SUM(IF(d < ?, amount_paise, 0)),0) opening,
          COALESCE(SUM(IF(d >= ? AND txn_type IN ('credit_sale','quick_credit','service_credit'), amount_paise, 0)),0) purchases,
          COALESCE(SUM(IF(d >= ? AND txn_type = 'payment', -amount_paise, 0)),0) payments,
          COALESCE(SUM(amount_paise),0) closing
        FROM (SELECT amount_paise, txn_type, DATE(CONVERT_TZ(created_at,'+00:00','+05:30')) d FROM customer_credit_transactions WHERE customer_id=?) x WHERE d <= ?`,
        [i.from, i.from, i.from, c.id, i.to]))!
      const id = await insert(ctx, 'customer_statements', {
        shop_id: ctx.me.shopId, customer_id: c.id, period_start: i.from, period_end: i.to, opening_paise: s.opening, purchases_paise: s.purchases, payments_paise: s.payments,
        adjustments_paise: s.closing - s.opening - s.purchases + s.payments, closing_paise: s.closing, status: 'final',
      })
      return { id, closingPaise: s.closing }
    },
  }),

  'customer.price': command({
    perm: ['sale.price_override'],
    schema: z.object({ customerUuid: uuid, productUuid: uuid, pricePaise: positive.nullable() }),
    async run(ctx, i) {
      const c = await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक')
      const p = await byUuid(ctx, 'products', i.productUuid, 'सामान')
      await exec(ctx, `UPDATE product_prices SET valid_to=UTC_TIMESTAMP() WHERE product_id=? AND customer_id=? AND valid_to IS NULL`, [p.id, c.id])
      if (i.pricePaise) await insert(ctx, 'product_prices', { product_id: p.id, customer_id: c.id, price_type: 'customer', price_paise: i.pricePaise, valid_from: new Date() })
      await audit(ctx, 'customer_price', 'customer', c.id, { new: { product: p.name_hi, price: i.pricePaise } })
    },
  }),

  'message.log': command({
    perm: ['customer.manage', 'service.manage'],
    schema: z.object({ customerUuid: uuid.nullish(), mobile: z.string().regex(/^\d{10}$/), template: text(60), body: text(1000) }),
    async run(ctx, i) {
      const c = i.customerUuid ? await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक') : null
      // The person taps "send" in WhatsApp, so all we truly know is that it was handed over.
      await insert(ctx, 'message_history', { shop_id: ctx.me.shopId, customer_id: c?.id ?? null, channel: 'whatsapp', template_code: i.template, to_mobile: i.mobile, body: i.body, status: 'queued', sent_by: ctx.me.id })
    },
  }),
}

