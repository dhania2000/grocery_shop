import type { Me } from '@/lib/permissions'
import { istDate, type CommissionRate } from '@/lib/core'
import type { Attrs } from '@/lib/library'
import { json, libraryReady, libraryRev, OWN_GROUPS, ownGroups } from './library'
import { sha256 } from './hash'
import { getPool } from './mysql'
import { OFF_BILL, offBillIds } from './off-bill'
import { profit, scoped } from './reports'

type R = Record<string, any>
export type Account = { id: number; name: string; active: boolean; balancePaise: number | null; bankName?: string; last4?: string; providerId?: number; lowPaise?: number }
export type Provider = { id: number; name: string; type: string; active: boolean }
export type Notice = { id: number; kind: string; title: string; body: string | null; isRead: boolean; at: number }
const ms = (d: Date | null) => (d ? +new Date(d) : null)
const MODE: Record<string, string> = { loose_weight: 'weight', loose_volume: 'volume', packed: 'packed' }
const group = <T extends R>(list: T[], key: string) => {
  const m = new Map<unknown, T[]>()
  for (const r of list) m.set(r[key], [...(m.get(r[key]) ?? []), r])
  return m
}

/** Everything this user's phone may keep. Fields the user may not see are never sent. */
export async function pull(me: Me, known?: string) {
  const all = async (sql: string, args: unknown[] = []) => (await getPool().query(scoped(me.shopId, sql), args))[0] as R[]
  const [shop] = await all('SELECT * FROM shops WHERE id={shop}')
  const today = istDate(Date.now())
  const library = (await libraryReady()) ? await libraryRev() : null
  const rev = `${shop.data_rev}.${sha256(JSON.stringify([me.id, me.role, [...me.permissions].sort(), today, library])).slice(0, 12)}`
  if (known === rev) return { rev, unchanged: true as const }

  const can = (...p: Me['permissions']) => p.some((x) => me.permissions.includes(x))
  const seesCost = can('product.view_cost')
  const seesCustomers = can('customer.manage', 'credit.create', 'credit.collect', 'service.manage')
  const seesBalances = can('customer.manage', 'credit.create', 'credit.collect')
  const seesAllSales = can('report.view', 'sale.return', 'sale.void')
  const seesSuppliers = can('supplier.pay', 'purchase.manage')
  const seesAllJobs = can('service.view_all')
  const seesAccounts = can('account.manage', 'settlement.manage')
  const none: R[] = []

  const [products, aliases, images, expired, offers, sold] = await Promise.all([
    all(`SELECT p.*, c.name_hi category, sc.name_hi subcategory, b.qty_on_hand, b.avg_cost_paise_per_sale_unit avg, s.uuid supplier${library ? ', cg.uuid grp, cv.uuid master' : ''} FROM products p ${library ? 'LEFT JOIN catalog_groups cg ON cg.id=p.group_id LEFT JOIN catalog_variants cv ON cv.id=p.master_variant_id' : ''} LEFT JOIN product_categories c ON c.id=p.category_id
      LEFT JOIN product_categories sc ON sc.id=p.subcategory_id LEFT JOIN inventory_balances b ON b.product_id=p.id LEFT JOIN suppliers s ON s.id=p.default_supplier_id WHERE p.shop_id={shop} AND p.deleted_at IS NULL`),
    all('SELECT a.product_id, a.alias FROM product_aliases a JOIN products p ON p.id=a.product_id WHERE p.shop_id={shop}'),
    all('SELECT i.product_id, i.url FROM product_images i JOIN products p ON p.id=i.product_id WHERE p.shop_id={shop} AND i.is_primary=1'),
    all(`SELECT product_id, SUM(IF(expiry_date < ?, qty_remaining, 0)) gone, MIN(IF(expiry_date >= ?, expiry_date, NULL)) next FROM product_batches JOIN products p ON p.id=product_id WHERE p.shop_id={shop} AND qty_remaining>0 AND expiry_date IS NOT NULL GROUP BY product_id`, [today, today]),
    all(`SELECT o.product_id, o.price_paise, o.valid_to FROM product_prices o JOIN products p ON p.id=o.product_id WHERE p.shop_id={shop} AND price_type='offer' AND (valid_from IS NULL OR valid_from<=UTC_TIMESTAMP()) AND valid_to>UTC_TIMESTAMP() ORDER BY o.id`),
    all(`SELECT i.product_id, COUNT(*) n FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.shop_id={shop} AND i.product_id IS NOT NULL AND s.created_at>UTC_TIMESTAMP()-INTERVAL 60 DAY GROUP BY i.product_id`),
  ])
  const groups = library ? await all(OWN_GROUPS) : none
  const by = (l: R[]) => new Map(l.map((r) => [r.product_id, r]))
  const [img, exp, off, cnt] = [by(images), by(expired), by(offers), by(sold)]
  const ali = group(aliases, 'product_id')

  const customers = seesCustomers ? await all(`SELECT c.*, (SELECT consented FROM communication_consent x WHERE x.customer_id=c.id AND x.channel='whatsapp' ORDER BY x.id DESC LIMIT 1) consent FROM customers c WHERE c.shop_id={shop} AND c.deleted_at IS NULL AND c.merged_into_id IS NULL`) : none
  const special = group(can('sale.create') ? await all(`SELECT pp.customer_id, pp.price_paise, p.uuid FROM product_prices pp JOIN products p ON p.id=pp.product_id WHERE p.shop_id={shop} AND pp.price_type='customer' AND (pp.valid_to IS NULL OR pp.valid_to>UTC_TIMESTAMP()) ORDER BY pp.id`) : none, 'customer_id')
  const ledger = seesBalances ? await all(`SELECT t.*, c.uuid cu, s.uuid su, u.name who, IF(t.txn_type='payment', cp.status='reversed', t.txn_type='quick_credit' AND EXISTS(SELECT 1 FROM customer_credit_transactions x WHERE x.customer_id=t.customer_id AND x.ref_type='credit_undo' AND x.ref_id=t.id)) undone FROM customer_credit_transactions t LEFT JOIN customer_payments cp ON t.ref_type='customer_payment' AND cp.id=t.ref_id JOIN customers c ON c.id=t.customer_id LEFT JOIN sales s ON t.ref_type='sale' AND s.id=t.ref_id LEFT JOIN users u ON u.id=t.created_by
      WHERE t.shop_id={shop} AND c.merged_into_id IS NULL AND c.deleted_at IS NULL AND (t.created_at>UTC_TIMESTAMP()-INTERVAL 180 DAY OR (t.amount_paise>0 AND t.amount_paise>t.settled_paise)) ORDER BY t.id DESC LIMIT 6000`) : none

  const sales = can('sale.create', 'report.view') ? await all(`SELECT s.*, c.uuid cu, u.name who FROM sales s LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN users u ON u.id=s.created_by WHERE s.shop_id={shop} AND s.created_at>UTC_TIMESTAMP()-INTERVAL 45 DAY ${seesAllSales ? '' : 'AND s.created_by=?'} ORDER BY s.id DESC LIMIT 1500`, seesAllSales ? [] : [me.id]) : none
  const ids = sales.length ? sales.map((s) => s.id) : [0]
  const items = group(await all('SELECT i.*, p.uuid pu FROM sale_items i JOIN sales s ON s.id=i.sale_id LEFT JOIN products p ON p.id=i.product_id WHERE s.shop_id={shop} AND i.sale_id IN (?) ORDER BY i.id', [ids]), 'sale_id')
  const pays = group(await all('SELECT y.sale_id, y.method, y.amount_paise FROM sale_payments y JOIN sales s ON s.id=y.sale_id WHERE s.shop_id={shop} AND y.sale_id IN (?)', [ids]), 'sale_id')

  const jobs = can('service.manage') ? await all(`SELECT j.*, c.name_hi service, cu.uuid cu, u.name who FROM service_requests j JOIN service_catalog c ON c.id=j.service_id LEFT JOIN customers cu ON cu.id=j.customer_id LEFT JOIN users u ON u.id=j.assigned_to
      WHERE j.shop_id={shop} AND (j.status NOT IN ('delivered','cancelled','refunded') OR j.created_at>UTC_TIMESTAMP()-INTERVAL 60 DAY) ${seesAllJobs ? '' : 'AND (j.created_by=? OR j.assigned_to=?)'} ORDER BY j.id DESC LIMIT 2000`, seesAllJobs ? [] : [me.id, me.id]) : none
  const docs = group(jobs.length ? await all('SELECT d.service_request_id, d.document_type, d.status, d.attachment_id FROM service_request_documents d JOIN service_requests j ON j.id=d.service_request_id WHERE j.shop_id={shop} AND j.id IN (?) ORDER BY d.id', [jobs.map((j) => j.id)]) : none, 'service_request_id')

  const bank = can('banking.manage', 'settlement.manage') ? await all(`SELECT b.*, p.name provider, c.uuid cu FROM banking_transactions b JOIN banking_providers p ON p.id=b.provider_id LEFT JOIN customers c ON c.id=b.customer_id
      WHERE b.shop_id={shop} AND (b.created_at>UTC_TIMESTAMP()-INTERVAL 45 DAY OR b.status IN ('pending','disputed','refund_pending') OR (b.status='success' AND b.settled_paise<b.amount_paise AND b.txn_type IN ('aeps_withdrawal','micro_atm'))) ${can('settlement.manage') ? '' : 'AND b.created_by=?'} ORDER BY b.id DESC LIMIT 2000`, can('settlement.manage') ? [] : [me.id]) : none

  const suppliers = seesSuppliers || can('product.manage') ? await all('SELECT * FROM suppliers WHERE shop_id={shop} AND deleted_at IS NULL') : none
  const sLedger = seesSuppliers ? await all('SELECT l.*, s.uuid su, sp.status=\'reversed\' undone FROM supplier_ledger l JOIN suppliers s ON s.id=l.supplier_id LEFT JOIN supplier_payments sp ON l.ref_type=\'supplier_payment\' AND sp.id=l.ref_id WHERE s.deleted_at IS NULL AND l.shop_id={shop} AND l.created_at>UTC_TIMESTAMP()-INTERVAL 180 DAY ORDER BY l.id DESC LIMIT 3000') : none
  const purchases = can('purchase.manage') ? await all('SELECT p.*, s.uuid su FROM purchase_invoices p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.shop_id={shop} AND p.created_at>UTC_TIMESTAMP()-INTERVAL 180 DAY ORDER BY p.id DESC LIMIT 600') : none
  const pItems = group(purchases.length ? await all('SELECT i.*, p.uuid pu, p.name_hi FROM purchase_invoice_items i JOIN products p ON p.id=i.product_id WHERE p.shop_id={shop} AND i.purchase_invoice_id IN (?)', [purchases.map((p) => p.id)]) : none, 'purchase_invoice_id')
  const orders = can('purchase.manage') ? await all(`SELECT o.*, s.uuid su, s.name supplier FROM purchase_orders o JOIN suppliers s ON s.id=o.supplier_id WHERE o.shop_id={shop} ORDER BY o.id DESC LIMIT 100`) : none
  const oItems = group(orders.length ? await all('SELECT i.*, p.uuid pu, p.name_hi, p.sell_mode FROM purchase_order_items i JOIN products p ON p.id=i.product_id WHERE p.shop_id={shop} AND i.purchase_order_id IN (?)', [orders.map((o) => o.id)]) : none, 'purchase_order_id')

  const expenses = can('expense.create') ? await all(`SELECT e.*, c.name_hi category FROM expenses e JOIN expense_categories c ON c.id=e.category_id WHERE e.shop_id={shop} AND e.status='posted' AND e.created_at>UTC_TIMESTAMP()-INTERVAL 60 DAY ${can('report.view') ? '' : 'AND e.created_by=?'} ORDER BY e.id DESC LIMIT 1000`, can('report.view') ? [] : [me.id]) : none
  const sessions = can('cash.open_close', 'cash.approve') ? await all('SELECT s.* FROM cash_sessions s JOIN cash_registers g ON g.id=s.cash_register_id WHERE g.shop_id={shop} ORDER BY s.id DESC LIMIT 30') : none
  const reviews = can('cash.approve') ? await all(`SELECT r.id, r.difference_paise, r.phase, r.note, s.business_date FROM cash_reconciliation r JOIN cash_sessions s ON s.id=r.cash_session_id JOIN cash_registers g ON g.id=s.cash_register_id WHERE g.shop_id={shop} AND r.resolution='investigating'`) : none

  const [settings, categories, expenseCats, services, serviceCats, providers, wallets, banks, rates, taxes, staff, notes, denied] = await Promise.all([
    all('SELECT setting_key k, setting_value v FROM shop_settings WHERE shop_id={shop}'),
    all('SELECT name_hi FROM product_categories WHERE shop_id={shop} AND parent_id IS NULL AND is_active=1 AND deleted_at IS NULL GROUP BY name_hi ORDER BY MIN(sort_order), MIN(id)'),
    all('SELECT name_hi name, is_personal personal FROM expense_categories WHERE shop_id={shop} AND is_active=1 ORDER BY id'),
    all(`SELECT c.*, sc.name_hi category, sc.portal, p.govt_fee_paise, p.portal_charge_paise, p.service_charge_paise, p.expected_commission_paise FROM service_catalog c JOIN service_categories sc ON sc.id=c.category_id
      LEFT JOIN service_pricing p ON p.id=(SELECT MAX(x.id) FROM service_pricing x WHERE x.service_id=c.id AND x.valid_to IS NULL) WHERE c.shop_id={shop} ORDER BY sc.sort_order, c.id`),
    all('SELECT id, name_hi name, portal FROM service_categories WHERE shop_id={shop} AND is_active=1 ORDER BY sort_order'),
    all('SELECT id, name, provider_type type, is_active active FROM banking_providers WHERE shop_id={shop}'),
    all('SELECT id, provider_id providerId, name, balance_paise balancePaise, low_balance_alert_paise lowPaise, is_active active FROM wallet_accounts WHERE shop_id={shop}'),
    all('SELECT id, account_label name, bank_name bankName, account_last4 last4, balance_paise balancePaise, is_active active FROM bank_accounts WHERE shop_id={shop}'),
    can('banking.manage', 'settlement.manage') ? all('SELECT id, provider_id providerId, txn_type txnType, min_paise minPaise, max_paise maxPaise, fixed_paise fixedPaise, rate_bp rateBp, cap_paise capPaise, valid_from validFrom, valid_to validTo FROM commission_rates WHERE shop_id={shop}') : none,
    all('SELECT id, name, gst_rate_bp rateBp FROM tax_configurations WHERE shop_id={shop} AND is_active=1'),
    all(`SELECT u.id, u.name FROM users u JOIN role_assignments r ON r.user_id=u.id WHERE r.shop_id={shop} AND u.status='active' AND u.deleted_at IS NULL`),
    all('SELECT id, kind, title_hi title, body_hi body, is_read isRead, created_at at FROM notifications WHERE shop_id={shop} AND (user_id IS NULL OR user_id=?) ORDER BY id DESC LIMIT 60', [me.id]),
    can('audit.view') ? all(`SELECT COUNT(*) n FROM audit_logs WHERE shop_id={shop} AND action='permission_denied' AND created_at>UTC_TIMESTAMP()-INTERVAL 1 DAY`) : none,
  ])
  const money = (l: R[]) => l.map((a) => ({ ...a, active: !!a.active, balancePaise: seesAccounts ? a.balancePaise : null })) as Account[]

  // Each kind of notice goes only to people whose work it is.
  const NOTICE: Record<string, Me['permissions'][number]> = { low_stock: 'product.manage', expiry: 'product.manage', credit_due: 'credit.collect', supplier_due: 'supplier.pay', service_followup: 'service.manage', settlement_pending: 'settlement.manage', wallet_low: 'settlement.manage', cash_difference: 'cash.approve', backup: 'backup.manage', system: 'stock.adjust' }

  const cashNow = can('cash.open_close', 'cash.approve') ? Number((await all(`SELECT COALESCE(SUM(l.debit_paise-l.credit_paise),0) b FROM journal_lines l JOIN financial_accounts f ON f.id=l.account_id WHERE f.shop_id={shop} AND f.code='1000'`))[0].b) : null
  const p = can('report.profit') ? await profit(me.shopId, today, today) : null

  const offBill = offBillIds(settings.find((s) => s.k === OFF_BILL)?.v)

  return {
    rev,
    now: Date.now(),
    products: products.map((x) => ({
      uuid: x.uuid, nameHi: x.name_hi, nameEn: x.name_en ?? '', image: img.get(x.id)?.url, category: x.category ?? 'अन्य सामान', subcategory: x.subcategory ?? undefined, mode: MODE[x.sell_mode],
      pricePaise: x.selling_price_paise, offerPaise: off.get(x.id)?.price_paise, offerUntil: ms(off.get(x.id)?.valid_to ?? null), costPaise: seesCost ? x.avg || x.purchase_price_paise || 0 : 0, mrpPaise: x.mrp_paise, wholesalePaise: x.wholesale_price_paise,
      stock: Number(x.qty_on_hand ?? 0) - Number(exp.get(x.id)?.gone ?? 0), expiredQty: Number(exp.get(x.id)?.gone ?? 0), nextExpiry: exp.get(x.id)?.next ?? null, minStock: Number(x.min_stock), reorderQty: Number(x.reorder_qty), favorite: !!x.is_favorite, active: !!x.is_active,
      aliases: (ali.get(x.id) ?? []).map((a) => a.alias), soldCount: Number(cnt.get(x.id)?.n ?? 0), brand: x.brand ?? undefined, description: x.description ?? undefined, packLabel: x.pack_label ?? undefined, packQty: x.pack_base_qty === null ? null : Number(x.pack_base_qty),
      trackExpiry: !!x.track_expiry, taxConfigId: x.tax_config_id, hsn: x.hsn_code ?? undefined, supplierUuid: x.supplier, createdAt: ms(x.created_at),
      groupUuid: x.grp ?? null, masterUuid: x.master ?? null, netQty: x.net_qty ? Number(x.net_qty) : null, netUnit: x.net_unit ?? null, attrs: json<Attrs>(x.attributes, {}), ...(offBill.has(x.id) ? { offBill: true } : {}),
    })),
    groups: ownGroups(groups),
    customers: customers.map((c) => ({
      uuid: c.uuid, name: c.name, nickname: c.nickname ?? undefined, mobile: c.mobile ?? undefined, village: c.village ?? undefined, address: c.address ?? undefined, type: c.account_type_id === 3 ? 'monthly' : 'udhar', photo: c.photo_url ?? undefined, notes: c.notes ?? undefined,
      balancePaise: seesBalances ? c.balance_paise : 0, tempPaise: seesBalances ? c.temp_balance_paise : 0, monthlyPaise: seesBalances ? c.monthly_balance_paise : 0, creditLimitPaise: c.credit_limit_paise, billingDay: c.billing_day, paymentCycle: c.payment_cycle, reminder: !!c.reminder_enabled, consent: !!c.consent,
      prices: Object.fromEntries((special.get(c.id) ?? []).map((r) => [r.uuid, r.price_paise])), createdAt: ms(c.created_at),
    })),
    ledger: ledger.map((t) => ({ uuid: t.uuid, customerUuid: t.cu, kind: t.amount_paise >= 0 ? 'credit' : 'payment', txnType: t.txn_type, khata: t.khata, amountPaise: Math.abs(t.amount_paise), openPaise: t.amount_paise > 0 ? t.amount_paise - t.settled_paise : 0, balanceAfterPaise: t.balance_after_paise, method: t.method ?? undefined, note: t.note ?? undefined, dueDate: t.due_date, saleUuid: t.su, ...(t.undone ? { undone: true } : {}), by: t.who ?? undefined, createdAt: ms(t.created_at) })),
    sales: sales.map((s) => {
      const pay = pays.get(s.id) ?? []
      const paid = (m: string) => pay.filter((x) => x.method === m).reduce((n, x) => n + x.amount_paise, 0)
      return {
        uuid: s.uuid, invoiceNo: s.invoice_no, totalPaise: s.total_paise, discountPaise: s.item_discount_paise + s.bill_discount_paise, roundPaise: s.round_off_paise, taxPaise: s.tax_paise, costPaise: seesCost ? s.cost_paise : 0, hasUnverifiedCost: !!s.has_unverified_cost, cashPaise: paid('cash'), upiPaise: paid('upi'), creditPaise: s.credit_paise,
        cashReceivedPaise: s.cash_received_paise, status: s.status, conflict: !!s.stock_conflict, note: s.note ?? undefined, by: s.who ?? undefined, customerUuid: s.cu, createdAt: ms(s.created_at),
        items: (items.get(s.id) ?? []).map((i) => ({ productUuid: i.pu, name: i.item_name, qtyBase: Number(i.qty_base), qtyLabel: i.qty_display, unitPricePaise: i.unit_price_paise, linePaise: i.line_total_paise, discountPaise: i.discount_paise, free: !!i.is_free, returnedQty: Number(i.returned_qty_base), lineCostPaise: seesCost ? i.line_cost_paise : null })),
      }
    }),
    expenses: expenses.map((e) => ({ uuid: e.uuid, category: e.category, amountPaise: e.amount_paise, method: e.method, personal: e.kind === 'personal', kind: e.kind, vendor: e.vendor ?? undefined, note: e.note ?? undefined, recurrence: e.recurrence, nextDue: e.next_due_date, createdAt: ms(e.created_at) })),
    services: jobs.map((j) => ({ uuid: j.uuid, serverId: j.id, jobNo: j.job_no, serviceId: j.service_id, service: j.service, applicant: j.applicant_name, mobile: j.applicant_mobile ?? undefined, customerUuid: j.cu, applicationNo: j.application_no ?? undefined, govtFeePaise: j.govt_fee_paise, portalPaise: j.portal_charge_paise, chargePaise: j.service_charge_paise, otherPaise: j.other_charge_paise, totalPaise: j.total_paise, paidPaise: j.paid_paise, khataPaise: j.khata_paise, feePaidPaise: j.fee_paid_paise, refundedPaise: j.refunded_paise, status: j.status, urgent: j.priority === 'urgent', expectedDate: j.expected_date, followupDate: j.followup_date, assignedTo: j.assigned_to, assignedName: j.who ?? undefined, note: j.note ?? undefined, documents: (docs.get(j.id) ?? []).map((d) => ({ name: d.document_type, received: d.status !== 'pending', attachmentId: can('document.view') ? d.attachment_id : null })), createdAt: ms(j.created_at), updatedAt: ms(j.updated_at) })),
    bankTxns: bank.map((b) => ({ uuid: b.uuid, txnNo: b.txn_no, type: b.txn_type, providerId: b.provider_id, provider: b.provider, customerUuid: b.cu, customerName: b.customer_name ?? undefined, mobile: b.customer_mobile ?? undefined, refLast4: b.aadhaar_last4 ?? undefined, rrn: b.rrn ?? undefined, principalPaise: b.amount_paise, chargePaise: b.customer_charge_paise, expectedCommissionPaise: b.expected_commission_paise, actualCommissionPaise: b.actual_commission_paise, settledPaise: b.settled_paise, settleStatus: b.settlement_status, paidVia: b.paid_via, status: b.status, note: b.dispute_note ?? undefined, createdAt: ms(b.created_at), updatedAt: ms(b.updated_at) })),
    suppliers: suppliers.map((s) => ({ uuid: s.uuid, name: s.name, contact: s.contact_person ?? undefined, mobile: s.mobile ?? undefined, village: s.address ?? undefined, gstin: s.gstin ?? undefined, termsDays: s.payment_terms_days ?? 0, balancePaise: seesSuppliers ? s.balance_paise : 0, notes: s.notes ?? undefined, createdAt: ms(s.created_at) })),
    supplierLedger: sLedger.map((l) => ({ uuid: l.uuid, supplierUuid: l.su, kind: l.amount_paise >= 0 ? 'purchase' : 'payment', amountPaise: Math.abs(l.amount_paise), balanceAfterPaise: l.balance_after_paise, method: l.method ?? undefined, note: l.note ?? undefined, ...(l.undone ? { undone: true } : {}), createdAt: ms(l.created_at) })),
    purchases: purchases.map((x) => ({ uuid: x.uuid, purchaseNo: x.purchase_no, supplierUuid: x.su, invoiceNo: x.supplier_invoice_no ?? undefined, totalPaise: x.total_paise, paidPaise: x.paid_paise, freightPaise: x.freight_paise, discountPaise: x.discount_paise, dueDate: x.due_date, attachmentId: x.bill_attachment_id, createdAt: ms(x.created_at), items: (pItems.get(x.id) ?? []).map((i) => ({ productUuid: i.pu, name: i.name_hi, qtyBase: Number(i.base_qty), qtyLabel: i.qty_label ?? '', linePaise: i.landed_cost_paise })) })),
    cashSessions: sessions.map((s) => ({ uuid: s.uuid, day: String(s.business_date), openingPaise: s.opening_paise, openedAt: ms(s.opened_at), closedAt: s.status === 'open' ? null : ms(s.closed_at), expectedPaise: s.expected_close_paise, countedPaise: s.counted_close_paise, differencePaise: s.difference_paise, note: s.difference_reason ?? undefined })),
    ref: {
      library,
      shop: { name: shop.name, nameHi: shop.name_hi, address: shop.address, village: shop.village, district: shop.district, pincode: shop.pincode, mobile: shop.mobile, gstin: shop.gstin, cscId: shop.csc_id, emitraCode: shop.emitra_kiosk_code },
      settings: Object.fromEntries(settings.filter((s) => s.k !== OFF_BILL).map((s) => [s.k, s.v ?? ''])),
      categories: categories.map((c) => c.name_hi), expenseCategories: expenseCats.map((c) => ({ name: c.name, personal: !!c.personal })),
      services: services.map((s) => ({ id: s.id, categoryId: s.category_id, category: s.category, portal: s.portal, name: s.name_hi, nameEn: s.name_en ?? '', documents: s.required_documents ?? '', days: s.typical_days, refundPolicy: s.refund_policy ?? '', active: !!s.is_active, govtFeePaise: s.govt_fee_paise ?? 0, portalPaise: s.portal_charge_paise ?? 0, chargePaise: s.service_charge_paise ?? 0, commissionPaise: s.expected_commission_paise ?? 0 })),
      serviceCategories: serviceCats as { id: number; name: string; portal: string }[], providers: providers.map((x) => ({ ...x, active: !!x.active })) as Provider[], wallets: money(wallets), banks: money(banks), rates: rates as (CommissionRate & { id: number })[], taxes: taxes as { id: number; name: string; rateBp: number }[],
      staff: staff.map((s) => ({ id: Number(s.id), name: String(s.name) })),
      notifications: notes.filter((x) => !NOTICE[x.kind] || can(NOTICE[x.kind])).map((x) => ({ ...x, isRead: !!x.isRead, at: ms(x.at) })) as Notice[],
      orders: orders.map((o) => ({ uuid: o.uuid, no: o.po_number, supplierUuid: o.su, supplier: o.supplier, status: o.status, expectedDate: o.expected_date, note: o.note, createdAt: ms(o.created_at), items: (oItems.get(o.id) ?? []).map((i) => ({ productUuid: i.pu, name: i.name_hi, mode: MODE[i.sell_mode], qtyBase: Number(i.qty) })) })),
      reviews: reviews.map((r) => ({ id: r.id, paise: r.difference_paise, phase: r.phase, note: r.note, day: r.business_date })),
      cashNowPaise: cashNow,
      deniedToday: Number(denied[0]?.n ?? 0),
      profit: p && { day: today, netPaise: p.netProfit, grossPaise: p.grossProfit, groceryPaise: p.grossGrocery, unverifiedBills: p.unverifiedBills, uncostedCreditPaise: p.uncostedCreditPaise, pendingCommissionPaise: p.pendingCommission, opexPaise: p.opex },
    },
  }
}
export type Pull = Exclude<Awaited<ReturnType<typeof pull>>, { unchanged: true }>
