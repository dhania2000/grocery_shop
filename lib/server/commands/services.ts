import { z } from 'zod'
import { BANK_NEXT, JOB_CLOSED, JOB_NEXT, JOB_STATUS, commissionFor, type BankStatus, type JobStatus } from '@/lib/core'
import { UserError } from '../errors'
import {
  audit, byUuid, can, command, cr, dr, exec, insert, moveCustomer, moveMoney, need, nextNo, notify, one, own, post, reverse, rows, type Ctx, type Line, type Row,
} from '../engine'
import { date, id, mobile, money, moveTenders, optDate, optText, paise, sum, tender, text, uuid } from './shared'

/** Operators work on their own jobs; the owner and manager see all of them. */
export async function jobFor(ctx: Ctx, jobUuid: string) {
  const j = await byUuid(ctx, 'service_requests', jobUuid, 'काम')
  if (!can(ctx, 'service.view_all') && j.created_by !== ctx.me.id && j.assigned_to !== ctx.me.id) throw new UserError('यह काम आपका नहीं है')
  return j
}
/** Work can be given only to people of this shop. */
async function colleague(ctx: Ctx, userId: number | null | undefined) {
  if (userId && !(await one(ctx, 'SELECT 1 FROM role_assignments WHERE user_id=? AND shop_id=?', [userId, ctx.me.shopId]))) throw new UserError('कर्मचारी नहीं मिला')
}
const dueOf = (j: Row) => j.total_paise - j.paid_paise - j.khata_paise - j.refunded_paise

async function history(ctx: Ctx, jobId: number, from: string | null, to: string, note?: string | null) {
  await insert(ctx, 'service_status_history', { service_request_id: jobId, from_status: from, to_status: to, note: note ?? null, changed_by: ctx.me.id, changed_at: ctx.at })
}

export async function ratesOf(ctx: Ctx) {
  return (await rows(ctx, 'SELECT * FROM commission_rates WHERE shop_id=?', [ctx.me.shopId])).map((r) => ({
    providerId: r.provider_id, txnType: r.txn_type, minPaise: r.min_paise, maxPaise: r.max_paise, fixedPaise: r.fixed_paise, rateBp: r.rate_bp, capPaise: r.cap_paise, validFrom: r.valid_from, validTo: r.valid_to,
  }))
}

/** Principal is never income. Only the customer charge is, and commission once it really arrives. */
async function postBanking(ctx: Ctx, t: Row) {
  const via = { method: t.paid_via as 'cash' | 'upi' }
  const ref = { type: 'banking', id: t.id, no: t.txn_no, note: t.txn_no }
  const lines: Line[] = [cr('4300', t.customer_charge_paise)]
  if (['aeps_withdrawal', 'micro_atm'].includes(t.txn_type)) {
    lines.push(dr('1110', t.amount_paise, ['provider', t.provider_id]), await moveMoney(ctx, { method: 'cash' }, -t.amount_paise, 'other', ref), await moveMoney(ctx, via, t.customer_charge_paise, 'other', ref))
  } else {
    lines.push(await moveMoney(ctx, via, t.amount_paise + t.customer_charge_paise, 'other', ref))
    if (t.amount_paise > 0) lines.push(await moveMoney(ctx, { method: 'wallet', accountId: t.wallet_account_id }, -t.amount_paise, 'service_debit', ref))
  }
  await post(ctx, 'banking', t.id, `बैंक सेवा ${t.txn_no}`, lines)
  if (t.expected_commission_paise > 0)
    await insert(ctx, 'commission_records', { uuid: ctx.id, shop_id: ctx.me.shopId, provider_id: t.provider_id, source_type: t.txn_type === 'recharge' ? 'recharge' : 'banking', source_id: t.id, expected_paise: t.expected_commission_paise })
}

export const serviceCommands = {
  'job.create': command({
    perm: ['service.manage'],
    schema: z.object({
      serviceId: id, applicant: text(150).min(1, 'आवेदक का नाम डालें'), mobile, customerUuid: uuid.nullish(), govtFeePaise: paise, portalPaise: paise.default(0), chargePaise: paise, otherPaise: paise.default(0),
      payments: z.array(tender).max(6).default([]), toKhata: z.boolean().default(false), documents: z.array(z.object({ name: text(80).min(1), received: z.boolean() })).max(30).default([]),
      expectedDate: optDate, assignedTo: id.nullish(), urgent: z.boolean().default(false), applicationNo: optText(80), note: optText(500), expectedCommissionPaise: paise.default(0),
    }),
    async run(ctx, i) {
      const s = await one(ctx, `SELECT sc.*, c.portal, c.name_en group_en FROM service_catalog sc JOIN service_categories c ON c.id=sc.category_id WHERE sc.id=? AND sc.shop_id=? AND sc.is_active=1`, [i.serviceId, ctx.me.shopId])
      if (!s) throw new UserError('सेवा चुनें')
      await colleague(ctx, i.assignedTo)
      const c = i.customerUuid ? await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक') : null
      const total = i.govtFeePaise + i.portalPaise + i.chargePaise + i.otherPaise
      const paid = sum(i.payments)
      if (paid > total) throw new UserError('ज़्यादा पैसे लिखे हैं')
      const khata = i.toKhata ? total - paid : 0
      if (khata > 0) {
        if (!c) throw new UserError('उधार के लिए ग्राहक चुनें')
        need(ctx, 'credit.create')
      }
      const income = s.group_en === 'Print & photocopy' ? '4130' : s.portal === 'csc' ? '4110' : s.portal === 'emitra' ? '4120' : '4100'
      const missing = i.documents.some((d) => !d.received)
      const jobNo = await nextNo(ctx, 'service', 'JB')
      const jobId = await insert(ctx, 'service_requests', {
        uuid: ctx.id, shop_id: ctx.me.shopId, job_no: jobNo, service_id: s.id, customer_id: c?.id ?? null, applicant_name: i.applicant, applicant_mobile: i.mobile, application_no: i.applicationNo,
        govt_fee_paise: i.govtFeePaise, portal_charge_paise: i.portalPaise, service_charge_paise: i.chargePaise, other_charge_paise: i.otherPaise, total_paise: total, paid_paise: paid, khata_paise: khata, income_account: income,
        status: missing ? 'documents_pending' : 'received', priority: i.urgent ? 'urgent' : 'normal', expected_date: i.expectedDate, assigned_to: i.assignedTo ?? ctx.me.id, note: i.note, created_by: ctx.me.id, created_at: ctx.at,
      })
      for (const d of i.documents) await insert(ctx, 'service_request_documents', { service_request_id: jobId, document_type: d.name, status: d.received ? 'received' : 'pending' })
      await history(ctx, jobId, null, missing ? 'documents_pending' : 'received')
      const ref = { type: 'service', id: jobId, no: jobNo }
      const lines = await moveTenders(ctx, i.payments, 1, ref)
      if (khata > 0) lines.push(...(await moveCustomer(ctx, c!.id, { type: 'service_credit', paise: khata, ref, note: `${s.name_hi} ${jobNo}` })))
      // Government and portal fees only pass through the shop, so they are owed onward, not earned.
      await post(ctx, 'service', jobId, `${s.name_hi} ${jobNo}`, [...lines, dr('1105', total - paid - khata), cr('2020', i.govtFeePaise + i.portalPaise), cr(income, i.chargePaise + i.otherPaise)])
      if (i.expectedCommissionPaise > 0) await insert(ctx, 'commission_records', { uuid: ctx.id, shop_id: ctx.me.shopId, source_type: 'service', source_id: jobId, expected_paise: i.expectedCommissionPaise })
      return { jobNo }
    },
  }),

  'job.update': command({
    perm: ['service.manage'],
    schema: z.object({
      jobUuid: uuid, applicationNo: optText(80), expectedDate: optDate, followupDate: optDate, note: optText(500), assignedTo: id.nullish(), urgent: z.boolean().optional(),
      documents: z.array(z.object({ name: text(80).min(1), received: z.boolean() })).max(30).optional(),
    }),
    async run(ctx, i) {
      const j = await jobFor(ctx, i.jobUuid)
      await colleague(ctx, i.assignedTo)
      await exec(ctx, 'UPDATE service_requests SET ?, version=version+1 WHERE id=?', [{
        application_no: i.applicationNo, expected_date: i.expectedDate, followup_date: i.followupDate, note: i.note, ...(i.assignedTo ? { assigned_to: i.assignedTo } : {}), ...(i.urgent !== undefined ? { priority: i.urgent ? 'urgent' : 'normal' } : {}),
      }, j.id])
      for (const d of i.documents ?? []) {
        const old = await one(ctx, 'SELECT id, status FROM service_request_documents WHERE service_request_id=? AND document_type=?', [j.id, d.name])
        if (old) await exec(ctx, 'UPDATE service_request_documents SET status=? WHERE id=?', [d.received ? (old.status === 'pending' ? 'received' : old.status) : 'pending', old.id])
        else await insert(ctx, 'service_request_documents', { service_request_id: j.id, document_type: d.name, status: d.received ? 'received' : 'pending' })
      }
    },
  }),

  'job.status': command({
    perm: ['service.manage'],
    schema: z.object({ jobUuid: uuid, status: z.enum(Object.keys(JOB_STATUS) as [JobStatus, ...JobStatus[]]), note: optText(255), applicationNo: optText(80) }),
    async run(ctx, i) {
      const j = await jobFor(ctx, i.jobUuid)
      const from = (j.status === 'under_review' ? 'in_progress' : j.status) as JobStatus
      if (from === i.status) return
      if (!JOB_NEXT[from].includes(i.status)) throw new UserError(`"${JOB_STATUS[from]}" से "${JOB_STATUS[i.status]}" नहीं हो सकता`)
      if (i.status === 'cancelled' && j.paid_paise + j.khata_paise > j.refunded_paise) throw new UserError('पहले पैसे वापस करें, फिर रद्द करें')
      if (i.status === 'cancelled') await undoDue(ctx, j)
      await exec(ctx, 'UPDATE service_requests SET status=?, application_no=COALESCE(?, application_no), version=version+1 WHERE id=?', [i.status, i.applicationNo, j.id])
      await history(ctx, j.id, from, i.status, i.note)
      if (JOB_CLOSED.includes(i.status) && dueOf(j) > 0 && i.status === 'delivered') await notify(ctx, 'service_followup', `${j.job_no}: पैसे बाकी हैं`, `${j.applicant_name}`, 'service', j.id)
    },
  }),

  'job.collect': command({
    perm: ['service.manage'],
    schema: z.object({ jobUuid: uuid, tender }),
    async run(ctx, i) {
      const j = await jobFor(ctx, i.jobUuid)
      if (i.tender.paise > dueOf(j)) throw new UserError('बाकी से ज़्यादा रकम है')
      const line = await moveMoney(ctx, i.tender, i.tender.paise, 'other', { type: 'service', id: j.id, no: j.job_no })
      await exec(ctx, 'UPDATE service_requests SET paid_paise = paid_paise + ? WHERE id=?', [i.tender.paise, j.id])
      await post(ctx, 'service_payment', j.id, `${j.job_no}: पैसे मिले`, [line, cr('1105', i.tender.paise)])
    },
  }),

  /** The shop pays the collected fee to the government portal, usually from its wallet. */
  'job.pay_fee': command({
    perm: ['service.manage'],
    schema: z.object({ jobUuid: uuid, tender, referenceNo: optText(80) }),
    async run(ctx, i) {
      const j = await jobFor(ctx, i.jobUuid)
      const left = Math.max(0, j.govt_fee_paise + j.portal_charge_paise - j.fee_paid_paise)
      const line = await moveMoney(ctx, i.tender, -i.tender.paise, 'service_debit', { type: 'service_fee', id: j.id, no: i.referenceNo ?? j.job_no, note: j.job_no })
      await exec(ctx, 'UPDATE service_requests SET fee_paid_paise = fee_paid_paise + ? WHERE id=?', [i.tender.paise, j.id])
      const passThrough = Math.min(left, i.tender.paise)
      await post(ctx, 'service_fee', j.id, `${j.job_no}: सरकारी फीस जमा`, [line, dr('2020', passThrough), dr('5500', i.tender.paise - passThrough)])
    },
  }),

  'job.refund': command({
    perm: ['service.manage'],
    schema: z.object({ jobUuid: uuid, amountPaise: paise, refund: z.union([money, z.object({ method: z.literal('khata') })]), reason: text(255).min(3, 'कारण लिखें') }),
    async run(ctx, i) {
      const j = await jobFor(ctx, i.jobUuid)
      if (!can(ctx, 'sale.return') && !can(ctx, 'service.view_all')) throw new UserError('पैसे वापस करने की अनुमति नहीं है')
      if (j.status !== 'refund_pending') throw new UserError('पहले "रिफंड बाकी" करें')
      const amount = i.amountPaise
      if (amount > j.paid_paise + j.khata_paise - j.refunded_paise) throw new UserError('मिले हुए पैसों से ज़्यादा वापस नहीं हो सकता')
      if (i.refund.method === 'khata' && !j.customer_id) throw new UserError('ग्राहक नहीं है')
      const undone = await undoDue(ctx, j)
      const ref = { type: 'service_refund', id: j.id, no: j.job_no }
      const lines = i.refund.method === 'khata'
        ? await moveCustomer(ctx, j.customer_id, { type: 'sale_return', paise: -amount, ref, note: `${j.job_no} रिफंड` })
        : [await moveMoney(ctx, i.refund, -amount, 'refund', ref)]
      // Give back the fee still in our hands first, then our own charge. A fee the portal already
      // took is a real loss until the portal returns it.
      const held = Math.max(0, j.govt_fee_paise + j.portal_charge_paise - j.fee_paid_paise - undone.fees)
      const fee = Math.min(amount, held)
      const charge = Math.min(amount - fee, j.service_charge_paise + j.other_charge_paise - undone.charge)
      await post(ctx, 'service_refund', j.id, `${j.job_no}: रिफंड`, [...lines, dr('2020', fee), dr(j.income_account, charge), dr('5500', amount - fee - charge)])
      await exec(ctx, `UPDATE service_requests SET refunded_paise = refunded_paise + ?, status='refunded', version=version+1 WHERE id=?`, [amount, j.id])
      if (amount > 0 && i.refund.method !== 'khata') await insert(ctx, 'refunds', { uuid: ctx.id, shop_id: ctx.me.shopId, service_request_id: j.id, amount_paise: amount, method: i.refund.method === 'wallet' ? 'bank' : i.refund.method, created_by: ctx.me.id })
      await history(ctx, j.id, 'refund_pending', 'refunded', i.reason)
      await audit(ctx, 'service_refund', 'service', j.id, { new: amount, reason: i.reason })
    },
  }),

  'service.save': command({
    perm: ['settings.manage'],
    schema: z.object({
      id: id.nullish(), nameHi: text(150).min(1, 'सेवा का नाम डालें'), nameEn: optText(150), categoryId: id, documents: optText(1000), days: z.number().int().min(0).max(365).nullish(), refundPolicy: optText(255),
      govtFeePaise: paise, portalPaise: paise.default(0), chargePaise: paise, commissionPaise: paise.default(0), active: z.boolean().default(true),
    }),
    async run(ctx, i) {
      await own(ctx, 'service_categories', i.categoryId, 'सेवा का प्रकार')
      await own(ctx, 'service_catalog', i.id, 'सेवा')
      const data = { name_hi: i.nameHi, name_en: i.nameEn, category_id: i.categoryId, required_documents: i.documents, typical_days: i.days ?? null, refund_policy: i.refundPolicy, is_active: i.active, requires_followup: !!i.days }
      const sid = i.id ?? (await insert(ctx, 'service_catalog', { ...data, shop_id: ctx.me.shopId }))
      if (i.id) await exec(ctx, 'UPDATE service_catalog SET ? WHERE id=? AND shop_id=?', [data, i.id, ctx.me.shopId])
      await exec(ctx, 'UPDATE service_pricing SET valid_to=? WHERE service_id=? AND valid_to IS NULL', [ctx.date, sid])
      await insert(ctx, 'service_pricing', { service_id: sid, govt_fee_paise: i.govtFeePaise, portal_charge_paise: i.portalPaise, service_charge_paise: i.chargePaise, expected_commission_paise: i.commissionPaise, valid_from: ctx.date })
      await audit(ctx, 'service_save', 'service_catalog', sid, { new: i })
      return { id: sid }
    },
  }),

  /* ---------------- AEPS and other banking records ---------------- */

  'banking.create': command({
    perm: ['banking.manage'],
    schema: z.object({
      type: z.enum(['aeps_withdrawal', 'micro_atm', 'aeps_balance', 'aeps_deposit', 'money_transfer', 'recharge', 'bill_payment', 'other']), providerId: id, walletId: id.nullish(), customerUuid: uuid.nullish(), customerName: optText(150), customerMobile: mobile,
      last4: z.string().regex(/^\d{4}$/, 'आखिरी 4 अंक ही डालें').nullish(), amountPaise: paise, chargePaise: paise.default(0), commissionPaise: paise.nullish(), paidVia: z.enum(['cash', 'upi']).default('cash'),
      rrn: z.string().trim().max(40).regex(/^[A-Za-z0-9-]*$/).nullish().transform((v) => v || null), status: z.enum(['success', 'pending', 'failed']), note: optText(255),
    }),
    async run(ctx, i) {
      const p = await one(ctx, 'SELECT * FROM banking_providers WHERE id=? AND shop_id=? AND is_active=1', [i.providerId, ctx.me.shopId])
      if (!p) throw new UserError('कंपनी / पोर्टल चुनें')
      await own(ctx, 'wallet_accounts', i.walletId, 'वॉलेट')
      if (i.type !== 'aeps_balance' && i.amountPaise <= 0) throw new UserError('रकम डालें')
      const amount = i.type === 'aeps_balance' ? 0 : i.amountPaise
      if (i.rrn && (await one(ctx, 'SELECT 1 FROM banking_transactions WHERE provider_id=? AND provider_ref_no=?', [p.id, i.rrn]))) throw new UserError('यह RRN पहले लिखा जा चुका है')
      const twin = await one(ctx, `SELECT txn_no FROM banking_transactions WHERE shop_id=? AND txn_type=? AND amount_paise=? AND aadhaar_last4 <=> ? AND status <> 'failed' AND provider_ref_no <=> ?
          AND ABS(TIMESTAMPDIFF(SECOND, created_at, ?)) < 120 LIMIT 1`, [ctx.me.shopId, i.type, amount, i.last4 ?? null, i.rrn, ctx.at])
      if (twin && i.type !== 'aeps_balance') throw new UserError(`यह लेन-देन अभी ${twin.txn_no} में लिखा जा चुका है`)
      const wallet = i.walletId ?? (await one(ctx, 'SELECT id FROM wallet_accounts WHERE provider_id=? AND shop_id=? AND is_active=1 ORDER BY id LIMIT 1', [p.id, ctx.me.shopId]))?.id ?? null
      const c = i.customerUuid ? await byUuid(ctx, 'customers', i.customerUuid, 'ग्राहक') : null
      const no = await nextNo(ctx, 'banking', 'BK')
      const expected = i.commissionPaise ?? commissionFor(await ratesOf(ctx), p.id, i.type, amount, ctx.date) ?? 0
      const tid = await insert(ctx, 'banking_transactions', {
        uuid: ctx.id, shop_id: ctx.me.shopId, txn_no: no, provider_id: p.id, wallet_account_id: wallet, txn_type: i.type, customer_id: c?.id ?? null, customer_name: i.customerName ?? c?.name ?? null, customer_mobile: i.customerMobile,
        aadhaar_last4: i.last4 ?? null, amount_paise: amount, customer_charge_paise: i.chargePaise, expected_commission_paise: expected, cash_paid_paise: ['aeps_withdrawal', 'micro_atm'].includes(i.type) && i.status === 'success' ? amount : 0,
        provider_ref_no: i.rrn, rrn: i.rrn, status: i.status, paid_via: i.paidVia, dispute_note: i.note, created_by: ctx.me.id, created_at: ctx.at,
      })
      if (i.status === 'success') await postBanking(ctx, (await one(ctx, 'SELECT * FROM banking_transactions WHERE id=?', [tid]))!)
      return { txnNo: no, commissionPaise: expected }
    },
  }),

  'banking.status': command({
    perm: ['banking.manage'],
    schema: z.object({ txnUuid: uuid, status: z.enum(['success', 'failed', 'reversed', 'disputed', 'refunded']), note: optText(500), refund: money.optional() }),
    async run(ctx, i) {
      const t = await byUuid(ctx, 'banking_transactions', i.txnUuid, 'लेन-देन')
      if (!BANK_NEXT[t.status as BankStatus]?.includes(i.status)) throw new UserError('यह बदलाव नहीं हो सकता')
      const posted = !!(await one(ctx, `SELECT 1 FROM journal_entries je WHERE source_type='banking' AND source_id=? AND reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM journal_entries r WHERE r.reverses_id=je.id)`, [t.id]))
      let next: string = i.status
      if (i.status === 'success' && !posted) await postBanking(ctx, t)
      if ((i.status === 'reversed' || i.status === 'failed') && posted) {
        if (t.settled_paise > 0) throw new UserError('पैसा आ चुका है, पहले हिसाब ठीक करें')
        await exec(ctx, `UPDATE commission_records SET status='cancelled' WHERE source_id=? AND source_type IN ('banking','recharge')`, [t.id])
        if (['aeps_withdrawal', 'micro_atm'].includes(t.txn_type) || t.amount_paise === 0) await reverse(ctx, ['banking'], t.id, `बैंक सेवा ${t.txn_no} वापस`)
        else {
          // The portal gave the money back; the customer is still waiting for theirs.
          const ref = { type: 'banking', id: t.id, no: t.txn_no, note: `${t.txn_no} वापस` }
          const back = await moveMoney(ctx, { method: 'wallet', accountId: t.wallet_account_id }, t.amount_paise, 'refund', ref)
          await post(ctx, 'banking_reversal', t.id, `बैंक सेवा ${t.txn_no} वापस`, [back, dr('4300', t.customer_charge_paise), cr('2040', t.amount_paise + t.customer_charge_paise)])
          next = 'refund_pending'
        }
      }
      if (i.status === 'refunded') {
        const total = t.amount_paise + t.customer_charge_paise
        const out = await moveMoney(ctx, i.refund ?? { method: 'cash' }, -total, 'refund', { type: 'banking', id: t.id, no: t.txn_no })
        await post(ctx, 'banking_refund', t.id, `${t.txn_no}: ग्राहक को पैसे लौटाए`, [out, dr('2040', total)])
      }
      await exec(ctx, 'UPDATE banking_transactions SET status=?, dispute_note=COALESCE(?, dispute_note), cash_paid_paise=? WHERE id=?', [next, i.note, next === 'success' ? t.amount_paise : t.cash_paid_paise, t.id])
      await audit(ctx, 'banking_status', 'banking', t.id, { old: t.status, new: next, reason: i.note ?? undefined })
      return { status: next }
    },
  }),

  /** Provider pays the shop back. Commission becomes income here, because here it is real. */
  'banking.settle': command({
    perm: ['settlement.manage'],
    schema: z.object({
      items: z.array(z.object({ txnUuid: uuid, principalPaise: paise, commissionPaise: paise })).min(1).max(500), account: z.object({ method: z.enum(['bank', 'wallet', 'upi']), accountId: id.optional() }),
      chargesPaise: paise.default(0), tdsPaise: paise.default(0), referenceNo: optText(80), date: date.optional(), note: optText(255),
    }),
    async run(ctx, i) {
      const txns: { t: Row; principal: number; commission: number }[] = []
      for (const it of i.items) {
        const t = await byUuid(ctx, 'banking_transactions', it.txnUuid, 'लेन-देन')
        if (t.status !== 'success') throw new UserError(`${t.txn_no} पूरा नहीं हुआ है`)
        if (t.settlement_status === 'settled') throw new UserError(`${t.txn_no} का पैसा पहले ही आ चुका है`)
        const claim = ['aeps_withdrawal', 'micro_atm'].includes(t.txn_type) ? t.amount_paise - t.settled_paise : 0
        if (it.principalPaise > claim) throw new UserError(`${t.txn_no}: रकम ज़्यादा है`)
        txns.push({ t, principal: it.principalPaise, commission: it.commissionPaise })
      }
      const provider = txns[0].t.provider_id
      if (txns.some((x) => x.t.provider_id !== provider)) throw new UserError('एक बार में एक ही कंपनी का हिसाब करें')
      const principal = txns.reduce((s, x) => s + x.principal, 0)
      const commission = txns.reduce((s, x) => s + x.commission, 0)
      const received = principal + commission - i.chargesPaise - i.tdsPaise
      if (received < 0) throw new UserError('कटौती ज़्यादा है')
      const short = txns.some((x) => ['aeps_withdrawal', 'micro_atm'].includes(x.t.txn_type) && x.principal < x.t.amount_paise - x.t.settled_paise)
      const sid = await insert(ctx, 'provider_settlements', {
        uuid: ctx.id, shop_id: ctx.me.shopId, provider_id: provider, bank_account_id: i.account.method === 'bank' ? i.account.accountId : null, settlement_date: i.date ?? ctx.date, amount_paise: received, charges_paise: i.chargesPaise,
        tds_paise: i.tdsPaise, reference_no: i.referenceNo, status: short ? 'partial' : 'received', note: i.note, created_by: ctx.me.id,
      })
      const ref = { type: 'settlement', id: sid, no: i.referenceNo ?? undefined }
      const line = await moveMoney(ctx, i.account, received, 'settlement_in', ref)
      for (const x of txns) {
        const settled = x.t.settled_paise + x.principal
        const isClaim = ['aeps_withdrawal', 'micro_atm'].includes(x.t.txn_type)
        await exec(ctx, 'UPDATE banking_transactions SET settled_paise=?, actual_commission_paise=COALESCE(actual_commission_paise,0)+?, settlement_status=? WHERE id=?', [settled, x.commission, isClaim && settled < x.t.amount_paise ? 'partially_settled' : 'settled', x.t.id])
        await insert(ctx, 'settlement_allocations', { provider_settlement_id: sid, banking_transaction_id: x.t.id, amount_paise: x.principal + x.commission })
        await exec(ctx, `UPDATE commission_records SET received_paise=received_paise+?, status=IF(received_paise>=expected_paise,'received','short'), received_at=?, provider_settlement_id=? WHERE source_id=? AND source_type IN ('banking','recharge')`, [x.commission, ctx.at, sid, x.t.id])
      }
      await post(ctx, 'settlement', sid, 'कंपनी से पैसा आया', [line, dr('5500', i.chargesPaise), dr('1320', i.tdsPaise), cr('1110', principal, ['provider', provider]), cr('4200', commission)])
      await audit(ctx, 'settlement', 'settlement', sid, { new: { principal, commission, received } })
      return { receivedPaise: received }
    },
  }),

  'commission.receive': command({
    perm: ['settlement.manage'],
    schema: z.object({ jobUuid: uuid.nullish(), providerId: id.nullish(), tender, tdsPaise: paise.default(0), note: optText(255) }),
    async run(ctx, i) {
      const j = i.jobUuid ? await byUuid(ctx, 'service_requests', i.jobUuid, 'काम') : null
      await own(ctx, 'banking_providers', i.providerId, 'कंपनी')
      const gross = i.tender.paise + i.tdsPaise
      const rec = j ? await one(ctx, `SELECT id FROM commission_records WHERE source_type='service' AND source_id=?`, [j.id]) : undefined
      if (rec) await exec(ctx, `UPDATE commission_records SET received_paise=received_paise+?, tds_paise=tds_paise+?, status=IF(received_paise>=expected_paise,'received','short'), received_at=? WHERE id=?`, [gross, i.tdsPaise, ctx.at, rec.id])
      const cid = rec?.id ?? (await insert(ctx, 'commission_records', { uuid: ctx.id, shop_id: ctx.me.shopId, provider_id: i.providerId ?? null, source_type: j ? 'service' : 'other', source_id: j?.id ?? null, received_paise: gross, tds_paise: i.tdsPaise, status: 'received', received_at: ctx.at }))
      const line = await moveMoney(ctx, i.tender, i.tender.paise, 'commission_credit', { type: 'commission', id: cid, note: i.note ?? undefined })
      await post(ctx, 'commission', cid, i.note ?? 'कमीशन मिला', [line, dr('1320', i.tdsPaise), cr('4200', gross)])
    },
  }),

  'provider.save': command({
    perm: ['settlement.manage'],
    schema: z.object({ id: id.nullish(), name: text(100).min(1, 'नाम डालें'), type: z.enum(['aeps', 'dmt', 'micro_atm', 'bill_pay', 'recharge', 'csc_wallet', 'emitra_wallet', 'other']), active: z.boolean().default(true) }),
    async run(ctx, i) {
      if (i.id) await exec(ctx, 'UPDATE banking_providers SET name=?, provider_type=?, is_active=? WHERE id=? AND shop_id=?', [i.name, i.type, i.active, i.id, ctx.me.shopId])
      else {
        const pid = await insert(ctx, 'banking_providers', { shop_id: ctx.me.shopId, name: i.name, provider_type: i.type })
        await insert(ctx, 'wallet_accounts', { shop_id: ctx.me.shopId, provider_id: pid, name: `${i.name} वॉलेट` })
      }
      await audit(ctx, 'provider_save', 'provider', i.id ?? null, { new: i })
    },
  }),

  'rate.save': command({
    perm: ['settlement.manage'],
    schema: z.object({ providerId: id, txnType: text(30).min(1), minPaise: paise.default(0), maxPaise: paise.nullish(), fixedPaise: paise.default(0), rateBp: z.number().int().min(0).max(10000).default(0), capPaise: paise.nullish(), validFrom: date }),
    async run(ctx, i) {
      await own(ctx, 'banking_providers', i.providerId, 'कंपनी')
      await exec(ctx, 'UPDATE commission_rates SET valid_to=DATE_SUB(?, INTERVAL 1 DAY) WHERE provider_id=? AND txn_type=? AND min_paise=? AND valid_to IS NULL AND shop_id=?', [i.validFrom, i.providerId, i.txnType, i.minPaise, ctx.me.shopId])
      await insert(ctx, 'commission_rates', { shop_id: ctx.me.shopId, provider_id: i.providerId, txn_type: i.txnType, min_paise: i.minPaise, max_paise: i.maxPaise ?? null, fixed_paise: i.fixedPaise, rate_bp: i.rateBp, cap_paise: i.capPaise ?? null, valid_from: i.validFrom })
      await audit(ctx, 'commission_rate', 'provider', i.providerId, { new: i })
    },
  }),
}

/** Cancelled work: nobody owes the unpaid part any more. */
async function undoDue(ctx: Ctx, j: Row) {
  const due = dueOf(j)
  if (due <= 0) return { fees: 0, charge: 0 }
  const fees = Math.min(due, Math.max(0, j.govt_fee_paise + j.portal_charge_paise - j.fee_paid_paise))
  await post(ctx, 'service_cancel', j.id, `${j.job_no}: बाकी हटाया`, [cr('1105', due), dr('2020', fees), dr(j.income_account, due - fees)])
  await exec(ctx, 'UPDATE service_requests SET total_paise = total_paise - ? WHERE id=?', [due, j.id])
  return { fees, charge: due - fees }
}
