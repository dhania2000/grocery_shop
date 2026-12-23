import { billTotals, unitsPer, type JobStatus } from './core'
import { BANK_TYPES, db, type BankTxn, type Customer, type Expense, type JobDoc, type Product, type PurchaseLine, type ServiceJob, type Supplier } from './db'
import { getRef, send } from './sync'

/**
 * Everything that works without internet. Each action updates this phone at once and queues the
 * same command for the server, which posts the real accounts and answers with the final numbers.
 */
export type Method = { method: 'cash' | 'upi' | 'bank' | 'wallet'; accountId?: number }
export type Tender = Method & { paise: number }
export type CartLine = {
  key: string; productUuid?: string; name: string; mode: Product['mode']; qtyBase: number; qtyLabel: string; byAmount?: boolean
  unitPricePaise: number; discountPaise: number; free: boolean; costPaise?: number | null; packs?: string
}
const sum = (l: Tender[]) => l.reduce((s, t) => s + t.paise, 0)
const cashOf = (l: Tender[]) => sum(l.filter((t) => t.method === 'cash'))
const text = (s?: string | null) => s?.trim() || undefined

async function owe(customerUuid: string, paise: number, e: { txnType: string; note?: string; method?: string; saleUuid?: string; dueDate?: string | null; khata?: 'temporary' | 'monthly' }, at: number) {
  const c = await db.customers.get(customerUuid)
  if (!c) throw new Error('ग्राहक नहीं मिला')
  const khata = e.khata ?? (c.type === 'monthly' ? 'monthly' : 'temporary')
  const balance = c.balancePaise + paise
  await db.customers.update(customerUuid, { balancePaise: balance, ...(khata === 'monthly' ? { monthlyPaise: c.monthlyPaise + paise } : { tempPaise: c.tempPaise + paise }) })
  await db.ledger.add({ uuid: crypto.randomUUID(), customerUuid, kind: paise > 0 ? 'credit' : 'payment', txnType: e.txnType, khata, amountPaise: Math.abs(paise), openPaise: Math.max(0, paise), balanceAfterPaise: balance, method: e.method, note: e.note, saleUuid: e.saleUuid, dueDate: e.dueDate, createdAt: at })
}

/** This customer's own price, else a running offer, else the usual price. */
export const priceFor = (p: Product, c?: Customer) => c?.prices?.[p.uuid] ?? (p.offerPaise && (p.offerUntil ?? 0) > Date.now() ? p.offerPaise : p.pricePaise)
export const roundsBill = (settings?: Record<string, string>) => settings?.round_bill_to_rupee !== '0'

export async function completeSale(i: { lines: CartLine[]; billDiscountPaise: number; payments: Tender[]; customerUuid?: string; dueDate?: string | null; note?: string; cashReceivedPaise?: number }) {
  if (!i.lines.length) throw new Error('बिल खाली है')
  const t = billTotals(i.lines, i.billDiscountPaise, roundsBill((await getRef())?.settings))
  const payments = i.payments.filter((p) => p.paise > 0)
  const credit = t.total - sum(payments)
  if (credit < 0) throw new Error('पैसे बिल से ज़्यादा हैं')
  if (credit > 0 && !i.customerUuid) throw new Error('उधार के लिए ग्राहक चुनें')
  const need = new Map<string, number>()
  for (const l of i.lines) if (l.productUuid) need.set(l.productUuid, (need.get(l.productUuid) ?? 0) + l.qtyBase)
  for (const [id, q] of need) {
    const p = await db.products.get(id)
    if (p && p.stock < q) throw new Error(`${p.nameHi} का माल कम है, पहले माल चढ़ाएँ`)
  }
  const payload = {
    lines: i.lines.map((l) => ({ productUuid: l.productUuid ?? null, name: l.name, qtyBase: l.qtyBase, qtyLabel: l.qtyLabel, byAmount: !!l.byAmount, unitPricePaise: l.unitPricePaise, discountPaise: l.discountPaise, free: l.free, costPaise: l.costPaise ?? null })),
    billDiscountPaise: i.billDiscountPaise, payments, customerUuid: i.customerUuid ?? null, dueDate: i.dueDate ?? null, note: text(i.note), cashReceivedPaise: i.cashReceivedPaise ?? null,
  }
  return send('sale.create', payload, {
    cash: cashOf(payments),
    apply: async (id, at) => {
      for (const [pid, q] of need) { const p = await db.products.get(pid); if (p) await db.products.update(pid, { stock: p.stock - q, soldCount: p.soldCount + 1 }) }
      await db.sales.add({
        uuid: id, invoiceNo: null, totalPaise: t.total, roundPaise: t.roundOff, taxPaise: 0, costPaise: 0, hasUnverifiedCost: false, cashPaise: cashOf(payments), upiPaise: sum(payments.filter((p) => p.method === 'upi')), creditPaise: credit, cashReceivedPaise: i.cashReceivedPaise,
        discountPaise: i.billDiscountPaise + i.lines.reduce((s, l) => s + l.discountPaise, 0), status: 'completed', conflict: false, note: text(i.note), customerUuid: i.customerUuid, createdAt: at,
        items: i.lines.map((l) => ({ productUuid: l.productUuid, name: l.name, qtyBase: l.qtyBase, qtyLabel: l.qtyLabel, unitPricePaise: l.unitPricePaise, linePaise: billTotals([l], 0, false).total, discountPaise: l.discountPaise, free: l.free, returnedQty: 0, lineCostPaise: null })),
      })
      if (credit > 0) await owe(i.customerUuid!, credit, { txnType: 'credit_sale', note: 'सामान का उधार', saleUuid: id, dueDate: i.dueDate }, at)
    },
  })
}

export async function addCredit(customerUuid: string, paise: number, note?: string, dueDate?: string | null) {
  if (paise <= 0) throw new Error('रकम डालें')
  return send('credit.add', { customerUuid, paise, note: text(note), dueDate: dueDate || null }, { apply: (_, at) => owe(customerUuid, paise, { txnType: 'quick_credit', note: text(note), dueDate }, at) })
}
export async function receivePayment(customerUuid: string, tender: Tender, o: { khata?: 'temporary' | 'monthly'; entryUuids?: string[]; note?: string } = {}) {
  if (tender.paise <= 0) throw new Error('रकम डालें')
  return send('credit.collect', { customerUuid, tender, ...o }, { cash: cashOf([tender]), apply: (_, at) => owe(customerUuid, -tender.paise, { txnType: 'payment', method: tender.method, note: text(o.note) ?? 'पैसे मिले', khata: o.khata }, at) })
}

export type CustomerInput = Partial<Customer> & Pick<Customer, 'name' | 'type'> & { openingPaise?: number }
export async function saveCustomer(c: CustomerInput) {
  if (!c.name.trim()) throw new Error('नाम डालें')
  if (c.mobile && !/^[6-9]\d{9}$/.test(c.mobile)) throw new Error('मोबाइल नंबर 10 अंक का होना चाहिए')
  const payload = {
    uuid: c.uuid ?? null, name: c.name, nickname: text(c.nickname), mobile: text(c.mobile) ?? null, village: text(c.village), address: text(c.address), type: c.type, ...(c.creditLimitPaise === undefined ? {} : { creditLimitPaise: c.creditLimitPaise }), openingPaise: c.uuid ? 0 : c.openingPaise ?? 0,
    billingDay: c.billingDay ?? null, notes: text(c.notes), photo: c.photo ?? null, reminder: c.reminder ?? true, ...(c.consent === undefined ? {} : { whatsappConsent: c.consent }),
  }
  const id = await send('customer.save', payload, {
    apply: async (id, at) => {
      if (c.uuid) return db.customers.update(c.uuid, { ...c, mobile: text(c.mobile) })
      const open = c.openingPaise ?? 0
      return db.customers.add({ creditLimitPaise: Number((await getRef())?.settings.default_credit_limit_paise ?? 200000), reminder: true, consent: false, prices: {}, ...c, uuid: id, mobile: text(c.mobile), balancePaise: open, tempPaise: c.type === 'udhar' ? open : 0, monthlyPaise: c.type === 'monthly' ? open : 0, createdAt: at })
    },
  })
  return c.uuid ?? id
}

export type ProductInput = Pick<Product, 'nameHi' | 'mode' | 'pricePaise' | 'category'> & Partial<Product> & { openingStock?: number }
export async function saveProduct(p: ProductInput) {
  if (!p.nameHi.trim()) throw new Error('सामान का नाम डालें')
  if (!p.uuid && (await db.products.filter((x) => x.nameHi === p.nameHi.trim()).count())) throw new Error(`"${p.nameHi.trim()}" पहले से है`)
  const payload = {
    uuid: p.uuid ?? null, nameHi: p.nameHi, nameEn: text(p.nameEn), category: p.category, subcategory: text(p.subcategory), mode: p.mode, brand: text(p.brand), description: text(p.description), pricePaise: p.pricePaise, ...(p.costPaise === undefined ? {} : { costPaise: p.costPaise }),
    mrpPaise: p.mrpPaise || null, wholesalePaise: p.wholesalePaise || null, minStock: p.minStock ?? 0, reorderQty: p.reorderQty ?? 0, openingStock: p.uuid ? 0 : p.openingStock ?? 0, taxConfigId: p.taxConfigId ?? null, hsn: text(p.hsn), trackExpiry: p.trackExpiry ?? false,
    favorite: p.favorite ?? false, active: p.active ?? true, aliases: p.aliases ?? [], image: p.image ?? null, packLabel: text(p.packLabel), packQty: p.packQty || null, supplierUuid: p.supplierUuid ?? null,
    ...(p.groupUuid === undefined ? {} : { groupUuid: p.groupUuid }), ...(p.masterUuid === undefined ? {} : { masterUuid: p.masterUuid }), ...(p.netQty === undefined ? {} : { netQty: p.netQty || null, netUnit: (p.netUnit ?? null) as 'g' | 'ml' | 'pc' | null }), ...(p.attrs === undefined ? {} : { attrs: p.attrs }),
  }
  const id = await send('product.save', payload, {
    apply: async (id, at) => {
      const { openingStock, ...row } = p
      if (p.uuid) return db.products.update(p.uuid, row)
      return db.products.add({ nameEn: '', costPaise: 0, expiredQty: 0, minStock: 0, reorderQty: 0, favorite: false, active: true, aliases: [], soldCount: 0, trackExpiry: false, ...row, uuid: id, stock: openingStock ?? 0, createdAt: at })
    },
  })
  return p.uuid ?? id
}

/** First price, cost and stock of items that were chosen from the library. */
export const fillProducts = (rows: { uuid: string; pricePaise: number; costPaise?: number; stock: number }[]) => send('product.fill', { rows }, {
  apply: async () => { for (const r of rows) await db.products.where('uuid').equals(r.uuid).modify((p) => { p.pricePaise = r.pricePaise; if (r.costPaise !== undefined) p.costPaise = r.costPaise; p.stock += r.stock }) },
})

export async function addExpense(e: { category: string; tender: Tender; kind: Expense['kind']; vendor?: string; note?: string; recurrence?: 'none' | 'monthly' | 'yearly'; attachmentId?: number }) {
  if (e.tender.paise <= 0) throw new Error('रकम डालें')
  return send('expense.create', { ...e, vendor: text(e.vendor), note: text(e.note) }, {
    cash: -cashOf([e.tender]),
    apply: (id, at) => db.expenses.add({ uuid: id, category: e.category, amountPaise: e.tender.paise, method: e.tender.method, personal: e.kind === 'personal', kind: e.kind, vendor: text(e.vendor), note: text(e.note), recurrence: e.recurrence, createdAt: at }),
  })
}

export async function addJob(j: { serviceId: number; service: string; applicant: string; mobile?: string; customerUuid?: string; govtFeePaise: number; portalPaise: number; chargePaise: number; otherPaise: number; payments: Tender[]; toKhata: boolean; documents: JobDoc[]; expectedDate?: string | null; assignedTo?: number; urgent: boolean; note?: string; expectedCommissionPaise?: number }) {
  if (!j.applicant.trim()) throw new Error('आवेदक का नाम डालें')
  if (j.mobile && !/^[6-9]\d{9}$/.test(j.mobile)) throw new Error('मोबाइल नंबर 10 अंक का होना चाहिए')
  const total = j.govtFeePaise + j.portalPaise + j.chargePaise + j.otherPaise
  const payments = j.payments.filter((p) => p.paise > 0)
  const paid = sum(payments)
  if (paid > total) throw new Error('पैसे कुल से ज़्यादा हैं')
  const { service, ...rest } = j
  return send('job.create', { ...rest, payments, mobile: j.mobile || null, documents: j.documents.map(({ name, received }) => ({ name, received })), note: text(j.note) }, {
    cash: cashOf(payments),
    apply: async (id, at) => {
      const khata = j.toKhata ? total - paid : 0
      await db.services.add({ uuid: id, jobNo: null, serviceId: j.serviceId, service, applicant: j.applicant.trim(), mobile: j.mobile || undefined, customerUuid: j.customerUuid, govtFeePaise: j.govtFeePaise, portalPaise: j.portalPaise, chargePaise: j.chargePaise, otherPaise: j.otherPaise, totalPaise: total, paidPaise: paid, khataPaise: khata, feePaidPaise: 0, refundedPaise: 0, status: j.documents.some((d) => !d.received) ? 'documents_pending' : 'received', urgent: j.urgent, expectedDate: j.expectedDate, assignedTo: j.assignedTo, note: text(j.note), documents: j.documents, createdAt: at, updatedAt: at })
      if (khata > 0 && j.customerUuid) await owe(j.customerUuid, khata, { txnType: 'service_credit', note: service }, at)
    },
  })
}
export const setJobStatus = (j: ServiceJob, status: JobStatus, note?: string, applicationNo?: string) =>
  send('job.status', { jobUuid: j.uuid, status, note: text(note), applicationNo: text(applicationNo) }, { apply: (_, at) => db.services.update(j.uuid, { status, updatedAt: at, ...(applicationNo ? { applicationNo } : {}) }) })
export async function collectJob(j: ServiceJob, tender: Tender) {
  if (tender.paise <= 0 || tender.paise > j.totalPaise - j.paidPaise - j.khataPaise) throw new Error('रकम गलत है')
  return send('job.collect', { jobUuid: j.uuid, tender }, { cash: cashOf([tender]), apply: () => db.services.update(j.uuid, { paidPaise: j.paidPaise + tender.paise }) })
}

export async function addBankTxn(t: Pick<BankTxn, 'type' | 'providerId' | 'provider' | 'customerName' | 'mobile' | 'refLast4' | 'rrn' | 'principalPaise' | 'chargePaise' | 'expectedCommissionPaise'> & { status: 'success' | 'pending' | 'failed'; paidVia: 'cash' | 'upi'; walletId?: number; note?: string }) {
  if (t.type !== 'aeps_balance' && t.principalPaise <= 0) throw new Error('रकम डालें')
  if (t.refLast4 && !/^\d{4}$/.test(t.refLast4)) throw new Error('आधार / खाते के आखिरी 4 अंक ही डालें')
  const recent = await db.bankTxns.where('createdAt').above(Date.now() - 120000).toArray()
  if (recent.some((r) => r.type === t.type && r.principalPaise === t.principalPaise && r.refLast4 === t.refLast4 && r.rrn === t.rrn && r.status !== 'failed')) throw new Error('यही लेन-देन अभी लिखा जा चुका है')
  const dir = BANK_TYPES[t.type].cash
  const cash = t.status === 'success' ? (dir === 'out' ? -t.principalPaise + (t.paidVia === 'cash' ? t.chargePaise : 0) : t.paidVia === 'cash' ? t.chargePaise + (dir === 'in' ? t.principalPaise : 0) : 0) : 0
  return send('banking.create', { type: t.type, providerId: t.providerId, walletId: t.walletId ?? null, customerName: text(t.customerName), customerMobile: text(t.mobile) ?? null, last4: text(t.refLast4) ?? null, amountPaise: t.principalPaise, chargePaise: t.chargePaise, commissionPaise: t.expectedCommissionPaise, paidVia: t.paidVia, rrn: text(t.rrn) ?? null, status: t.status, note: text(t.note) }, {
    cash, apply: (id, at) => db.bankTxns.add({ uuid: id, txnNo: null, type: t.type, providerId: t.providerId, provider: t.provider, customerName: text(t.customerName), mobile: text(t.mobile), refLast4: text(t.refLast4), rrn: text(t.rrn), principalPaise: t.principalPaise, chargePaise: t.chargePaise, expectedCommissionPaise: t.expectedCommissionPaise, actualCommissionPaise: null, settledPaise: 0, settleStatus: 'pending', paidVia: t.paidVia, status: t.status, createdAt: at, updatedAt: at }),
  })
}

export async function saveSupplier(s: Partial<Supplier> & { name: string; openingPaise?: number }) {
  if (!s.name.trim()) throw new Error('सप्लायर का नाम डालें')
  if (s.mobile && !/^[6-9]\d{9}$/.test(s.mobile)) throw new Error('मोबाइल नंबर 10 अंक का होना चाहिए')
  const id = await send('supplier.save', { uuid: s.uuid ?? null, name: s.name, contact: text(s.contact), mobile: text(s.mobile) ?? null, village: text(s.village), gstin: text(s.gstin), termsDays: s.termsDays ?? 0, openingPaise: s.uuid ? 0 : s.openingPaise ?? 0, notes: text(s.notes) }, {
    apply: (id, at): Promise<unknown> => (s.uuid ? db.suppliers.update(s.uuid, s) : db.suppliers.add({ termsDays: 0, ...s, uuid: id, balancePaise: s.openingPaise ?? 0, createdAt: at })),
  })
  return s.uuid ?? id
}
async function oweSupplier(uuid: string, paise: number, at: number, note: string, method?: string) {
  const s = await db.suppliers.get(uuid)
  if (!s) throw new Error('सप्लायर नहीं मिला')
  await db.suppliers.update(uuid, { balancePaise: s.balancePaise + paise })
  await db.supplierLedger.add({ uuid: crypto.randomUUID(), supplierUuid: uuid, kind: paise > 0 ? 'purchase' : 'payment', amountPaise: Math.abs(paise), balanceAfterPaise: s.balancePaise + paise, method, note, createdAt: at })
}
export async function paySupplier(uuid: string, tender: Tender, note?: string, referenceNo?: string) {
  if (tender.paise <= 0) throw new Error('रकम डालें')
  return send('supplier.pay', { supplierUuid: uuid, tender, note: text(note), referenceNo: text(referenceNo) }, { cash: -cashOf([tender]), apply: (_, at) => oweSupplier(uuid, -tender.paise, at, text(note) ?? 'पैसे दिए', tender.method) })
}

export type PurchaseInput = PurchaseLine & { freeQtyBase?: number; batchNo?: string; expiryDate?: string; mfgDate?: string }
export async function recordPurchase(i: { supplierUuid?: string; lines: PurchaseInput[]; discountPaise: number; freightPaise: number; payments: Tender[]; invoiceNo?: string; dueDate?: string | null; attachmentId?: number; orderUuid?: string }) {
  if (!i.lines.length) throw new Error('कम से कम एक सामान जोड़ें')
  if (i.lines.some((l) => l.qtyBase <= 0 || l.linePaise <= 0)) throw new Error('मात्रा और रकम दोनों डालें')
  const goods = i.lines.reduce((s, l) => s + l.linePaise, 0)
  const total = goods - i.discountPaise + i.freightPaise
  const payments = i.payments.filter((p) => p.paise > 0)
  const paid = sum(payments)
  if (total < 0 || paid > total) throw new Error('पैसे की रकम गलत है')
  if (paid < total && !i.supplierUuid) throw new Error('उधार माल के लिए सप्लायर चुनें')
  return send('purchase.create', {
    ...i, supplierUuid: i.supplierUuid ?? null, payments, invoiceNo: text(i.invoiceNo), dueDate: i.dueDate || null, orderUuid: i.orderUuid ?? null, attachmentId: i.attachmentId ?? null,
    lines: i.lines.map(({ name: _n, batchNo, expiryDate, mfgDate, ...l }) => ({ ...l, batchNo: text(batchNo) ?? null, expiryDate: expiryDate || null, mfgDate: mfgDate || null })),
  }, {
    cash: -cashOf(payments),
    apply: async (id, at) => {
      for (const l of i.lines) {
        const p = await db.products.get(l.productUuid)
        if (!p) throw new Error(`${l.name} नहीं मिला`)
        const q = l.qtyBase + (l.freeQtyBase ?? 0)
        const share = l.linePaise + (goods > 0 ? ((i.freightPaise - i.discountPaise) * (l.linePaise)) / goods : 0)
        const old = Math.max(0, p.stock)
        await db.products.update(p.uuid, { stock: p.stock + q, costPaise: Math.round((old * p.costPaise + share * unitsPer(p.mode)) / (old + q)) })
      }
      await db.purchases.add({ uuid: id, purchaseNo: null, supplierUuid: i.supplierUuid, invoiceNo: text(i.invoiceNo), items: i.lines, totalPaise: total, paidPaise: paid, freightPaise: i.freightPaise, discountPaise: i.discountPaise, dueDate: i.dueDate, createdAt: at })
      if (i.supplierUuid) { await oweSupplier(i.supplierUuid, total, at, 'माल खरीदा'); if (paid) await oweSupplier(i.supplierUuid, -paid, at, 'खरीद के समय दिए', payments[0].method) }
    },
  })
}
