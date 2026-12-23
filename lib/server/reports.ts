import type { Me, Permission } from '@/lib/permissions'
import { AuthError, UserError } from './errors'
import { needLibrary } from './library'
import { getPool } from './mysql'

export type Col = { key: string; label: string; type?: 'money' | 'num' | 'date' | 'time' }
export type Report = { title: string; columns: Col[]; rows: Record<string, unknown>[]; totals?: Record<string, number>; note?: string }
export type Args = { shop: number; from: string; to: string; id?: number; q?: string; page?: number }

type Def = { title: string; group: string; perm: Permission; needs?: 'customer' | 'supplier' | 'account' | 'wallet' | 'bank'; cols: Col[]; sql?: string; args?: (a: Args) => unknown[]; run?: (a: Args) => Promise<Omit<Report, 'title'>>; note?: string }

const m = (key: string, label: string): Col => ({ key, label, type: 'money' })
const t = (key: string, label: string): Col => ({ key, label })
const n = (key: string, label: string): Col => ({ key, label, type: 'num' })
const d = (key: string, label: string): Col => ({ key, label, type: 'date' })
const at = (key: string, label: string): Col => ({ key, label, type: 'time' })
const range = (a: Args) => [a.from, a.to]
/** Calendar day in India of a UTC column. */
const day = (c: string) => `DATE(CONVERT_TZ(${c},'+00:00','+05:30'))`
const within = (c: string) => `${c} >= CONVERT_TZ(?,'+05:30','+00:00') AND ${c} < CONVERT_TZ(DATE_ADD(?, INTERVAL 1 DAY),'+05:30','+00:00')`
const live = `s.shop_id={shop} AND s.status<>'voided'`
const per = `IF(p.sell_mode='packed',1,1000)`
const unit = `CASE p.sell_mode WHEN 'loose_weight' THEN 'किलो' WHEN 'loose_volume' THEN 'लीटर' ELSE 'पीस' END`

/** `{shop}` in a query is the reader's own shop. A query without it could show another shop's books, so it is refused. */
export const scoped = (shop: number, sql: string) => {
  if (!Number.isSafeInteger(shop) || !sql.includes('{shop}')) throw new Error(`Query without a shop: ${sql.slice(0, 80)}`)
  return sql.replaceAll('{shop}', String(shop))
}
const all = async (shop: number, sql: string, args: unknown[] = []) => (await getPool().query(scoped(shop, sql), args))[0] as Record<string, any>[]

/** Net movement of every account in a period; the basis of all financial statements. */
async function accounts(shop: number, from: string | null, to: string) {
  return all(shop, `SELECT f.code, f.name_hi name, f.account_type type, COALESCE(SUM(x.d),0) dr, COALESCE(SUM(x.c),0) cr FROM financial_accounts f
      LEFT JOIN (SELECT jl.account_id, jl.debit_paise d, jl.credit_paise c FROM journal_lines jl JOIN journal_entries je ON je.id=jl.journal_entry_id WHERE je.entry_date <= ? ${from ? 'AND je.entry_date >= ?' : ''}) x ON x.account_id=f.id
      WHERE f.shop_id={shop} GROUP BY f.id ORDER BY f.code`, from ? [to, from] : [to])
}

const DIVISION: Record<string, string> = { '4000': 'grocery', '4900': 'other', '4100': 'services', '4110': 'csc', '4120': 'emitra', '4130': 'print', '4200': 'banking', '4300': 'banking' }

export async function profit(shop: number, from: string, to: string) {
  const acc = await accounts(shop, from, to)
  const of = (code: string) => { const a = acc.find((x) => x.code === code); return a ? (a.type === 'income' ? a.cr - a.dr : a.dr - a.cr) : 0 }
  const income = acc.filter((a) => a.type === 'income').map((a) => ({ code: a.code, name: a.name, paise: a.cr - a.dr, division: DIVISION[a.code] ?? 'other' }))
  const cogs = of('5000')
  const loss = of('5200')
  const expenses = acc.filter((a) => a.type === 'expense' && !['5000', '5200'].includes(a.code)).map((a) => ({ code: a.code, name: a.name, paise: a.dr - a.cr }))
  const totalIncome = income.reduce((s, x) => s + x.paise, 0)
  const opex = expenses.reduce((s, x) => s + x.paise, 0)
  const [u] = await all(shop, `SELECT COUNT(*) n FROM sales s WHERE ${live} AND has_unverified_cost=1 AND ${within('s.created_at')}`, [from, to])
  const [q] = await all(shop, `SELECT COALESCE(SUM(amount_paise),0) p FROM customer_credit_transactions WHERE shop_id={shop} AND txn_type='quick_credit' AND ${within('created_at')}`, [from, to])
  const [c] = await all(shop, `SELECT COALESCE(SUM(GREATEST(0,expected_paise-received_paise)),0) p FROM commission_records WHERE shop_id={shop} AND status='expected' AND ${within('created_at')}`, [from, to])
  return { income, cogs, loss, expenses, totalIncome, opex, grossGrocery: of('4000') - cogs, grossProfit: totalIncome - cogs, netProfit: totalIncome - cogs - loss - opex, unverifiedBills: u.n as number, uncostedCreditPaise: q.p as number, pendingCommission: c.p as number }
}

/**
 * Sales, purchases and stock of every item with its family beside it. The shop's own wording and grouping win over the shared ones.
 * What is inside a packet counts as weight or volume, so 1 kg packets and loose kilos can be added up; if any part has another unit, no total is shown.
 */
const family = `WITH item AS (SELECT p.id, p.name_hi item, p.is_active active, COALESCE(pr.id, g.id, -p.id) pid, IF(g.level='type', g.id, NULL) tid, COALESCE(po.name_hi, pr.name_hi, go.name_hi, g.name_hi, p.name_hi) parent, IF(g.level='type', COALESCE(go.name_hi, g.name_hi), 'बिना प्रकार') type,
    IF(p.sell_mode='packed', COALESCE(p.net_qty,1), 1) f, IF(p.sell_mode='packed', IF(p.net_qty IS NULL,'pc',COALESCE(p.net_unit,'g')), p.base_unit_code) u, ${per} per, ${unit} unit, p.selling_price_paise price, COALESCE(b.qty_on_hand,0) stock, COALESCE(b.value_paise,0) worth, COALESCE(b.avg_cost_paise_per_sale_unit,0) rate,
    COALESCE(x.sold,0) sold, COALESCE(x.total,0) total, COALESCE(x.cost,0) cost, COALESCE(x.unknown,0) unknown, COALESCE(y.bought,0) bought
  FROM products p LEFT JOIN catalog_groups g ON g.id=p.group_id LEFT JOIN catalog_groups go ON go.master_id=g.id AND go.shop_id=p.shop_id LEFT JOIN catalog_groups pr ON pr.id=COALESCE(go.parent_id, g.parent_id) LEFT JOIN catalog_groups po ON po.master_id=pr.id AND po.shop_id=p.shop_id
  LEFT JOIN inventory_balances b ON b.product_id=p.id
  LEFT JOIN (SELECT i.product_id, SUM(i.qty_base-i.returned_qty_base) sold, ROUND(SUM((i.line_total_paise-i.tax_paise)*(1-i.returned_qty_base/i.qty_base))) total, ROUND(SUM(COALESCE(i.line_cost_paise,0)*(1-i.returned_qty_base/i.qty_base))) cost, SUM(i.line_cost_paise IS NULL) unknown FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE ${live} AND i.product_id IS NOT NULL AND ${within('s.created_at')} GROUP BY i.product_id) x ON x.product_id=p.id
  LEFT JOIN (SELECT i.product_id, SUM(i.landed_cost_paise) bought FROM purchase_invoice_items i JOIN purchase_invoices pi ON pi.id=i.purchase_invoice_id WHERE pi.shop_id={shop} AND ${within('pi.created_at')} GROUP BY i.product_id) y ON y.product_id=p.id
  WHERE p.shop_id={shop} AND (p.deleted_at IS NULL OR x.sold IS NOT NULL OR y.bought IS NOT NULL))`
const twice = (a: Args) => [a.from, a.to, a.from, a.to]
const physical = (q: string) => `IF(COUNT(DISTINCT IF(${q}<>0,u,NULL))=1, ROUND(SUM(${q}*f)/IF(MAX(IF(${q}<>0,u,NULL))='pc',1,1000),2), NULL)`
const physicalUnit = (q: string) => `IF(COUNT(DISTINCT IF(${q}<>0,u,NULL))=1, CASE MAX(IF(${q}<>0,u,NULL)) WHEN 'g' THEN 'किलो' WHEN 'ml' THEN 'लीटर' ELSE 'पीस' END, '')`
const familyNote = 'मात्रा तभी जुड़ती है जब सबकी नाप एक हो। बिल पर दी गई छूट इसमें नहीं घटी है। "अधूरा" मतलब खरीद भाव पता नहीं।'

const statementCols = [at('t', 'तारीख'), t('what', 'विवरण'), m('plus', 'बढ़ा'), m('minus', 'घटा'), m('balance', 'बाकी')]
const aging = (due: string) => [0, 7, 30, 60].map((lo, i, a) => `SUM(IF(age>=${lo}${a[i + 1] ? ` AND age<${a[i + 1]}` : ''},${due},0)) b${i}`).join(', ')
const agingCols = [t('name', 'नाम'), t('mobile', 'मोबाइल'), m('b0', '0–6 दिन'), m('b1', '7–29 दिन'), m('b2', '30–59 दिन'), m('b3', '60+ दिन'), m('total', 'कुल')]

export const REPORTS: Record<string, Def> = {
  /* sales */
  daily_sales: { title: 'रोज़ की बिक्री', group: 'बिक्री', perm: 'report.view', cols: [d('day', 'दिन'), n('bills', 'बिल'), m('total', 'बिक्री'), m('cash', 'नकद'), m('upi', 'UPI'), m('credit', 'उधार')], args: range,
    sql: `SELECT ${day('s.created_at')} day, COUNT(*) bills, SUM(s.total_paise) total, SUM(COALESCE(p.cash,0)) cash, SUM(COALESCE(p.upi,0)) upi, SUM(s.credit_paise) credit FROM sales s
      LEFT JOIN (SELECT sale_id, SUM(IF(method='cash',amount_paise,0)) cash, SUM(IF(method='upi',amount_paise,0)) upi FROM sale_payments GROUP BY sale_id) p ON p.sale_id=s.id WHERE ${live} AND ${within('s.created_at')} GROUP BY day ORDER BY day DESC` },
  monthly_sales: { title: 'महीने की बिक्री', group: 'बिक्री', perm: 'report.view', cols: [t('month', 'महीना'), n('bills', 'बिल'), m('total', 'बिक्री'), m('credit', 'उधार')], args: range,
    sql: `SELECT DATE_FORMAT(${day('s.created_at')},'%Y-%m') month, COUNT(*) bills, SUM(total_paise) total, SUM(credit_paise) credit FROM sales s WHERE ${live} AND ${within('s.created_at')} GROUP BY month ORDER BY month DESC` },
  product_sales: { title: 'सामान के हिसाब से बिक्री', group: 'बिक्री', perm: 'report.view', cols: [t('name', 'सामान'), n('qty', 'मात्रा'), t('unit', 'नाप'), m('total', 'बिक्री')], args: range,
    sql: `SELECT i.item_name name, ROUND(SUM((i.qty_base-i.returned_qty_base)/COALESCE(${per},1)),2) qty, MAX(COALESCE(${unit},'')) unit, ROUND(SUM(i.line_total_paise*(1-i.returned_qty_base/i.qty_base))) total FROM sale_items i JOIN sales s ON s.id=i.sale_id LEFT JOIN products p ON p.id=i.product_id WHERE ${live} AND ${within('s.created_at')} GROUP BY i.product_id, i.item_name ORDER BY total DESC` },
  product_profit: { title: 'सामान के हिसाब से कमाई', group: 'बिक्री', perm: 'report.profit', cols: [t('name', 'सामान'), m('total', 'बिक्री'), m('cost', 'लागत'), m('profit', 'कमाई'), n('margin', '%'), t('sure', 'भरोसा')], args: range, note: 'बिल पर दी गई छूट इसमें नहीं घटी है। "अधूरा" मतलब खरीद भाव पता नहीं।',
    sql: `SELECT name, total, cost, total-cost profit, ROUND((total-cost)*100/NULLIF(total,0),1) margin, IF(unknown>0,'अधूरा','पक्का') sure FROM (SELECT i.item_name name, ROUND(SUM((i.line_total_paise-i.tax_paise)*(1-i.returned_qty_base/i.qty_base))) total, ROUND(SUM(COALESCE(i.line_cost_paise,0)*(1-i.returned_qty_base/i.qty_base))) cost, SUM(i.line_cost_paise IS NULL) unknown FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE ${live} AND ${within('s.created_at')} GROUP BY i.product_id, i.item_name) x ORDER BY profit DESC` },
  category_sales: { title: 'श्रेणी के हिसाब से बिक्री', group: 'बिक्री', perm: 'report.view', cols: [t('name', 'श्रेणी'), m('total', 'बिक्री')], args: range,
    sql: `SELECT COALESCE(c.name_hi,'बिना सूची का सामान') name, SUM(i.line_total_paise) total FROM sale_items i JOIN sales s ON s.id=i.sale_id LEFT JOIN products p ON p.id=i.product_id LEFT JOIN product_categories c ON c.id=p.category_id WHERE ${live} AND ${within('s.created_at')} GROUP BY c.id ORDER BY total DESC` },
  parent_report: { title: 'मुख्य सामान के हिसाब से', group: 'सामान का परिवार', perm: 'report.profit', cols: [t('name', 'मुख्य सामान'), n('variants', 'चालू सामान'), n('qty', 'बिका'), t('unit', 'नाप'), m('total', 'बिक्री'), m('bought', 'खरीद'), m('profit', 'कमाई'), t('sure', 'भरोसा')], args: twice, note: familyNote,
    sql: `${family} SELECT MAX(parent) name, SUM(active) variants, ${physical('sold')} qty, ${physicalUnit('sold')} unit, SUM(total) total, SUM(bought) bought, SUM(total)-SUM(cost) profit, IF(SUM(unknown)>0,'अधूरा','पक्का') sure FROM item GROUP BY pid ORDER BY total DESC, name` },
  type_report: { title: 'प्रकार के हिसाब से', group: 'सामान का परिवार', perm: 'report.profit', cols: [t('parent', 'मुख्य सामान'), t('name', 'प्रकार'), n('qty', 'बिका'), t('unit', 'नाप'), m('total', 'बिक्री'), m('bought', 'खरीद'), n('stock', 'बचा'), t('stockUnit', 'नाप'), m('worth', 'बचे माल की कीमत'), m('profit', 'कमाई'), t('sure', 'भरोसा')], args: twice, note: familyNote,
    sql: `${family} SELECT MAX(parent) parent, MAX(type) name, ${physical('sold')} qty, ${physicalUnit('sold')} unit, SUM(total) total, SUM(bought) bought, ${physical('stock')} stock, ${physicalUnit('stock')} stockUnit, SUM(worth) worth, SUM(total)-SUM(cost) profit, IF(SUM(unknown)>0,'अधूरा','पक्का') sure FROM item GROUP BY pid, tid ORDER BY parent, total DESC, name` },
  variant_report: { title: 'हर सामान की पूरी जानकारी', group: 'सामान का परिवार', perm: 'report.profit', cols: [t('parent', 'मुख्य सामान'), t('name', 'सामान'), n('stock', 'बचा'), t('unit', 'नाप'), m('rate', 'औसत खरीद'), m('new', 'बेचने का भाव'), n('moves', 'आना-जाना'), n('sold', 'बिका'), m('total', 'बिक्री'), m('profit', 'कमाई'), n('margin', '%'), t('sure', 'भरोसा')], args: (a) => [...twice(a), a.from, a.to], note: familyNote,
    sql: `${family} SELECT parent, item name, ROUND(stock/per,3) stock, unit, rate, price \`new\`, COALESCE(z.moves,0) moves, ROUND(sold/per,3) sold, total, total-cost profit, ROUND((total-cost)*100/NULLIF(total,0),1) margin, IF(unknown>0,'अधूरा','पक्का') sure FROM item LEFT JOIN (SELECT product_id, COUNT(*) moves FROM inventory_movements WHERE shop_id={shop} AND ${within('created_at')} GROUP BY product_id) z ON z.product_id=item.id ORDER BY parent, total DESC, name` },
  employee_sales: { title: 'कर्मचारी के हिसाब से बिक्री', group: 'बिक्री', perm: 'report.view', cols: [t('name', 'कर्मचारी'), n('bills', 'बिल'), m('total', 'बिक्री'), m('discount', 'छूट')], args: range,
    sql: `SELECT COALESCE(u.name,'-') name, COUNT(*) bills, SUM(s.total_paise) total, SUM(s.item_discount_paise+s.bill_discount_paise) discount FROM sales s LEFT JOIN users u ON u.id=s.created_by WHERE ${live} AND ${within('s.created_at')} GROUP BY u.id ORDER BY total DESC` },
  method_sales: { title: 'पैसे कैसे मिले', group: 'बिक्री', perm: 'report.view', cols: [t('name', 'तरीका'), n('bills', 'बिल'), m('total', 'रकम')], args: range,
    sql: `SELECT CASE p.method WHEN 'cash' THEN 'नकद' WHEN 'upi' THEN 'UPI' WHEN 'credit' THEN 'उधार' WHEN 'bank' THEN 'बैंक' ELSE p.method END name, COUNT(*) bills, SUM(p.amount_paise) total FROM sale_payments p JOIN sales s ON s.id=p.sale_id WHERE ${live} AND ${within('s.created_at')} GROUP BY p.method` },
  hourly_sales: { title: 'किस समय ज़्यादा बिक्री', group: 'बिक्री', perm: 'report.view', cols: [t('hour', 'समय'), n('bills', 'बिल'), m('total', 'बिक्री')], args: range,
    sql: `SELECT CONCAT(HOUR(CONVERT_TZ(s.created_at,'+00:00','+05:30')),':00') hour, COUNT(*) bills, SUM(total_paise) total FROM sales s WHERE ${live} AND ${within('s.created_at')} GROUP BY hour ORDER BY CAST(hour AS UNSIGNED)` },
  returns: { title: 'माल वापसी और रिफंड', group: 'बिक्री', perm: 'report.view', cols: [at('t', 'तारीख'), t('no', 'नंबर'), t('invoice', 'बिल'), m('total', 'रकम'), t('method', 'कैसे'), t('reason', 'कारण')], args: range,
    sql: `SELECT r.created_at t, r.return_no no, s.invoice_no invoice, r.total_paise total, r.refund_method method, r.reason FROM sales_returns r JOIN sales s ON s.id=r.sale_id WHERE r.shop_id={shop} AND ${within('r.created_at')} ORDER BY r.id DESC` },
  /* customers */
  dues: { title: 'किसका उधार बाकी', group: 'ग्राहक', perm: 'report.view', cols: [t('name', 'ग्राहक'), t('mobile', 'मोबाइल'), m('temp', 'छोटा उधार'), m('monthly', 'महीने का'), m('total', 'कुल')],
    sql: `SELECT name, mobile, temp_balance_paise temp, monthly_balance_paise monthly, balance_paise total FROM customers WHERE shop_id={shop} AND balance_paise>0 ORDER BY balance_paise DESC` },
  advances: { title: 'ग्राहकों का जमा पैसा', group: 'ग्राहक', perm: 'report.view', cols: [t('name', 'ग्राहक'), t('mobile', 'मोबाइल'), m('total', 'जमा')], sql: `SELECT name, mobile, -balance_paise total FROM customers WHERE shop_id={shop} AND balance_paise<0 ORDER BY balance_paise` },
  credit_aging: { title: 'उधार कितना पुराना', group: 'ग्राहक', perm: 'report.view', cols: agingCols,
    sql: `SELECT name, mobile, ${aging('due')}, SUM(due) total FROM (SELECT c.id, c.name, c.mobile, t.amount_paise-t.settled_paise due, DATEDIFF(UTC_TIMESTAMP(), t.created_at) age FROM customer_credit_transactions t JOIN customers c ON c.id=t.customer_id WHERE t.shop_id={shop} AND t.amount_paise>t.settled_paise AND t.amount_paise>0) x GROUP BY id, name, mobile ORDER BY total DESC` },
  overdue: { title: 'तारीख निकल चुका उधार', group: 'ग्राहक', perm: 'report.view', cols: [t('name', 'ग्राहक'), t('mobile', 'मोबाइल'), d('due', 'कब देना था'), m('total', 'बाकी')],
    sql: `SELECT c.name, c.mobile, t.due_date due, t.amount_paise-t.settled_paise total FROM customer_credit_transactions t JOIN customers c ON c.id=t.customer_id WHERE t.shop_id={shop} AND t.amount_paise>t.settled_paise AND t.due_date<CURDATE() ORDER BY t.due_date` },
  payments: { title: 'ग्राहकों से मिले पैसे', group: 'ग्राहक', perm: 'report.view', cols: [at('t', 'तारीख'), t('name', 'ग्राहक'), t('method', 'कैसे'), m('total', 'रकम')], args: range,
    sql: `SELECT p.received_at t, c.name, p.method, p.amount_paise total FROM customer_payments p JOIN customers c ON c.id=p.customer_id WHERE p.shop_id={shop} AND p.status='posted' AND ${within('p.received_at')} ORDER BY p.id DESC` },
  customer_statement: { title: 'ग्राहक का खाता', group: 'ग्राहक', perm: 'customer.manage', needs: 'customer', cols: statementCols, run: (a) => statement('customer_credit_transactions', 'customer_id', a) },
  customer_profit: { title: 'ग्राहक के हिसाब से कमाई', group: 'ग्राहक', perm: 'report.profit', cols: [t('name', 'ग्राहक'), n('bills', 'बिल'), m('total', 'खरीदा'), m('profit', 'कमाई')], args: range,
    sql: `SELECT COALESCE(c.name,'बिना नाम के ग्राहक') name, COUNT(*) bills, SUM(s.total_paise) total, SUM(s.total_paise-s.tax_paise-s.cost_paise) profit FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE ${live} AND ${within('s.created_at')} GROUP BY c.id ORDER BY profit DESC` },
  /* stock */
  stock_value: { title: 'माल और उसकी कीमत', group: 'माल', perm: 'product.view_cost', cols: [t('name', 'सामान'), n('qty', 'मात्रा'), t('unit', 'नाप'), m('rate', 'औसत खरीद भाव'), m('total', 'कीमत')],
    sql: `SELECT p.name_hi name, ROUND(b.qty_on_hand/${per},3) qty, ${unit} unit, b.avg_cost_paise_per_sale_unit rate, b.value_paise total FROM inventory_balances b JOIN products p ON p.id=b.product_id WHERE b.shop_id={shop} AND p.deleted_at IS NULL ORDER BY total DESC` },
  low_stock: { title: 'कम माल और मंगाने की सलाह', group: 'माल', perm: 'product.manage', cols: [t('name', 'सामान'), n('qty', 'बचा'), t('unit', 'नाप'), n('sold', '30 दिन में बिका'), n('suggest', 'मंगाएँ'), t('supplier', 'सप्लायर')],
    sql: `SELECT p.name_hi name, ROUND(b.qty_on_hand/${per},2) qty, ${unit} unit, ROUND(COALESCE(x.sold,0)/${per},2) sold, ROUND(GREATEST(p.reorder_qty, p.min_stock*2-b.qty_on_hand, COALESCE(x.sold,0)/2-b.qty_on_hand,0)/${per},1) suggest, s.name supplier FROM products p JOIN inventory_balances b ON b.product_id=p.id
      LEFT JOIN suppliers s ON s.id=p.default_supplier_id LEFT JOIN (SELECT product_id, -SUM(qty_change) sold FROM inventory_movements WHERE movement_type='sale' AND created_at>UTC_TIMESTAMP()-INTERVAL 30 DAY GROUP BY product_id) x ON x.product_id=p.id
      WHERE p.shop_id={shop} AND p.is_active=1 AND p.deleted_at IS NULL AND b.qty_on_hand<=p.min_stock ORDER BY b.qty_on_hand/NULLIF(p.min_stock,0)` },
  expiry: { title: 'तारीख निकलने वाला माल', group: 'माल', perm: 'product.manage', cols: [t('name', 'सामान'), t('batch', 'बैच'), d('expiry', 'आखिरी तारीख'), n('days', 'दिन बचे'), n('qty', 'मात्रा'), t('unit', 'नाप')],
    sql: `SELECT p.name_hi name, pb.batch_no batch, pb.expiry_date expiry, DATEDIFF(pb.expiry_date, CURDATE()) days, ROUND(pb.qty_remaining/${per},2) qty, ${unit} unit FROM product_batches pb JOIN products p ON p.id=pb.product_id WHERE p.shop_id={shop} AND pb.qty_remaining>0 AND pb.expiry_date<=CURDATE()+INTERVAL 60 DAY ORDER BY pb.expiry_date` },
  stock_moves: { title: 'माल का आना-जाना', group: 'माल', perm: 'product.manage', cols: [at('t', 'तारीख'), t('name', 'सामान'), t('type', 'क्या हुआ'), n('qty', 'मात्रा'), t('unit', 'नाप'), t('note', 'नोट')], args: range,
    sql: `SELECT mv.created_at t, p.name_hi name, mv.movement_type type, ROUND(mv.qty_change/${per},3) qty, ${unit} unit, mv.note FROM inventory_movements mv JOIN products p ON p.id=mv.product_id WHERE mv.shop_id={shop} AND ${within('mv.created_at')} ORDER BY mv.id DESC LIMIT 2000` },
  stock_loss: { title: 'खराब / गुम माल', group: 'माल', perm: 'product.view_cost', cols: [at('t', 'तारीख'), t('name', 'सामान'), t('reason', 'कारण'), n('qty', 'मात्रा'), m('total', 'कीमत'), t('note', 'नोट')], args: range,
    sql: `SELECT a.created_at t, p.name_hi name, a.reason, ROUND(a.qty_change/${per},3) qty, a.value_paise total, a.note FROM stock_adjustments a JOIN products p ON p.id=a.product_id WHERE a.shop_id={shop} AND ${within('a.created_at')} ORDER BY a.id DESC` },
  moving: { title: 'तेज़ / धीमा / रुका माल', group: 'माल', perm: 'product.manage', cols: [t('name', 'सामान'), n('sold', 'बिका'), t('unit', 'नाप'), n('qty', 'बचा'), t('speed', 'रफ़्तार')], args: range,
    sql: `SELECT name, sold, unit, qty, CASE WHEN sold=0 THEN 'रुका हुआ' WHEN qty<=sold THEN 'तेज़' WHEN qty>sold*4 THEN 'बहुत ज़्यादा माल' ELSE 'धीमा' END speed FROM (SELECT p.name_hi name, ROUND(COALESCE(-SUM(mv.qty_change),0)/${per},2) sold, ${unit} unit, ROUND(MAX(b.qty_on_hand)/${per},2) qty FROM products p JOIN inventory_balances b ON b.product_id=p.id LEFT JOIN inventory_movements mv ON mv.product_id=p.id AND mv.movement_type='sale' AND ${within('mv.created_at')} WHERE p.shop_id={shop} AND p.is_active=1 AND p.deleted_at IS NULL GROUP BY p.id) x ORDER BY sold DESC` },
  /* purchase */
  purchases: { title: 'खरीद की सूची', group: 'खरीद', perm: 'purchase.manage', cols: [at('t', 'तारीख'), t('no', 'नंबर'), t('supplier', 'सप्लायर'), t('bill', 'बिल नं.'), m('total', 'रकम'), m('paid', 'दिए')], args: range,
    sql: `SELECT pi.created_at t, pi.purchase_no no, COALESCE(s.name,'बाज़ार') supplier, pi.supplier_invoice_no bill, pi.total_paise total, pi.paid_paise paid FROM purchase_invoices pi LEFT JOIN suppliers s ON s.id=pi.supplier_id WHERE pi.shop_id={shop} AND ${within('pi.created_at')} ORDER BY pi.id DESC` },
  supplier_dues: { title: 'सप्लायर को देना बाकी', group: 'खरीद', perm: 'supplier.pay', cols: [t('name', 'सप्लायर'), t('mobile', 'मोबाइल'), m('total', 'बाकी')], sql: `SELECT name, mobile, balance_paise total FROM suppliers WHERE shop_id={shop} AND balance_paise<>0 ORDER BY balance_paise DESC` },
  supplier_aging: { title: 'सप्लायर का बाकी कितना पुराना', group: 'खरीद', perm: 'supplier.pay', cols: agingCols, run: async (a) => {
    // Payments clear the oldest bills first, so what is still open is always the newest part.
    const out: Record<string, unknown>[] = []
    for (const s of await all(a.shop, 'SELECT id, name, mobile, balance_paise FROM suppliers WHERE shop_id={shop} AND balance_paise>0')) {
      let left = s.balance_paise as number
      const b = [0, 0, 0, 0]
      for (const l of await all(a.shop, 'SELECT amount_paise a, DATEDIFF(UTC_TIMESTAMP(), created_at) age FROM supplier_ledger WHERE shop_id={shop} AND supplier_id=? AND amount_paise>0 ORDER BY created_at DESC, id DESC', [s.id])) {
        const take = Math.min(left, l.a)
        b[l.age < 7 ? 0 : l.age < 30 ? 1 : l.age < 60 ? 2 : 3] += take
        if ((left -= take) <= 0) break
      }
      out.push({ name: s.name, mobile: s.mobile, b0: b[0], b1: b[1], b2: b[2], b3: b[3], total: s.balance_paise })
    }
    return { columns: agingCols, rows: out }
  } },
  supplier_statement: { title: 'सप्लायर का खाता', group: 'खरीद', perm: 'supplier.pay', needs: 'supplier', cols: statementCols, run: (a) => statement('supplier_ledger', 'supplier_id', a) },
  supplier_compare: { title: 'किससे सस्ता मिला', group: 'खरीद', perm: 'product.view_cost', cols: [t('name', 'सामान'), t('supplier', 'सप्लायर'), m('best', 'सबसे कम भाव'), m('last', 'आखिरी भाव'), d('day', 'कब')],
    sql: `SELECT name, supplier, best, rate last, day FROM (SELECT p.name_hi name, COALESCE(s.name,'बाज़ार') supplier, i.rate_paise rate, MIN(i.rate_paise) OVER w best, pi.invoice_date day, ROW_NUMBER() OVER (PARTITION BY p.id, pi.supplier_id ORDER BY pi.id DESC) r FROM purchase_invoice_items i JOIN purchase_invoices pi ON pi.id=i.purchase_invoice_id JOIN products p ON p.id=i.product_id LEFT JOIN suppliers s ON s.id=pi.supplier_id WHERE pi.shop_id={shop} WINDOW w AS (PARTITION BY p.id, pi.supplier_id)) x WHERE r=1 ORDER BY name, last` },
  price_changes: { title: 'भाव कब बदला', group: 'खरीद', perm: 'product.view_cost', cols: [at('t', 'तारीख'), t('name', 'सामान'), t('field', 'कौन सा भाव'), m('old', 'पुराना'), m('new', 'नया'), t('who', 'किसने')], args: range,
    sql: `SELECT h.changed_at t, p.name_hi name, IF(h.field='purchase','खरीद',IF(h.field='selling','बिक्री',h.field)) field, h.old_price_paise old, h.new_price_paise new, u.name who FROM price_history h JOIN products p ON p.id=h.product_id LEFT JOIN users u ON u.id=h.changed_by WHERE p.shop_id={shop} AND ${within('h.changed_at')} ORDER BY h.id DESC` },
  purchase_returns: { title: 'सप्लायर को वापस माल', group: 'खरीद', perm: 'purchase.manage', cols: [at('t', 'तारीख'), t('name', 'सामान'), t('supplier', 'सप्लायर'), m('total', 'रकम'), t('reason', 'कारण')], args: range,
    sql: `SELECT r.created_at t, p.name_hi name, s.name supplier, r.amount_paise total, r.reason FROM purchase_returns r JOIN products p ON p.id=r.product_id LEFT JOIN suppliers s ON s.id=r.supplier_id WHERE r.shop_id={shop} AND ${within('r.created_at')} ORDER BY r.id DESC` },
  /* services */
  service_wise: { title: 'सेवा के हिसाब से काम', group: 'ऑनलाइन काम', perm: 'report.view', cols: [t('name', 'सेवा'), n('jobs', 'काम'), m('collected', 'ग्राहक से'), m('fee', 'सरकारी फीस'), m('income', 'हमारी कमाई'), m('due', 'बाकी')], args: range,
    sql: `SELECT c.name_hi name, COUNT(*) jobs, SUM(j.paid_paise+j.khata_paise-j.refunded_paise) collected, SUM(j.govt_fee_paise+j.portal_charge_paise) fee, SUM(j.service_charge_paise+j.other_charge_paise) income, SUM(GREATEST(0,j.total_paise-j.paid_paise-j.khata_paise)) due FROM service_requests j JOIN service_catalog c ON c.id=j.service_id WHERE j.shop_id={shop} AND j.status NOT IN ('cancelled','refunded') AND ${within('j.created_at')} GROUP BY c.id ORDER BY income DESC` },
  jobs_pending: { title: 'बाकी ऑनलाइन काम', group: 'ऑनलाइन काम', perm: 'service.view_all', cols: [t('no', 'नंबर'), t('name', 'आवेदक'), t('service', 'सेवा'), t('status', 'स्थिति'), d('expected', 'कब तक'), t('who', 'कर्मचारी'), m('due', 'बाकी')],
    sql: `SELECT j.job_no no, j.applicant_name name, c.name_hi service, j.status, j.expected_date expected, u.name who, GREATEST(0,j.total_paise-j.paid_paise-j.khata_paise) due FROM service_requests j JOIN service_catalog c ON c.id=j.service_id LEFT JOIN users u ON u.id=j.assigned_to WHERE j.shop_id={shop} AND j.status NOT IN ('delivered','cancelled','refunded') ORDER BY j.expected_date IS NULL, j.expected_date` },
  operators: { title: 'कर्मचारी ने कितना काम किया', group: 'ऑनलाइन काम', perm: 'report.view', cols: [t('name', 'कर्मचारी'), n('jobs', 'कुल काम'), n('done', 'पूरे'), n('open', 'बाकी'), m('income', 'कमाई')], args: range,
    sql: `SELECT COALESCE(u.name,'-') name, COUNT(*) jobs, SUM(j.status IN ('delivered','completed','ready')) done, SUM(j.status NOT IN ('delivered','completed','ready','cancelled','refunded')) open, SUM(IF(j.status IN ('cancelled','refunded'),0,j.service_charge_paise+j.other_charge_paise)) income FROM service_requests j LEFT JOIN users u ON u.id=j.assigned_to WHERE j.shop_id={shop} AND ${within('j.created_at')} GROUP BY u.id` },
  fee_check: { title: 'सरकारी फीस जमा हुई या नहीं', group: 'ऑनलाइन काम', perm: 'report.view', cols: [t('no', 'नंबर'), t('name', 'आवेदक'), m('fee', 'फीस'), m('paid', 'जमा की'), m('left', 'बाकी')], args: range,
    sql: `SELECT job_no no, applicant_name name, govt_fee_paise+portal_charge_paise fee, fee_paid_paise paid, govt_fee_paise+portal_charge_paise-fee_paid_paise \`left\` FROM service_requests WHERE shop_id={shop} AND govt_fee_paise+portal_charge_paise>0 AND status NOT IN ('cancelled','refunded') AND ${within('created_at')} ORDER BY \`left\` DESC` },
  /* banking */
  bank_register: { title: 'बैंक सेवा की सूची', group: 'बैंक सेवा', perm: 'settlement.manage', cols: [at('t', 'तारीख'), t('no', 'नंबर'), t('type', 'काम'), t('provider', 'कंपनी'), t('rrn', 'RRN'), m('amount', 'रकम'), m('charge', 'फीस'), t('status', 'स्थिति'), t('settled', 'पैसा')], args: range,
    sql: `SELECT b.created_at t, b.txn_no no, b.txn_type type, p.name provider, b.rrn, b.amount_paise amount, b.customer_charge_paise charge, b.status, b.settlement_status settled FROM banking_transactions b JOIN banking_providers p ON p.id=b.provider_id WHERE b.shop_id={shop} AND ${within('b.created_at')} ORDER BY b.id DESC` },
  provider_wise: { title: 'कंपनी के हिसाब से', group: 'बैंक सेवा', perm: 'settlement.manage', cols: [t('name', 'कंपनी'), n('count', 'लेन-देन'), m('amount', 'रकम'), m('charge', 'ग्राहक फीस'), m('expected', 'कमीशन बनता है'), m('actual', 'कमीशन मिला')], args: range,
    sql: `SELECT p.name, COUNT(*) count, SUM(b.amount_paise) amount, SUM(b.customer_charge_paise) charge, SUM(b.expected_commission_paise) expected, SUM(COALESCE(b.actual_commission_paise,0)) actual FROM banking_transactions b JOIN banking_providers p ON p.id=b.provider_id WHERE b.shop_id={shop} AND b.status='success' AND ${within('b.created_at')} GROUP BY p.id` },
  unsettled: { title: 'कंपनी से आना बाकी', group: 'बैंक सेवा', perm: 'settlement.manage', cols: [at('t', 'तारीख'), t('no', 'नंबर'), t('provider', 'कंपनी'), m('left', 'आना बाकी'), n('days', 'दिन')],
    sql: `SELECT b.created_at t, b.txn_no no, p.name provider, b.amount_paise-b.settled_paise \`left\`, DATEDIFF(UTC_TIMESTAMP(), b.created_at) days FROM banking_transactions b JOIN banking_providers p ON p.id=b.provider_id WHERE b.shop_id={shop} AND b.status IN ('success','disputed') AND b.txn_type IN ('aeps_withdrawal','micro_atm') AND b.settled_paise<b.amount_paise ORDER BY b.id` },
  bank_problems: { title: 'फेल, विवाद और रिफंड', group: 'बैंक सेवा', perm: 'settlement.manage', cols: [at('t', 'तारीख'), t('no', 'नंबर'), t('type', 'काम'), m('amount', 'रकम'), t('status', 'स्थिति'), t('note', 'नोट')], args: range,
    sql: `SELECT created_at t, txn_no no, txn_type type, amount_paise amount, status, dispute_note note FROM banking_transactions WHERE shop_id={shop} AND status NOT IN ('success') AND ${within('created_at')} ORDER BY id DESC` },
  commissions: { title: 'कमीशन', group: 'बैंक सेवा', perm: 'settlement.manage', cols: [d('day', 'दिन'), t('provider', 'कंपनी'), m('expected', 'बनता है'), m('received', 'मिला'), m('pending', 'बाकी')], args: range, note: '"बनता है" सिर्फ अंदाज़ा है। कमाई में वही गिना जाता है जो सच में मिला।',
    sql: `SELECT ${day('c.created_at')} day, COALESCE(p.name,'सेवा') provider, SUM(c.expected_paise) expected, SUM(c.received_paise) received, SUM(IF(c.status='expected',GREATEST(0,c.expected_paise-c.received_paise),0)) pending FROM commission_records c LEFT JOIN banking_providers p ON p.id=c.provider_id WHERE c.shop_id={shop} AND c.status<>'cancelled' AND ${within('c.created_at')} GROUP BY day, p.id ORDER BY day DESC` },
  wallet_book: { title: 'वॉलेट का हिसाब', group: 'बैंक सेवा', perm: 'account.manage', needs: 'wallet', cols: statementCols, args: (a) => [a.id ?? 0, a.from, a.to],
    sql: `SELECT created_at t, CONCAT(txn_type,' ',COALESCE(note,'')) what, GREATEST(amount_paise,0) plus, GREATEST(-amount_paise,0) minus, balance_after_paise balance FROM wallet_transactions WHERE wallet_account_id=(SELECT id FROM wallet_accounts WHERE id=? AND shop_id={shop}) AND ${within('created_at')} ORDER BY id DESC` },
  bank_book: { title: 'बैंक का हिसाब', group: 'पैसा', perm: 'account.manage', needs: 'bank', cols: statementCols, args: (a) => [a.id ?? 0, a.from, a.to],
    sql: `SELECT created_at t, CONCAT(txn_type,' ',COALESCE(reference_no,''),' ',COALESCE(note,'')) what, GREATEST(amount_paise,0) plus, GREATEST(-amount_paise,0) minus, balance_after_paise balance FROM bank_transactions WHERE bank_account_id=(SELECT id FROM bank_accounts WHERE id=? AND shop_id={shop}) AND ${within('created_at')} ORDER BY id DESC` },
  unmatched: { title: 'स्टेटमेंट से मेल नहीं खाया', group: 'पैसा', perm: 'account.manage', cols: [d('day', 'तारीख'), t('kind', 'कहाँ'), t('ref', 'रेफरेंस'), t('what', 'विवरण'), m('total', 'रकम')],
    sql: `SELECT line_date day, account_kind kind, reference_no ref, description what, amount_paise total FROM statement_lines WHERE shop_id={shop} AND matched_txn_id IS NULL ORDER BY line_date DESC LIMIT 1000` },
  /* finance */
  pnl: { title: 'नफ़ा-नुकसान', group: 'पैसा', perm: 'report.profit', cols: [t('name', 'विवरण'), m('total', 'रकम')], run: async (a) => {
    const p = await profit(a.shop, a.from, a.to)
    const rows: Record<string, unknown>[] = [...p.income.filter((x) => x.paise).map((x) => ({ name: x.name, total: x.paise })), { name: 'कुल आमदनी', total: p.totalIncome, bold: true }, { name: 'बिके माल की लागत', total: -p.cogs }, { name: 'मोटा मुनाफ़ा', total: p.grossProfit, bold: true }, ...(p.loss ? [{ name: 'माल का नुकसान', total: -p.loss }] : []), ...p.expenses.filter((x) => x.paise).map((x) => ({ name: x.name, total: -x.paise })), { name: 'असली कमाई', total: p.netProfit, bold: true }]
    const notes = [p.unverifiedBills ? `${p.unverifiedBills} बिल में खरीद भाव पता नहीं` : '', p.uncostedCreditPaise ? `₹${p.uncostedCreditPaise / 100} का उधार बिना सामान की सूची के है, उसकी लागत नहीं घटी` : '', p.pendingCommission ? `₹${p.pendingCommission / 100} कमीशन अभी नहीं आया, इसमें नहीं जोड़ा` : ''].filter(Boolean)
    return { columns: [t('name', 'विवरण'), m('total', 'रकम')], rows, note: notes.length ? `अधूरा आँकड़ा: ${notes.join('; ')}` : 'सब आँकड़े पक्के हैं' }
  } },
  balance_sheet: { title: 'क्या है, क्या देना है', group: 'पैसा', perm: 'accounting.manage', cols: [t('name', 'विवरण'), m('total', 'रकम')], note: 'तारीख "तक" के दिन का हाल', run: async (a) => {
    const acc = await accounts(a.shop, null, a.to)
    const part = (type: string, sign: 1 | -1) => acc.filter((x) => x.type === type && x.dr !== x.cr).map((x) => ({ name: x.name, total: sign * (x.dr - x.cr) }))
    const add = (l: { total: number }[]) => l.reduce((s, x) => s + x.total, 0)
    const [as, li, eq] = [part('asset', 1), part('liability', -1), part('equity', -1)]
    const earned = add(part('income', -1)) - add(part('expense', 1))
    return { columns: [t('name', 'विवरण'), m('total', 'रकम')], rows: [...as, { name: 'कुल संपत्ति', total: add(as), bold: true }, ...li, ...eq, { name: 'अब तक की कमाई', total: earned }, { name: 'कुल देनदारी + पूंजी', total: add(li) + add(eq) + earned, bold: true }] }
  } },
  trial_balance: { title: 'ट्रायल बैलेंस', group: 'पैसा', perm: 'accounting.manage', cols: [], run: async (a) => {
    const rows = (await accounts(a.shop, null, a.to)).filter((x) => x.dr !== x.cr).map((x) => ({ code: x.code, name: x.name, dr: Math.max(0, x.dr - x.cr), cr: Math.max(0, x.cr - x.dr) }))
    return { columns: [t('code', 'कोड'), t('name', 'खाता'), m('dr', 'नाम'), m('cr', 'जमा')], rows, totals: { dr: rows.reduce((s, r) => s + r.dr, 0), cr: rows.reduce((s, r) => s + r.cr, 0) } }
  } },
  ledger: { title: 'खाता बही', group: 'पैसा', perm: 'accounting.manage', needs: 'account', cols: [d('day', 'तारीख'), t('what', 'विवरण'), t('source', 'कहाँ से'), m('dr', 'नाम'), m('cr', 'जमा')], args: (a) => [a.id ?? 0, a.from, a.to],
    sql: `SELECT je.entry_date day, je.narration what, CONCAT(je.source_type,' #',COALESCE(je.source_id,'')) source, jl.debit_paise dr, jl.credit_paise cr FROM journal_lines jl JOIN journal_entries je ON je.id=jl.journal_entry_id WHERE jl.account_id=? AND je.shop_id={shop} AND je.entry_date BETWEEN ? AND ? ORDER BY je.id DESC LIMIT 5000` },
  journal: { title: 'रोज़नामचा', group: 'पैसा', perm: 'accounting.manage', cols: [d('day', 'तारीख'), n('id', 'एंट्री'), t('what', 'विवरण'), t('acc', 'खाता'), m('dr', 'नाम'), m('cr', 'जमा')], args: range,
    sql: `SELECT je.entry_date day, je.id, je.narration what, f.name_hi acc, jl.debit_paise dr, jl.credit_paise cr FROM journal_entries je JOIN journal_lines jl ON jl.journal_entry_id=je.id JOIN financial_accounts f ON f.id=jl.account_id WHERE je.shop_id={shop} AND je.entry_date BETWEEN ? AND ? ORDER BY je.id DESC, jl.id LIMIT 5000` },
  cash_book: { title: 'नकद बही', group: 'पैसा', perm: 'cash.approve', cols: [at('t', 'समय'), t('what', 'विवरण'), m('plus', 'आया'), m('minus', 'गया')], args: range,
    sql: `SELECT je.posted_at t, je.narration what, jl.debit_paise plus, jl.credit_paise minus FROM journal_lines jl JOIN journal_entries je ON je.id=jl.journal_entry_id JOIN financial_accounts f ON f.id=jl.account_id WHERE f.shop_id={shop} AND f.code='1000' AND je.entry_date BETWEEN ? AND ? ORDER BY je.id DESC LIMIT 5000` },
  cash_flow: { title: 'पैसा कहाँ से आया, कहाँ गया', group: 'पैसा', perm: 'accounting.manage', cols: [t('name', 'काम'), m('plus', 'आया'), m('minus', 'गया'), m('net', 'फर्क')], args: range,
    sql: `SELECT name, plus, minus, plus-minus net FROM (SELECT je.source_type name, SUM(jl.debit_paise) plus, SUM(jl.credit_paise) minus FROM journal_lines jl JOIN journal_entries je ON je.id=jl.journal_entry_id JOIN financial_accounts f ON f.id=jl.account_id WHERE f.shop_id={shop} AND f.code IN ('1000','1010','1020','1030') AND je.source_type<>'transfer' AND je.entry_date BETWEEN ? AND ? GROUP BY je.source_type) x ORDER BY net DESC` },
  expenses: { title: 'खर्च', group: 'पैसा', perm: 'report.view', cols: [d('day', 'तारीख'), t('name', 'खर्च'), t('kind', 'किस्म'), t('vendor', 'किसको'), t('note', 'नोट'), m('total', 'रकम')], args: range,
    sql: `SELECT e.expense_date day, c.name_hi name, CASE e.kind WHEN 'personal' THEN 'घर' WHEN 'capital' THEN 'मशीन/सामान' ELSE 'दुकान' END kind, e.vendor, e.note, e.amount_paise total FROM expenses e JOIN expense_categories c ON c.id=e.category_id WHERE e.shop_id={shop} AND e.status='posted' AND e.expense_date BETWEEN ? AND ? ORDER BY e.id DESC` },
  closings: { title: 'गल्ला बंद करने का रिकॉर्ड', group: 'पैसा', perm: 'cash.approve', cols: [d('day', 'दिन'), m('opening', 'सुबह'), m('expected', 'होने चाहिए'), m('counted', 'गिने'), m('diff', 'फर्क'), t('reason', 'कारण'), t('who', 'किसने')], args: range,
    sql: `SELECT s.business_date day, s.opening_paise opening, s.expected_close_paise expected, s.counted_close_paise counted, s.difference_paise diff, s.difference_reason reason, u.name who FROM cash_sessions s JOIN cash_registers g ON g.id=s.cash_register_id LEFT JOIN users u ON u.id=s.closed_by WHERE g.shop_id={shop} AND s.business_date BETWEEN ? AND ? ORDER BY s.business_date DESC` },
  gst_summary: { title: 'GST का जोड़', group: 'टैक्स', perm: 'accounting.manage', cols: [t('kind', 'किसका'), n('rate', 'दर %'), m('taxable', 'बिना टैक्स'), m('cgst', 'CGST'), m('sgst', 'SGST'), m('igst', 'IGST')], args: (a) => [a.from, a.to], note: 'यह सिर्फ जोड़ है। रिटर्न भरने से पहले CA से जाँच करवाएँ।',
    sql: `SELECT kind, rate_bp/100 rate, SUM(taxable_paise) taxable, SUM(cgst_paise) cgst, SUM(sgst_paise) sgst, SUM(igst_paise) igst FROM (SELECT CASE source_type WHEN 'sale' THEN 'बिक्री' WHEN 'purchase' THEN 'खरीद' WHEN 'sales_return' THEN 'बिक्री वापसी' ELSE 'खरीद वापसी' END kind, x.* FROM tax_transaction_details x WHERE shop_id={shop} AND ${within('x.created_at')}) y GROUP BY kind, rate_bp` },
  gst_hsn: { title: 'HSN के हिसाब से बिक्री', group: 'टैक्स', perm: 'accounting.manage', cols: [t('hsn', 'HSN'), n('rate', 'दर %'), m('taxable', 'बिना टैक्स'), m('tax', 'टैक्स')], args: range,
    sql: `SELECT COALESCE(hsn_code,'-') hsn, rate_bp/100 rate, SUM(taxable_paise) taxable, SUM(cgst_paise+sgst_paise+igst_paise) tax FROM tax_transaction_details WHERE shop_id={shop} AND source_type='sale' AND ${within('created_at')} GROUP BY hsn_code, rate_bp` },
  sales_register: { title: 'बिक्री रजिस्टर', group: 'टैक्स', perm: 'accounting.manage', cols: [at('t', 'तारीख'), t('no', 'बिल'), t('customer', 'ग्राहक'), m('net', 'बिना टैक्स'), m('tax', 'टैक्स'), m('total', 'कुल'), t('status', 'स्थिति')], args: range,
    sql: `SELECT s.created_at t, s.invoice_no no, c.name customer, s.total_paise-s.tax_paise net, s.tax_paise tax, s.total_paise total, s.status FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.shop_id={shop} AND ${within('s.created_at')} ORDER BY s.id` },
  audit: { title: 'किसने क्या बदला', group: 'सुरक्षा', perm: 'audit.view', cols: [at('t', 'समय'), t('who', 'किसने'), t('action', 'काम'), t('entity', 'किस पर'), t('before', 'पहले'), t('after', 'बाद में'), t('reason', 'कारण')], args: range,
    sql: `SELECT a.created_at t, COALESCE(u.name,'-') who, a.action, CONCAT(a.entity_type,' ',COALESCE(a.entity_id,'')) entity, LEFT(CAST(a.old_values AS CHAR),120) \`before\`, LEFT(CAST(a.new_values AS CHAR),120) \`after\`, a.reason FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id WHERE a.shop_id={shop} AND ${within('a.created_at')} ORDER BY a.id DESC LIMIT 2000` },
}

async function statement(table: string, key: string, a: Args): Promise<Omit<Report, 'title'>> {
  const before = await all(a.shop, `SELECT COALESCE(SUM(amount_paise),0) b FROM ${table} WHERE shop_id={shop} AND ${key}=? AND created_at < CONVERT_TZ(?,'+05:30','+00:00')`, [a.id ?? 0, a.from])
  const list = await all(a.shop, `SELECT created_at t, note, txn_type, ref_type, ref_id, amount_paise a FROM ${table} WHERE shop_id={shop} AND ${key}=? AND ${within('created_at')} ORDER BY created_at, id`, [a.id ?? 0, a.from, a.to])
  const saleIds = list.filter((l) => l.ref_type === 'sale').map((l) => l.ref_id)
  const items = saleIds.length ? await all(a.shop, 'SELECT i.sale_id, GROUP_CONCAT(CONCAT(i.item_name," ",i.qty_display) SEPARATOR ", ") g FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.shop_id={shop} AND i.sale_id IN (?) GROUP BY i.sale_id', [saleIds]) : []
  let bal = before[0].b as number
  const rows: Record<string, unknown>[] = [{ t: null, what: 'पहले का बाकी', plus: null, minus: null, balance: bal, bold: true }]
  for (const l of list) {
    bal += l.a
    rows.push({ t: l.t, what: [l.note, items.find((x) => l.ref_type === 'sale' && x.sale_id === l.ref_id)?.g].filter(Boolean).join(' – '), plus: Math.max(0, l.a), minus: Math.max(0, -l.a), balance: bal })
  }
  rows.push({ t: null, what: 'अब बाकी', plus: null, minus: null, balance: bal, bold: true })
  return { columns: statementCols, rows }
}

export async function runReport(me: Me, key: string, range: Omit<Args, 'shop'>): Promise<Report> {
  const a: Args = { ...range, shop: me.shopId }
  const def = Object.hasOwn(REPORTS, key) ? REPORTS[key] : undefined
  if (!def) throw new UserError('रिपोर्ट नहीं मिली')
  if (!me.permissions.includes(def.perm)) throw new AuthError('यह रिपोर्ट देखने की अनुमति नहीं है')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.from) || !/^\d{4}-\d{2}-\d{2}$/.test(a.to)) throw new UserError('तारीख गलत है')
  if (def.run) return { title: def.title, note: def.note, ...(await def.run(a)) }
  if (def.sql!.includes('catalog_groups')) await needLibrary()
  const rows = await all(a.shop, def.sql!, def.args?.(a) ?? [])
  const totals: Record<string, number> = {}
  for (const c of def.cols) if (c.type === 'money' && !['rate', 'old', 'new', 'best', 'last', 'balance'].includes(c.key)) totals[c.key] = rows.reduce((s, r) => s + Number(r[c.key] ?? 0), 0)
  return { title: def.title, columns: def.cols, rows, totals, note: def.note }
}

export const reportList = (me: Me) => Object.entries(REPORTS).filter(([, r]) => me.permissions.includes(r.perm)).map(([key, r]) => ({ key, title: r.title, group: r.group, needs: r.needs ?? null, dated: !!r.args || !!r.run }))
