import { createHash } from 'node:crypto'
import { z } from 'zod'
import { unitsPer } from '@/lib/core'
import { UserError } from '../errors'
import {
  audit, byUuid, childId, command, cr, dr, exec, glBalance, insert, modeOf, moveCustomer, moveMoney, moveStock, moveSupplier, notify, one, own, post, reverse, rows, type Ctx,
} from '../engine'
import { categoryId } from './stock'
import { date, id, mobile, money, optDate, optText, paise, positive, tender, text, uuid } from './shared'

const denominations = z.record(z.string().regex(/^\d+$/), z.number().int().min(0).max(100000)).optional()

/** Counted ≠ expected: parked in 1190 until someone allowed to do so accepts it. Never lost silently. */
async function cashDifference(ctx: Ctx, sessionId: number, phase: 'opening' | 'closing', expected: number, counted: number, reason: string | null) {
  const diff = counted - expected
  if (diff === 0) return
  const entry = await post(ctx, 'cash_difference', sessionId, reason ?? 'गल्ले का फर्क', [dr('1000', diff), cr('1190', diff)])
  await insert(ctx, 'cash_reconciliation', { cash_session_id: sessionId, phase, expected_paise: expected, counted_paise: counted, difference_paise: diff, resolution: 'investigating', note: reason, journal_entry_id: entry })
  await notify(ctx, 'cash_difference', `गल्ले में ₹${Math.abs(diff) / 100} ${diff < 0 ? 'कम' : 'ज़्यादा'}`, reason ?? undefined, 'cash_session', sessionId)
}

export const moneyCommands = {
  'cash.open': command({
    perm: ['cash.open_close'],
    schema: z.object({ openingPaise: paise, denominations, reason: optText(255) }),
    async run(ctx, i) {
      const reg = (await one(ctx, 'SELECT id FROM cash_registers WHERE shop_id=? AND is_active=1 ORDER BY id LIMIT 1', [ctx.me.shopId]))!
      const last = await one(ctx, 'SELECT id, business_date, status FROM cash_sessions WHERE cash_register_id=? ORDER BY business_date DESC LIMIT 1', [reg.id])
      if (last?.business_date === ctx.date) throw new UserError('आज का गल्ला पहले ही खुल चुका है')
      if (last?.status === 'open') throw new UserError(`पहले ${last.business_date} का गल्ला बंद करें`)
      const sid = await insert(ctx, 'cash_sessions', {
        uuid: ctx.id, cash_register_id: reg.id, business_date: ctx.date, opening_paise: i.openingPaise, denomination_json: i.denominations ? JSON.stringify(i.denominations) : null, opened_by: ctx.me.id, opened_at: ctx.at,
      })
      const book = await glBalance(ctx, '1000')
      if (!last) {
        // First day ever: what is in the drawer is the owner's starting money (minus sales already typed in).
        await post(ctx, 'cash_opening', sid, 'गल्ले की शुरुआत', [dr('1000', i.openingPaise - book), cr('3900', i.openingPaise - book)])
      } else await cashDifference(ctx, sid, 'opening', book, i.openingPaise, i.reason)
      await audit(ctx, 'cash_open', 'cash_session', sid, { new: i.openingPaise })
      return { expectedPaise: last ? book : i.openingPaise }
    },
  }),

  /**
   * The drawer holds another sum than the app says. The books never change silently: what the difference was is written down with it.
   * start: a sum was typed wrong, today or earlier, and never existed. owner: the owner put money in or took it out. difference: nobody knows, so it is a loss or a gain.
   */
  'cash.correct': command({
    perm: ['cash.approve'],
    schema: z.object({ expectedPaise: z.number().int(), actualPaise: paise, why: z.enum(['start', 'owner', 'difference']), reason: optText(255) }),
    async run(ctx, i) {
      const s = await one(ctx, `SELECT cs.* FROM cash_sessions cs JOIN cash_registers r ON r.id=cs.cash_register_id WHERE r.shop_id=? ORDER BY cs.business_date DESC LIMIT 1`, [ctx.me.shopId])
      if (!s || (s.status !== 'open' && i.why !== 'start')) throw new UserError('पहले गल्ला खोलें')
      const book = await glBalance(ctx, '1000')
      // Someone sold something in between: the person must look at the new figure first.
      if (book !== i.expectedPaise) throw new UserError('इस बीच गल्ले का हिसाब बदल गया। नई रकम देखकर फिर से करें')
      const d = i.actualPaise - book
      if (d === 0) throw new UserError('गल्ले में पहले से इतने ही लिखे हैं')
      if (i.why === 'difference' && (i.reason ?? '').length < 3) throw new UserError('फर्क क्यों है, यह लिखना ज़रूरी है')
      if (i.why === 'start') {
        // Money that never existed must not stay behind as a gain either: what was booked as "too much" goes first.
        let left = Math.max(0, -d)
        let found = 0
        const note = i.reason ?? 'गलत लिखी रकम हटाई'
        for (const r of left ? await rows(ctx, 'SELECT * FROM cash_reconciliation WHERE cash_session_id=? AND difference_paise>0 ORDER BY id DESC', [s.id]) : []) {
          const x = Math.min(left, r.difference_paise)
          if (!x) break
          const open = r.resolution === 'investigating'
          await post(ctx, open ? 'cash_difference' : 'cash_difference_ok', s.id, note, [cr('1000', x), dr(open ? '1190' : '4900', x)])
          if (x === r.difference_paise) await exec(ctx, 'DELETE FROM cash_reconciliation WHERE id=?', [r.id])
          else await exec(ctx, 'UPDATE cash_reconciliation SET difference_paise=difference_paise-?, counted_paise=counted_paise-? WHERE id=?', [x, x, r.id])
          if (r.phase === 'closing') found += x
          left -= x
        }
        if (left) {
          const g = await one(ctx, `SELECT COALESCE(SUM(jl.credit_paise-jl.debit_paise),0) n FROM journal_lines jl JOIN journal_entries je ON je.id=jl.journal_entry_id JOIN financial_accounts fa ON fa.id=jl.account_id WHERE je.shop_id=? AND je.source_type='cash_correct' AND je.source_id=? AND fa.code='4900'`, [ctx.me.shopId, s.id])
          const x = Math.min(left, Math.max(0, Number(g!.n)))
          if (x) await post(ctx, 'cash_correct', s.id, note, [cr('1000', x), dr('4900', x)])
          left -= x
        }
        const rest = d > 0 ? d : -left
        if (rest) await post(ctx, 'cash_opening', s.id, note, [dr('1000', rest), cr('3900', rest)])
        // The day's own record follows, so the wrong sum is not shown again. What it was stays in the audit log.
        const counted = s.status === 'open' ? null : Math.max(0, s.counted_close_paise + d)
        const diff = s.status === 'open' ? null : s.difference_paise - found
        await exec(ctx, 'UPDATE cash_sessions SET opening_paise=?, counted_close_paise=?, difference_paise=?, expected_close_paise=?, status=? WHERE id=?',
          [Math.max(0, s.opening_paise + d), counted, diff, counted === null ? null : counted - diff!, s.status === 'closed' && diff === 0 ? 'approved' : s.status, s.id])
      } else if (i.why === 'owner') await post(ctx, d > 0 ? 'owner_capital' : 'owner_drawing', null, i.reason ?? (d > 0 ? 'मालिक ने पैसे डाले' : 'मालिक ने पैसे निकाले'), [dr('1000', d), d > 0 ? cr('3000', d) : dr('3010', -d)])
      else await post(ctx, 'cash_correct', s.id, i.reason!, [dr('1000', d), d < 0 ? dr('5300', -d) : cr('4900', d)])
      await audit(ctx, 'cash_correct', 'cash_session', s.id, { old: book, new: { actual: i.actualPaise, why: i.why }, reason: i.reason ?? undefined })
      return { differencePaise: d }
    },
  }),

  'cash.close': command({
    perm: ['cash.open_close'],
    schema: z.object({ countedPaise: paise, denominations, reason: optText(255) }),
    async run(ctx, i) {
      const s = await one(ctx, `SELECT cs.* FROM cash_sessions cs JOIN cash_registers r ON r.id=cs.cash_register_id WHERE r.shop_id=? AND cs.status='open' ORDER BY cs.id DESC LIMIT 1`, [ctx.me.shopId])
      if (!s) throw new UserError('गल्ला खुला नहीं है')
      const expected = await glBalance(ctx, '1000')
      const diff = i.countedPaise - expected
      if (diff !== 0 && (i.reason ?? '').length < 3) throw new UserError('फर्क क्यों है, यह लिखना ज़रूरी है')
      await cashDifference(ctx, s.id, 'closing', expected, i.countedPaise, i.reason)
      await exec(ctx, `UPDATE cash_sessions SET status=?, expected_close_paise=?, counted_close_paise=?, difference_paise=?, difference_reason=?, denomination_json=COALESCE(?, denomination_json), closed_by=?, closed_at=? WHERE id=?`,
        [diff === 0 ? 'approved' : 'closed', expected, i.countedPaise, diff, i.reason, i.denominations ? JSON.stringify(i.denominations) : null, ctx.me.id, ctx.at, s.id])
      await audit(ctx, 'cash_close', 'cash_session', s.id, { new: { expected, counted: i.countedPaise }, reason: i.reason ?? undefined })
      return { expectedPaise: expected, differencePaise: diff }
    },
  }),

  'cash.approve': command({
    perm: ['cash.approve'],
    schema: z.object({ id, note: optText(255) }),
    async run(ctx, i) {
      const r = await one(ctx, `SELECT x.* FROM cash_reconciliation x JOIN cash_sessions s ON s.id=x.cash_session_id JOIN cash_registers g ON g.id=s.cash_register_id WHERE x.id=? AND g.shop_id=? AND x.resolution='investigating'`, [i.id, ctx.me.shopId])
      if (!r) throw new UserError('फर्क नहीं मिला')
      const d = r.difference_paise as number
      await post(ctx, 'cash_difference_ok', r.cash_session_id, i.note ?? r.note ?? 'गल्ले का फर्क मंज़ूर', [dr('1190', d), d < 0 ? dr('5300', -d) : cr('4900', d)])
      await exec(ctx, `UPDATE cash_reconciliation SET resolution=?, note=COALESCE(?, note), resolved_by=?, resolved_at=UTC_TIMESTAMP() WHERE id=?`, [d < 0 ? 'shortage_expense' : 'excess_income', i.note, ctx.me.id, r.id])
      await exec(ctx, `UPDATE cash_sessions SET status='approved', approved_by=? WHERE id=? AND status='closed'`, [ctx.me.id, r.cash_session_id])
      await audit(ctx, 'cash_approve', 'cash_session', r.cash_session_id, { new: d, reason: i.note ?? undefined })
    },
  }),

  'cash.reopen': command({
    perm: ['cash.approve'],
    schema: z.object({ sessionUuid: uuid, reason: text(255).min(3, 'कारण लिखें') }),
    async run(ctx, i) {
      const s = await one(ctx, 'SELECT s.* FROM cash_sessions s JOIN cash_registers g ON g.id=s.cash_register_id WHERE s.uuid=? AND g.shop_id=?', [i.sessionUuid, ctx.me.shopId])
      const last = await one(ctx, 'SELECT s.id FROM cash_sessions s JOIN cash_registers g ON g.id=s.cash_register_id WHERE g.shop_id=? ORDER BY s.business_date DESC LIMIT 1', [ctx.me.shopId])
      if (!s || s.status === 'open') throw new UserError('गल्ला पहले से खुला है')
      if (last!.id !== s.id) throw new UserError('सिर्फ आखिरी गल्ला फिर से खुल सकता है')
      const r = await one(ctx, `SELECT * FROM cash_reconciliation WHERE cash_session_id=? AND phase='closing' ORDER BY id DESC LIMIT 1`, [s.id])
      if (r && s.difference_paise) {
        if (r.resolution !== 'investigating') {
          const d = r.difference_paise as number
          await post(ctx, 'cash_difference_ok', s.id, 'गल्ला फिर खुला', [cr('1190', d), d < 0 ? cr('5300', -d) : dr('4900', d)])
        }
        await post(ctx, 'cash_difference', s.id, 'गल्ला फिर खुला', [cr('1000', r.difference_paise), dr('1190', r.difference_paise)], r.journal_entry_id)
        await exec(ctx, 'DELETE FROM cash_reconciliation WHERE id=?', [r.id])
      }
      await exec(ctx, `UPDATE cash_sessions SET status='open', closed_at=NULL, closed_by=NULL, counted_close_paise=NULL, expected_close_paise=NULL, difference_paise=NULL, approved_by=NULL WHERE id=?`, [s.id])
      await audit(ctx, 'cash_reopen', 'cash_session', s.id, { old: { counted: s.counted_close_paise, difference: s.difference_paise }, reason: i.reason })
    },
  }),

  /** Own money moving between own pockets. Never income, never an expense. */
  'money.transfer': command({
    perm: ['account.manage', 'cash.approve'],
    schema: z.object({ from: money, to: money, paise: positive, note: optText(255), referenceNo: optText(80) }),
    async run(ctx, i) {
      if (i.from.method === i.to.method && i.from.accountId === i.to.accountId) throw new UserError('दो अलग खाते चुनें')
      const ref = { type: 'transfer', id: null, no: i.referenceNo ?? undefined, note: i.note ?? undefined }
      const out = await moveMoney(ctx, i.from, -i.paise, i.to.method === 'cash' ? 'withdrawal' : i.from.method === 'wallet' ? 'settlement_out' : 'transfer_out', ref)
      const into = await moveMoney(ctx, i.to, i.paise, i.from.method === 'cash' ? 'deposit' : i.to.method === 'wallet' ? 'topup' : 'transfer_in', ref)
      await post(ctx, 'transfer', null, i.note ?? 'पैसे इधर से उधर', [into, out])
      await audit(ctx, 'transfer', 'money', null, { new: i })
    },
  }),

  'money.owner': command({
    perm: ['account.manage', 'cash.approve'],
    schema: z.object({ direction: z.enum(['in', 'out']), tender, note: optText(255) }),
    async run(ctx, i) {
      const sign = i.direction === 'in' ? 1 : -1
      const line = await moveMoney(ctx, i.tender, sign * i.tender.paise, i.direction === 'in' ? 'deposit' : 'withdrawal', { type: 'owner', id: null, note: i.note ?? undefined })
      await post(ctx, i.direction === 'in' ? 'owner_capital' : 'owner_drawing', null, i.note ?? (i.direction === 'in' ? 'मालिक ने पैसे डाले' : 'मालिक ने पैसे निकाले'), [line, i.direction === 'in' ? cr('3000', i.tender.paise) : dr('3010', i.tender.paise)])
      await audit(ctx, 'owner_money', 'money', null, { new: i })
    },
  }),

  /** Bank charge, portal charge, or a correction of an account that does not match its statement. */
  'money.adjust': command({
    perm: ['account.manage'],
    schema: z.object({ account: money, change: z.number().int().refine((n) => n !== 0, 'रकम डालें'), kind: z.enum(['charge', 'correction']), reason: text(255).min(3, 'कारण लिखें') }),
    async run(ctx, i) {
      if (i.account.method === 'cash') throw new UserError('गल्ले का फर्क गल्ला बंद करते समय लिखें')
      const change = i.kind === 'charge' ? -Math.abs(i.change) : i.change
      const line = await moveMoney(ctx, i.account, change, i.kind === 'charge' && i.account.method === 'bank' ? 'charges' : 'adjustment', { type: 'adjust', id: null, note: i.reason })
      await post(ctx, 'money_adjust', null, i.reason, [line, change < 0 ? dr('5500', -change) : cr('4900', change)])
      await audit(ctx, 'wallet_adjust', i.account.method, i.account.accountId ?? null, { new: change, reason: i.reason })
    },
  }),

  'account.save': command({
    perm: ['account.manage'],
    schema: z.object({
      kind: z.enum(['bank', 'wallet']), id: id.nullish(), name: text(100).min(1, 'नाम डालें'), bankName: optText(100), last4: z.string().regex(/^\d{4}$/, 'आखिरी 4 अंक ही डालें').nullish(), ifsc: optText(11), upiId: optText(100),
      providerId: id.nullish(), openingPaise: z.number().int().default(0), lowAlertPaise: paise.default(0), active: z.boolean().default(true),
    }),
    async run(ctx, i) {
      const bank = i.kind === 'bank'
      const table = bank ? 'bank_accounts' : 'wallet_accounts'
      await own(ctx, 'banking_providers', i.providerId, 'कंपनी')
      const data = bank
        ? { account_label: i.name, bank_name: i.bankName ?? i.name, account_last4: i.last4 ?? null, ifsc: i.ifsc, upi_id: i.upiId, is_active: i.active }
        : { name: i.name, provider_id: i.providerId ?? null, low_balance_alert_paise: i.lowAlertPaise, is_active: i.active }
      const old = i.id ? await one(ctx, `SELECT * FROM ${table} WHERE id=? AND shop_id=?`, [i.id, ctx.me.shopId]) : null
      if (i.id && !old) throw new UserError('खाता नहीं मिला')
      if (old && !i.active && old.balance_paise !== 0) throw new UserError('खाते में पैसे हैं, पहले दूसरी जगह भेजें')
      const accId = old?.id ?? (await insert(ctx, table, { ...data, shop_id: ctx.me.shopId }))
      if (old) await exec(ctx, `UPDATE ${table} SET ? WHERE id=?`, [data, accId])
      // An opening balance counts only while the account has no movements of its own.
      const used = await one(ctx, `SELECT 1 FROM ${bank ? 'bank_transactions WHERE bank_account_id' : 'wallet_transactions WHERE wallet_account_id'}=? LIMIT 1`, [accId])
      if (i.openingPaise && !used) {
        const line = await moveMoney(ctx, { method: i.kind, accountId: accId }, i.openingPaise, 'adjustment', { type: 'opening', id: accId, note: 'शुरुआती पैसा' })
        await exec(ctx, `UPDATE ${table} SET opening_balance_paise=? WHERE id=?`, [i.openingPaise, accId])
        await post(ctx, 'account_opening', accId, `${i.name}: शुरुआती पैसा`, [line, cr('3900', i.openingPaise)])
      }
      await audit(ctx, 'account_save', i.kind, accId, { new: { name: i.name, opening: i.openingPaise } })
      return { id: accId }
    },
  }),

  'statement.import': command({
    perm: ['account.manage'],
    schema: z.object({ kind: z.enum(['bank', 'wallet']), accountId: id, lines: z.array(z.object({ date, paise: z.number().int(), ref: text(100).default(''), description: optText(255) })).min(1).max(3000) }),
    async run(ctx, i) {
      const bank = i.kind === 'bank'
      await own(ctx, bank ? 'bank_accounts' : 'wallet_accounts', i.accountId, 'खाता')
      const book = bank ? 'bank_transactions' : 'wallet_transactions'
      const link = bank ? 'bank_account_id' : 'wallet_account_id'
      const seen = new Map<string, number>()
      let matched = 0
      let duplicate = 0
      let unmatched = 0
      for (const l of i.lines) {
        // Two equal rows inside one file are two payments; the same file imported again is not.
        const key = `${l.date}|${l.paise}|${l.ref}|${l.description ?? ''}`
        const n = (seen.get(key) ?? 0) + 1
        seen.set(key, n)
        const hash = createHash('sha256').update(`${key}|${n}`).digest('hex')
        const res = await exec(ctx, 'INSERT IGNORE INTO statement_lines SET ?', [{ shop_id: ctx.me.shopId, account_kind: i.kind, account_id: i.accountId, line_date: l.date, amount_paise: l.paise, reference_no: l.ref, description: l.description, line_hash: hash, created_by: ctx.me.id }])
        if (!res.affectedRows) {
          duplicate++
          continue
        }
        const hit = await one(ctx, `SELECT id FROM ${book} WHERE ${link}=? AND is_reconciled=0 AND amount_paise=? AND ABS(DATEDIFF(DATE(CONVERT_TZ(created_at,'+00:00','+05:30')), ?)) <= 3
            ORDER BY ${bank ? '(reference_no = ?) DESC,' : ''} ABS(DATEDIFF(created_at, ?)), id LIMIT 1`, bank ? [i.accountId, l.paise, l.date, l.ref, l.date] : [i.accountId, l.paise, l.date, l.date])
        if (hit) {
          matched++
          await exec(ctx, `UPDATE ${book} SET is_reconciled=1 WHERE id=?`, [hit.id])
          await exec(ctx, 'UPDATE statement_lines SET matched_txn_id=? WHERE id=?', [hit.id, res.insertId])
        } else unmatched++
      }
      await audit(ctx, 'statement_import', i.kind, i.accountId, { new: { matched, unmatched, duplicate } })
      return { matched, unmatched, duplicate }
    },
  }),

  /* ---------------- expenses ---------------- */

  'expense.create': command({
    perm: ['expense.create'],
    schema: z.object({
      category: text(100).min(1), tender, kind: z.enum(['business', 'personal', 'capital']).default('business'), note: optText(255), vendor: optText(150), recurrence: z.enum(['none', 'monthly', 'yearly']).default('none'),
      attachmentId: id.nullish(),
    }),
    async run(ctx, i) {
      const cat = (await one(ctx, 'SELECT * FROM expense_categories WHERE shop_id=? AND name_hi=? AND is_active=1', [ctx.me.shopId, i.category])) ?? (await one(ctx, `SELECT * FROM expense_categories WHERE shop_id=? AND name_en='Other'`, [ctx.me.shopId]))!
      const kind = cat.is_personal ? 'personal' : i.kind
      await own(ctx, 'attachments', i.attachmentId, 'रसीद की फोटो')
      const next = new Date(ctx.at)
      if (i.recurrence === 'monthly') next.setUTCMonth(next.getUTCMonth() + 1)
      if (i.recurrence === 'yearly') next.setUTCFullYear(next.getUTCFullYear() + 1)
      const eid = await insert(ctx, 'expenses', {
        uuid: ctx.id, shop_id: ctx.me.shopId, category_id: cat.id, amount_paise: i.tender.paise, method: i.tender.method, bank_account_id: i.tender.method === 'bank' ? i.tender.accountId : null, expense_date: ctx.date, kind, vendor: i.vendor,
        is_recurring: i.recurrence !== 'none', recurrence: i.recurrence, next_due_date: i.recurrence === 'none' ? null : next.toISOString().slice(0, 10), receipt_attachment_id: i.attachmentId ?? null, note: i.note, created_by: ctx.me.id, created_at: ctx.at,
      })
      const line = await moveMoney(ctx, i.tender, -i.tender.paise, 'other', { type: 'expense', id: eid, note: cat.name_hi })
      await post(ctx, 'expense', eid, `${cat.name_hi}${i.note ? `: ${i.note}` : ''}`, [line, dr(kind === 'personal' ? '3010' : kind === 'capital' ? '1400' : cat.account_code, i.tender.paise)])
      await audit(ctx, 'expense_create', 'expense', eid, { new: { category: cat.name_hi, paise: i.tender.paise, kind } })
    },
  }),

  'expense.reverse': command({
    perm: ['cash.approve', 'accounting.manage'],
    schema: z.object({ expenseUuid: uuid, reason: text(255).min(3, 'कारण लिखें') }),
    async run(ctx, i) {
      const e = await byUuid(ctx, 'expenses', i.expenseUuid, 'खर्च')
      if (e.status === 'reversed') throw new UserError('यह खर्च पहले ही हट चुका है')
      if (e.method === 'wallet') throw new UserError('वॉलेट का खर्च "हिसाब ठीक करें" से बदलें')
      if (e.method === 'bank') await moveMoney(ctx, { method: 'bank', accountId: e.bank_account_id }, e.amount_paise, 'other', { type: 'expense', id: e.id, note: 'खर्च हटाया' })
      await reverse(ctx, ['expense'], e.id, `खर्च हटाया: ${i.reason}`)
      await exec(ctx, `UPDATE expenses SET status='reversed', next_due_date=NULL WHERE id=?`, [e.id])
      await audit(ctx, 'expense_reverse', 'expense', e.id, { old: e.amount_paise, reason: i.reason })
    },
  }),

  /* ---------------- books ---------------- */

  'journal.adjust': command({
    perm: ['accounting.manage'],
    schema: z.object({ debit: text(20), credit: text(20), paise: positive, reason: text(255).min(3, 'कारण लिखें') }),
    async run(ctx, i) {
      // These accounts are the totals of a detailed book; a loose entry would break the match.
      const control = ['1000', '1010', '1030', '1100', '1105', '1110', '1200', '1300', '2000', '2010']
      if (control.includes(i.debit) || control.includes(i.credit)) throw new UserError('यह खाता सीधे नहीं बदल सकते, उसके अपने पन्ने से बदलें')
      const e = await post(ctx, 'manual', null, i.reason, [dr(i.debit, i.paise), cr(i.credit, i.paise)])
      await audit(ctx, 'journal_adjust', 'journal', e, { new: i, reason: i.reason })
    },
  }),

  'period.set': command({
    perm: ['accounting.manage'],
    schema: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), status: z.enum(['open', 'closed']), reason: optText(255) }),
    async run(ctx, i) {
      const start = `${i.month}-01`
      const end = new Date(Date.UTC(Number(i.month.slice(0, 4)), Number(i.month.slice(5)), 0)).toISOString().slice(0, 10)
      if (i.status === 'closed' && end >= ctx.date) throw new UserError('महीना पूरा होने के बाद ही बंद करें')
      if (i.status === 'open' && (i.reason ?? '').length < 3) throw new UserError('फिर से खोलने का कारण लिखें')
      await exec(ctx, `INSERT INTO accounting_periods (shop_id, period_start, period_end, status, closed_by, closed_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP())
          ON DUPLICATE KEY UPDATE status=VALUES(status), closed_by=VALUES(closed_by), closed_at=VALUES(closed_at)`, [ctx.me.shopId, start, end, i.status, ctx.me.id])
      await audit(ctx, i.status === 'closed' ? 'period_close' : 'period_reopen', 'period', null, { new: i.month, reason: i.reason ?? undefined })
    },
  }),

  /* ---------------- shop, people ---------------- */

  'settings.save': command({
    perm: ['settings.manage'],
    schema: z.object({
      shop: z.object({ name: text(150).min(1), nameHi: optText(150), address: optText(300), village: optText(120), district: optText(120), pincode: optText(10), mobile, gstin: optText(15), cscId: optText(40), emitraCode: optText(40) }).optional(),
      settings: z.partialRecord(z.enum(['language', 'gst_enabled', 'gst_state', 'weighing_precision_g', 'round_bill_to_rupee', 'default_credit_limit_paise', 'receipt_footer', 'receipt_header', 'receipt_width', 'voice_enabled', 'cash_approval_limit_paise',
        'expiry_warning_days', 'document_retention_days', 'backup_keep', 'setup_done', 'upi_id', 'logo', 'library_optional']), z.string().max(500)).optional(),
    }),
    async run(ctx, i) {
      if (i.settings?.upi_id && !/^[\w.-]{2,}@[A-Za-z]{2,}$/.test(i.settings.upi_id)) throw new UserError('UPI ID गलत है')
      if (i.settings?.gst_enabled === '1' && !(i.shop?.gstin ?? (await one(ctx, 'SELECT gstin FROM shops WHERE id=?', [ctx.me.shopId]))?.gstin)) throw new UserError('GST चालू करने के लिए GST नंबर डालें')
      if (i.shop) {
        const s = i.shop
        if (s.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s.gstin)) throw new UserError('GST नंबर गलत है')
        await exec(ctx, 'UPDATE shops SET ? WHERE id=?', [{ name: s.name, name_hi: s.nameHi ?? s.name, address: s.address, village: s.village, district: s.district, pincode: s.pincode, mobile: s.mobile, gstin: s.gstin, csc_id: s.cscId, emitra_kiosk_code: s.emitraCode }, ctx.me.shopId])
      }
      for (const [k, v] of Object.entries(i.settings ?? {}))
        await exec(ctx, 'INSERT INTO shop_settings (shop_id, setting_key, setting_value, updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value), updated_by=VALUES(updated_by)', [ctx.me.shopId, k, v, ctx.me.id])
      await audit(ctx, 'settings_change', 'shop', ctx.me.shopId, { old: Object.fromEntries(Object.keys(i.settings ?? {}).map((k) => [k, ctx.settings[k]])), new: i.settings ?? {} })
    },
  }),

  'role.save': command({
    perm: ['user.manage'],
    schema: z.object({ code: z.string().regex(/^[a-z0-9_]{0,40}$/).nullish(), nameHi: text(80).min(1, 'काम का नाम डालें'), permissions: z.array(text(80)).max(60) }),
    async run(ctx, i) {
      if (i.code === 'owner') throw new UserError('मालिक के अधिकार नहीं बदल सकते')
      const sys = i.code ? await one(ctx, 'SELECT * FROM roles WHERE code=? AND (shop_id IS NULL OR shop_id=?) ORDER BY shop_id DESC LIMIT 1', [i.code, ctx.me.shopId]) : null
      const old = sys ? await rows(ctx, 'SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=?', [sys.id]) : []
      // The built-in roles serve every shop: changing one makes this shop's own copy and moves its people to it.
      const roleId = sys?.shop_id ? sys.id : await insert(ctx, 'roles', { shop_id: ctx.me.shopId, code: sys?.code ?? `c_${ctx.id.slice(0, 8)}`, name: sys?.name ?? i.nameHi, name_hi: i.nameHi, is_system: sys?.is_system ?? 0 })
      if (sys && !sys.shop_id) await exec(ctx, 'UPDATE role_assignments SET role_id=? WHERE role_id=? AND shop_id=?', [roleId, sys.id, ctx.me.shopId])
      const allowed = i.permissions.filter((p) => !['user.manage', 'settings.manage', 'backup.manage'].includes(p))
      await exec(ctx, 'DELETE FROM role_permissions WHERE role_id=?', [roleId])
      if (allowed.length) await exec(ctx, 'INSERT INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE code IN (?)', [roleId, allowed])
      if (sys) await exec(ctx, 'UPDATE roles SET name_hi=? WHERE id=?', [i.nameHi, roleId])
      await audit(ctx, 'permission_change', 'role', roleId, { old: old.map((o) => o.code), new: allowed })
    },
  }),

  'notification.read': command({
    perm: ['sale.create', 'service.manage', 'report.view', 'product.manage', 'customer.manage'],
    schema: z.object({ ids: z.array(id).min(1).max(200) }),
    async run(ctx, i) {
      await exec(ctx, 'UPDATE notifications SET is_read=1 WHERE shop_id=? AND id IN (?)', [ctx.me.shopId, i.ids])
    },
  }),

  'document.retention': command({
    perm: ['settings.manage'],
    schema: z.object({ attachmentId: id, until: optDate }),
    async run(ctx, i) {
      await exec(ctx, 'UPDATE attachments SET retention_until=? WHERE id=? AND shop_id=?', [i.until, i.attachmentId, ctx.me.shopId])
    },
  }),

  /** Opening position of a shop that used the earlier phone-only version. Runs once. */
  'legacy.import': command({
    perm: ['settings.manage'],
    schema: z.object({
      products: z.array(z.object({ nameHi: text(150).min(1), nameEn: optText(150), category: text(100), mode: z.enum(['weight', 'volume', 'packed']), pricePaise: paise, costPaise: paise, stock: z.number().min(0), minStock: z.number().min(0) })).max(5000),
      customers: z.array(z.object({ name: text(150).min(1), mobile: optText(15), village: optText(120), type: z.enum(['udhar', 'monthly']), balancePaise: z.number().int() })).max(10000),
      suppliers: z.array(z.object({ name: text(150).min(1), mobile: optText(15), village: optText(120), balancePaise: z.number().int() })).max(2000),
    }),
    async run(ctx, i) {
      if (await one(ctx, `SELECT 1 FROM audit_logs WHERE shop_id=? AND action='legacy_import' LIMIT 1`, [ctx.me.shopId])) throw new UserError('पुराना हिसाब पहले ही चढ़ चुका है')
      for (const [n, p] of i.products.entries()) {
        let row = await one(ctx, 'SELECT * FROM products WHERE shop_id=? AND name_hi=?', [ctx.me.shopId, p.nameHi])
        if (!row) {
          const [mode, base, unit] = p.mode === 'weight' ? ['loose_weight', 'g', 2] : p.mode === 'volume' ? ['loose_volume', 'ml', 4] : ['packed', 'pc', 5]
          const cat = await one(ctx, 'SELECT id FROM product_categories WHERE shop_id=? AND name_hi=?', [ctx.me.shopId, p.category])
          const pid = await insert(ctx, 'products', { uuid: childId(ctx.id, `p${n}`), shop_id: ctx.me.shopId, category_id: cat?.id ?? (await categoryId(ctx, 'अन्य सामान')), name_hi: p.nameHi, name_en: p.nameEn, sale_unit_id: unit, base_unit_code: base, sell_mode: mode, selling_price_paise: p.pricePaise, purchase_price_paise: p.costPaise, min_stock: p.minStock, created_by: ctx.me.id })
          row = (await one(ctx, 'SELECT * FROM products WHERE id=?', [pid]))!
        } else await exec(ctx, 'UPDATE products SET selling_price_paise=?, purchase_price_paise=?, min_stock=? WHERE id=?', [p.pricePaise, p.costPaise, p.minStock, row.id])
        if (p.stock > 0) {
          const value = Math.round((p.stock * p.costPaise) / unitsPer(modeOf(row)))
          await moveStock(ctx, row, { type: 'opening', qty: p.stock, valuePaise: value, refType: 'opening', refId: row.id })
          await post(ctx, 'stock_opening', row.id, `${p.nameHi}: शुरुआती माल`, [dr('1200', value), cr('3900', value)])
        }
      }
      for (const [n, c] of i.customers.entries()) {
        const sub = { ...ctx, id: childId(ctx.id, `c${n}`) }
        const cid = await insert(ctx, 'customers', { uuid: sub.id, shop_id: ctx.me.shopId, account_type_id: c.type === 'monthly' ? 3 : 2, name: c.name, mobile: c.mobile, village: c.village, credit_limit_paise: Number(ctx.settings.default_credit_limit_paise ?? 200000), opening_balance_paise: c.balancePaise })
        if (c.balancePaise) await post(ctx, 'customer_opening', cid, `${c.name}: पुराना बाकी`, [...(await moveCustomer(sub, cid, { type: 'opening', paise: c.balancePaise, ref: { type: 'opening', id: cid }, note: 'पुराने फ़ोन से' })), cr('3900', c.balancePaise)])
      }
      for (const [n, s] of i.suppliers.entries()) {
        const sub = { ...ctx, id: childId(ctx.id, `s${n}`) }
        const sid = await insert(ctx, 'suppliers', { uuid: sub.id, shop_id: ctx.me.shopId, name: s.name, mobile: s.mobile, address: s.village, opening_balance_paise: s.balancePaise })
        if (s.balancePaise) await post(ctx, 'supplier_opening', sid, `${s.name}: पुराना बाकी`, [...(await moveSupplier(sub, sid, { type: 'opening', paise: s.balancePaise, ref: { type: 'opening', id: sid }, note: 'पुराने फ़ोन से' })), dr('3900', s.balancePaise)])
      }
      await audit(ctx, 'legacy_import', 'shop', ctx.me.shopId, { new: { products: i.products.length, customers: i.customers.length, suppliers: i.suppliers.length } })
      return { products: i.products.length, customers: i.customers.length, suppliers: i.suppliers.length }
    },
  }),
}
