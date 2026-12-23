import { createHash, randomUUID } from 'node:crypto'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import type { z } from 'zod'
import type { Me, Permission } from '@/lib/permissions'
import { fiscalYear, istDate, unitsPer, type SellMode } from '@/lib/core'
import { AuthError, UserError } from './errors'
import { libraryReady } from './library'
import { getPool } from './mysql'

export type Row = RowDataPacket & Record<string, any>
export type Command = { id: string; type: string; payload: unknown; at?: number; device?: string }

export type Ctx = {
  conn: PoolConnection
  me: Me
  /** Command id; also the uuid of the main record it creates. */
  id: string
  at: Date
  /** Business date in India. */
  date: string
  /** True when the phone sent this later than it happened. */
  offline: boolean
  device?: string
  settings: Record<string, string>
  conflicts: string[]
}

export type Handler<S extends z.ZodType = z.ZodType> = {
  /** User needs at least one of these. */
  perm: Permission[]
  schema: S
  run: (ctx: Ctx, input: z.output<S>) => Promise<Record<string, unknown> | void>
}
export const command = <S extends z.ZodType>(h: Handler<S>) => h as unknown as Handler & { schema: S }

/* ---------------- database helpers ---------------- */

export const rows = async (c: Ctx | PoolConnection, sql: string, args: unknown[] = []) =>
  (await ('conn' in c ? c.conn : c).query<Row[]>(sql, args))[0]
export const one = async (c: Ctx | PoolConnection, sql: string, args: unknown[] = []) => (await rows(c, sql, args))[0] as Row | undefined
export const exec = async (ctx: Ctx, sql: string, args: unknown[] = []) => (await ctx.conn.query<ResultSetHeader>(sql, args))[0]

export async function insert(ctx: Ctx, table: string, data: Record<string, unknown>) {
  const res = await exec(ctx, `INSERT INTO ${table} SET ?`, [data])
  return res.insertId
}

/** Stable child uuid, so a replay can never create a second row. */
export function childId(id: string, tag: string) {
  const h = createHash('sha256').update(`${id}:${tag}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

export const can = (ctx: Ctx, p: Permission) => ctx.me.permissions.includes(p)
export function need(ctx: Ctx, p: Permission) {
  if (!can(ctx, p)) throw new AuthError('आपको यह काम करने की अनुमति नहीं है')
}

export async function audit(
  ctx: Ctx,
  action: string,
  entityType: string,
  entityId: number | null,
  extra: { old?: unknown; new?: unknown; reason?: string } = {},
) {
  await insert(ctx, 'audit_logs', {
    shop_id: ctx.me.shopId,
    user_id: ctx.me.id,
    action,
    entity_type: entityType,
    entity_id: entityId,
    old_values: extra.old === undefined ? null : JSON.stringify(extra.old),
    new_values: extra.new === undefined ? null : JSON.stringify(extra.new),
    reason: extra.reason?.slice(0, 255) ?? null,
  })
}

export async function notify(ctx: Ctx, kind: string, title: string, body?: string, refType?: string, refId?: number) {
  await insert(ctx, 'notifications', {
    shop_id: ctx.me.shopId, kind, title_hi: title.slice(0, 200), body_hi: body?.slice(0, 500) ?? null, ref_type: refType ?? null, ref_id: refId ?? null,
  })
}

/** Next document number, e.g. AD-00012. Runs under the shop lock, so numbers never repeat. */
export async function nextNo(ctx: Ctx, type: string, prefix: string) {
  const fy = fiscalYear(ctx.date)
  await exec(ctx, 'INSERT IGNORE INTO invoice_sequences (shop_id, doc_type, fiscal_year, prefix, next_number) VALUES (?,?,?,?,1)', [ctx.me.shopId, type, fy, prefix])
  const s = (await one(ctx, 'SELECT prefix, next_number FROM invoice_sequences WHERE shop_id=? AND doc_type=? AND fiscal_year=?', [ctx.me.shopId, type, fy]))!
  await exec(ctx, 'UPDATE invoice_sequences SET next_number = next_number + 1 WHERE shop_id=? AND doc_type=? AND fiscal_year=?', [ctx.me.shopId, type, fy])
  return `${s.prefix}${fy.slice(2, 4)}-${String(s.next_number).padStart(5, '0')}`
}

/** A plain number sent by a phone could point into another shop, so it is looked up before it is used. */
export async function own(ctx: Ctx, table: 'banking_providers' | 'bank_accounts' | 'wallet_accounts' | 'service_categories' | 'service_catalog' | 'attachments' | 'tax_configurations', id: number | null | undefined, label: string) {
  if (id && !(await one(ctx, `SELECT 1 FROM ${table} WHERE id=? AND shop_id=?`, [id, ctx.me.shopId]))) throw new UserError(`${label} नहीं मिला`)
}

export async function byUuid(ctx: Ctx, table: string, uuid: string | null | undefined, label: string) {
  const r = uuid ? await one(ctx, `SELECT * FROM ${table} WHERE uuid = ? AND shop_id = ?`, [uuid, ctx.me.shopId]) : undefined
  if (!r) throw new UserError(`${label} नहीं मिला`)
  return r
}

/* ---------------- journal ---------------- */

export type Line = { acc: string; dr?: number; cr?: number; party?: ['customer' | 'supplier' | 'provider', number] }

/** Signed helper: positive goes to debit, negative to credit. */
export const dr = (acc: string, paise: number, party?: Line['party']): Line => (paise >= 0 ? { acc, dr: paise, party } : { acc, cr: -paise, party })
export const cr = (acc: string, paise: number, party?: Line['party']): Line => dr(acc, -paise, party)

export async function post(ctx: Ctx, source: string, sourceId: number | null, narration: string, lines: Line[], reversesId?: number) {
  const real = lines.filter((l) => (l.dr ?? 0) !== 0 || (l.cr ?? 0) !== 0)
  if (real.length === 0) return null
  for (const l of real) if (!Number.isSafeInteger(l.dr ?? 0) || !Number.isSafeInteger(l.cr ?? 0)) throw new Error(`Non-integer amount in ${source}`)
  const debit = real.reduce((s, l) => s + (l.dr ?? 0), 0)
  const credit = real.reduce((s, l) => s + (l.cr ?? 0), 0)
  if (debit !== credit) throw new Error(`Unbalanced journal for ${source}: ${debit} <> ${credit}`)

  const closed = await one(
    ctx, `SELECT 1 FROM accounting_periods WHERE shop_id=? AND status <> 'open' AND ? BETWEEN period_start AND period_end`, [ctx.me.shopId, ctx.date])
  if (closed) throw new UserError('इस महीने का हिसाब बंद हो चुका है')

  const accounts = await rows(ctx, 'SELECT id, code FROM financial_accounts WHERE shop_id=? AND code IN (?)', [ctx.me.shopId, real.map((l) => l.acc)])
  const idOf = new Map(accounts.map((a) => [a.code, a.id]))
  const entry = await insert(ctx, 'journal_entries', {
    uuid: randomUUID(), shop_id: ctx.me.shopId, entry_date: ctx.date, source_type: source, source_id: sourceId,
    narration: narration.slice(0, 255), reverses_id: reversesId ?? null, posted_by: ctx.me.id, posted_at: ctx.at,
  })
  await exec(ctx, 'INSERT INTO journal_lines (journal_entry_id, account_id, debit_paise, credit_paise, party_type, party_id) VALUES ?', [
    real.map((l) => {
      const acc = idOf.get(l.acc)
      if (!acc) throw new Error(`Unknown account ${l.acc}`)
      return [entry, acc, l.dr ?? 0, l.cr ?? 0, l.party?.[0] ?? null, l.party?.[1] ?? null]
    }),
  ])
  return entry
}

/** Posts the mirror image of every not-yet-reversed entry of a source document. */
export async function reverse(ctx: Ctx, sources: string[], sourceId: number, narration: string) {
  const entries = await rows(
    ctx,
    `SELECT je.id, je.source_type FROM journal_entries je WHERE je.shop_id=? AND je.source_type IN (?) AND je.source_id=? AND je.reverses_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM journal_entries r WHERE r.reverses_id = je.id)`,
    [ctx.me.shopId, sources, sourceId])
  for (const e of entries) {
    const lines = await rows(ctx, 'SELECT fa.code, jl.* FROM journal_lines jl JOIN financial_accounts fa ON fa.id = jl.account_id WHERE jl.journal_entry_id=?', [e.id])
    await post(ctx, e.source_type, sourceId, narration, lines.map((l) => ({
      acc: l.code, dr: l.credit_paise, cr: l.debit_paise, party: l.party_type ? [l.party_type, l.party_id] : undefined,
    })), e.id)
  }
}

export async function glBalance(ctx: Ctx, code: string) {
  const r = await one(ctx,
    `SELECT COALESCE(SUM(jl.debit_paise - jl.credit_paise),0) b FROM journal_lines jl JOIN financial_accounts fa ON fa.id=jl.account_id WHERE fa.shop_id=? AND fa.code=?`,
    [ctx.me.shopId, code])
  return Number(r!.b)
}

/* ---------------- money accounts: cash, UPI, banks, wallets ---------------- */

export type Money = { method: 'cash' | 'upi' | 'bank' | 'wallet'; accountId?: number }

/** Moves money (+ in / − out) through one account's own book and returns its journal line. */
export async function moveMoney(ctx: Ctx, m: Money, paise: number, kind: string, ref: { type: string; id: number | null; no?: string; note?: string }): Promise<Line> {
  if (paise === 0) return dr('1000', 0)
  if (m.method === 'cash') return dr('1000', paise)
  if (m.method === 'upi') return dr('1020', paise)
  const bank = m.method === 'bank'
  const table = bank ? 'bank_accounts' : 'wallet_accounts'
  const a = m.accountId ? await one(ctx, `SELECT id, balance_paise FROM ${table} WHERE id=? AND shop_id=? AND is_active=1`, [m.accountId, ctx.me.shopId]) : undefined
  if (!a) throw new UserError(bank ? 'बैंक खाता चुनें' : 'वॉलेट चुनें')
  const balance = a.balance_paise + paise
  await exec(ctx, `UPDATE ${table} SET balance_paise=?, version=version+1 WHERE id=?`, [balance, a.id])
  const common = { uuid: randomUUID(), amount_paise: paise, balance_after_paise: balance, ref_type: ref.type, ref_id: ref.id, note: ref.note?.slice(0, 255) ?? null, created_by: ctx.me.id, created_at: ctx.at }
  if (bank) {
    const type = ['deposit', 'withdrawal', 'settlement_in', 'charges', 'transfer_in', 'transfer_out'].includes(kind) ? kind : paise > 0 ? 'upi_in' : 'upi_out'
    await insert(ctx, 'bank_transactions', { ...common, bank_account_id: a.id, txn_date: ctx.date, txn_type: type, reference_no: ref.no ?? null })
  } else {
    const type = ['topup', 'commission_credit', 'settlement_out', 'refund', 'adjustment'].includes(kind) ? kind : paise > 0 ? 'topup' : 'service_debit'
    await insert(ctx, 'wallet_transactions', { ...common, wallet_account_id: a.id, txn_type: type })
  }
  return dr(bank ? '1010' : '1030', paise)
}

/* ---------------- stock: moving weighted average, exact value ---------------- */

export const modeOf = (p: Row): SellMode => (p.sell_mode === 'packed' ? 'packed' : p.sell_mode === 'loose_volume' ? 'volume' : 'weight')

export type StockMove = {
  type: 'opening' | 'purchase' | 'sale' | 'sale_return' | 'purchase_return' | 'adjustment' | 'damage' | 'expiry' | 'theft' | 'own_use' | 'stock_count' | 'transfer'
  /** + in, − out; base units */
  qty: number
  /** Value of goods coming in. Goods going out always leave at average cost. */
  valuePaise?: number
  refType: string
  refId: number | null
  note?: string
}

/** Returns the value moved (always positive) and whether the cost is known. */
export async function moveStock(ctx: Ctx, p: Row, m: StockMove) {
  const per = unitsPer(modeOf(p))
  await exec(ctx, 'INSERT IGNORE INTO inventory_balances (product_id, shop_id) VALUES (?,?)', [p.id, ctx.me.shopId])
  // Work from a phone that was offline may still touch an item that was deleted since: it comes back, switched off, so its stock is never out of sight.
  if (p.deleted_at) await exec(ctx, 'UPDATE products SET deleted_at=NULL, is_active=0, version=version+1 WHERE id=?', [p.id])
  const b = (await one(ctx, 'SELECT * FROM inventory_balances WHERE product_id=? FOR UPDATE', [p.id]))!
  const oldQty = Number(b.qty_on_hand)
  const qty = Math.round((oldQty + m.qty) * 1000) / 1000
  const unitCost = b.avg_cost_paise_per_sale_unit || p.purchase_price_paise || 0
  let moved: number
  let value: number
  if (m.qty < 0) {
    const out = -m.qty
    moved = oldQty > 0 && out >= oldQty
      ? Math.round(b.value_paise + (unitCost * (out - oldQty)) / per)
      : oldQty > 0 ? Math.round((b.value_paise * out) / oldQty) : Math.round((unitCost * out) / per)
    value = b.value_paise - moved
  } else {
    moved = Math.round(m.valuePaise ?? (unitCost * m.qty) / per)
    value = b.value_paise + moved
    // Goods sold before they were booked in: settle the guessed cost against the real one.
    const fair = oldQty < 0 ? (qty > 0 ? Math.round((moved * qty) / m.qty) : Math.round((unitCost * qty) / per)) : value
    if (fair !== value) {
      await post(ctx, 'stock_variance', p.id, `${p.name_hi}: लागत का फर्क`, [dr('1200', fair - value), cr('5000', fair - value)])
      value = fair
    }
  }
  const avg = qty > 0 ? Math.round((value * per) / qty) : unitCost
  await exec(ctx, 'UPDATE inventory_balances SET qty_on_hand=?, value_paise=?, avg_cost_paise_per_sale_unit=?, version=version+1 WHERE product_id=?', [qty, value, avg, p.id])
  await insert(ctx, 'inventory_movements', {
    uuid: randomUUID(), shop_id: ctx.me.shopId, product_id: p.id, movement_type: m.type, qty_change: m.qty, unit_cost_paise: unitCost,
    ref_type: m.refType, ref_id: m.refId, note: m.note?.slice(0, 255) ?? null, created_by: ctx.me.id, created_at: ctx.at,
  })
  return { value: moved, known: m.qty > 0 || unitCost > 0, qtyAfter: qty }
}

/** First-expiry-first-out. Returns the quantity that only expired batches could cover. */
export async function consumeBatches(ctx: Ctx, productId: number, qty: number, includeExpired = false) {
  const list = await rows(ctx, `SELECT id, qty_remaining, expiry_date < ? AS expired FROM product_batches
      WHERE product_id=? AND qty_remaining > 0 AND status IN ('active','expired') ORDER BY expiry_date IS NULL, expiry_date, id`, [ctx.date, productId])
  let left = qty
  for (const b of list) {
    if (left <= 0) break
    if (b.expired && !includeExpired) continue
    const take = Math.min(left, b.qty_remaining)
    left -= take
    await exec(ctx, `UPDATE product_batches SET qty_remaining = qty_remaining - ?, status = IF(qty_remaining <= 0, 'exhausted', status) WHERE id=?`, [take, b.id])
  }
  return list.some((b) => b.expired) && !includeExpired ? Math.max(0, left) : 0
}

/* ---------------- khata: customers and suppliers ---------------- */

export type Khata = 'temporary' | 'monthly'
export const khataOf = (c: Row): Khata => (c.account_type_id === 3 ? 'monthly' : 'temporary')

/** The part of a balance above zero is a receivable; below zero it is the customer's advance. */
function split(before: number, after: number, plus: string, minus: string, party: Line['party']) {
  const pos = (n: number) => Math.max(0, n)
  return [dr(plus, pos(after) - pos(before), party), dr(minus, -(pos(-after) - pos(-before)), party)]
}

type CustomerMove = {
  type: string
  /** + customer owes more, − customer owes less */
  paise: number
  khata?: Khata
  method?: string
  due?: string | null
  ref: { type: string; id: number | null }
  note?: string
  /** Settle these entries first, then oldest first. */
  settle?: number[]
  paymentId?: number
}

export async function moveCustomer(ctx: Ctx, customerId: number, m: CustomerMove): Promise<Line[]> {
  if (m.paise === 0) return []
  const c = (await one(ctx, 'SELECT * FROM customers WHERE id=? AND shop_id=? FOR UPDATE', [customerId, ctx.me.shopId]))!
  const home = khataOf(c)
  const parts: Record<Khata, number> = { temporary: 0, monthly: 0 }
  let balance = c.balance_paise as number

  if (m.paise > 0) {
    parts[m.khata ?? home] = m.paise
  } else {
    // Oldest debts first; what is left over becomes an advance.
    let left = -m.paise
    const open = await rows(ctx, `SELECT id, khata, amount_paise - settled_paise AS due FROM customer_credit_transactions
        WHERE customer_id=? AND amount_paise > settled_paise AND amount_paise > 0 ${m.khata ? 'AND khata=?' : ''} ORDER BY created_at, id`,
      m.khata ? [customerId, m.khata] : [customerId])
    const first = new Set(m.settle ?? [])
    open.sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)))
    for (const d of open) {
      if (left <= 0) break
      const take = Math.min(left, d.due)
      left -= take
      parts[d.khata as Khata] -= take
      await exec(ctx, 'UPDATE customer_credit_transactions SET settled_paise = settled_paise + ? WHERE id=?', [take, d.id])
      if (m.paymentId) await insert(ctx, 'payment_allocations', { customer_payment_id: m.paymentId, credit_txn_id: d.id, amount_paise: take })
    }
    parts[m.khata ?? home] -= left
  }

  for (const khata of ['temporary', 'monthly'] as const) {
    const amount = parts[khata]
    if (amount === 0) continue
    const advance = Math.max(0, -(khata === 'monthly' ? c.monthly_balance_paise : c.temp_balance_paise))
    balance += amount
    await insert(ctx, 'customer_credit_transactions', {
      uuid: khata === home || m.paise > 0 ? childId(ctx.id, `cct:${m.type}:${m.ref.type}`) : childId(ctx.id, `cct2:${m.type}:${m.ref.type}`),
      shop_id: ctx.me.shopId, customer_id: customerId, txn_type: m.type, khata, amount_paise: amount, balance_after_paise: balance,
      settled_paise: amount > 0 ? Math.min(amount, advance) : 0,
      due_date: m.due ?? null, ref_type: m.ref.type, ref_id: m.ref.id, note: m.note?.slice(0, 255) ?? null, method: m.method ?? null,
      created_by: ctx.me.id, created_at: ctx.at,
    })
  }
  await exec(ctx, `UPDATE customers SET balance_paise = balance_paise + ?, temp_balance_paise = temp_balance_paise + ?,
      monthly_balance_paise = monthly_balance_paise + ?, version = version + 1${c.deleted_at && !c.merged_into_id ? ', deleted_at=NULL, is_active=1' : ''} WHERE id=?`, [m.paise, parts.temporary, parts.monthly, customerId])
  return split(c.balance_paise, balance, '1100', '2010', ['customer', customerId])
}

export async function moveSupplier(ctx: Ctx, supplierId: number, m: { type: string; paise: number; method?: string; ref: { type: string; id: number | null }; note?: string }): Promise<Line[]> {
  if (m.paise === 0) return []
  const s = (await one(ctx, 'SELECT * FROM suppliers WHERE id=? AND shop_id=? FOR UPDATE', [supplierId, ctx.me.shopId]))!
  const balance = s.balance_paise + m.paise
  await insert(ctx, 'supplier_ledger', {
    uuid: childId(ctx.id, `sl:${m.type}:${m.ref.type}`), shop_id: ctx.me.shopId, supplier_id: supplierId, txn_type: m.type, amount_paise: m.paise,
    balance_after_paise: balance, method: m.method ?? null, ref_type: m.ref.type, ref_id: m.ref.id, note: m.note?.slice(0, 255) ?? null, created_by: ctx.me.id, created_at: ctx.at,
  })
  await exec(ctx, 'UPDATE suppliers SET balance_paise=?, version=version+1, deleted_at=NULL, is_active=1 WHERE id=?', [balance, supplierId])
  // Mirror of the customer side: what we owe is a credit in 2000, what we overpaid a debit in 1300.
  return split(-s.balance_paise, -balance, '1300', '2000', ['supplier', supplierId])
}

/* ---------------- command runner ---------------- */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export type Result = { id: string; ok: true; data: Record<string, unknown>; replayed?: boolean } | { id: string; ok: false; error: string; retry?: boolean }

/**
 * Runs one business command exactly once. Everything it touches commits together or not at all;
 * sending the same command id again returns the first answer without posting anything.
 */
export async function runCommand(registry: Record<string, Handler>, me: Me, cmd: Command, attempt = 0): Promise<Result> {
  const id = String(cmd?.id ?? '')
  const h = Object.hasOwn(registry, String(cmd?.type)) ? registry[cmd.type] : undefined
  if (!UUID.test(id) || !h) return { id, ok: false, error: 'गलत अनुरोध' }
  // Before any transaction: adding tables while one is open would wait for itself.
  await libraryReady()
  const conn = await getPool().getConnection()
  try {
    if (!h.perm.some((p) => me.permissions.includes(p))) {
      await conn.query('INSERT INTO audit_logs SET ?', [{ shop_id: me.shopId, user_id: me.id, action: 'permission_denied', entity_type: 'command', reason: cmd.type }])
      return { id, ok: false, error: 'आपको यह काम करने की अनुमति नहीं है' }
    }
    const parsed = h.schema.safeParse(cmd.payload)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return { id, ok: false, error: /[\u0900-\u097F]/.test(issue.message) ? issue.message : `जानकारी अधूरी या गलत है (${issue.path.join('.')})` }
    }
    const hash = createHash('sha256').update(JSON.stringify([cmd.type, cmd.payload])).digest('hex')

    await conn.beginTransaction()
    // One writer per shop: stock, balances and document numbers can never race.
    await conn.query('SELECT id FROM shops WHERE id=? FOR UPDATE', [me.shopId])
    const [seen] = await conn.query<Row[]>('SELECT request_hash, response_body FROM idempotency_records WHERE shop_id=? AND idem_key=?', [me.shopId, id])
    if (seen[0]) {
      await conn.rollback()
      if (seen[0].request_hash !== hash) return { id, ok: false, error: 'यह लेन-देन पहले ही दूसरी जानकारी के साथ लिखा जा चुका है' }
      const body = typeof seen[0].response_body === 'string' ? JSON.parse(seen[0].response_body) : seen[0].response_body
      return { id, ok: true, data: body, replayed: true }
    }

    const now = Date.now()
    const sent = typeof cmd.at === 'number' && Number.isFinite(cmd.at) ? Math.min(cmd.at, now) : now
    if (now - sent > 60 * 86400000) throw new UserError('यह लेन-देन 60 दिन से पुराना है, मालिक से जाँच करवाएँ')
    const at = new Date(Math.floor(sent / 1000) * 1000)
    const [set] = await conn.query<Row[]>('SELECT setting_key k, setting_value v FROM shop_settings WHERE shop_id=?', [me.shopId])
    const ctx: Ctx = {
      conn, me, id, at, date: istDate(at), offline: now - sent > 60000, device: cmd.device,
      settings: Object.fromEntries(set.map((r) => [r.k, r.v ?? ''])), conflicts: [],
    }
    const data = { ...((await h.run(ctx, parsed.data)) ?? {}), ...(ctx.conflicts.length ? { conflicts: ctx.conflicts } : {}) }

    if (ctx.conflicts.length) {
      await notify(ctx, 'system', 'स्टॉक की जाँच करें', ctx.conflicts.join('; '), cmd.type)
      await audit(ctx, 'sync_conflict', cmd.type, null, { new: ctx.conflicts })
    }
    if (cmd.device && UUID.test(cmd.device)) {
      await conn.query(`INSERT INTO devices (shop_id, user_id, device_uuid, last_seen_at, last_sync_at) VALUES (?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE shop_id=VALUES(shop_id), user_id=VALUES(user_id), last_seen_at=UTC_TIMESTAMP(), last_sync_at=UTC_TIMESTAMP()`, [me.shopId, me.id, cmd.device])
      if (ctx.offline || ctx.conflicts.length) {
        await conn.query(`INSERT INTO offline_sync_records (shop_id, device_id, entity_type, entity_uuid, operation, payload, client_created_at, status, conflict_note, applied_at)
           SELECT ?, id, ?, ?, 'create', ?, ?, ?, ?, UTC_TIMESTAMP() FROM devices WHERE device_uuid=?`,
          [me.shopId, cmd.type, id, JSON.stringify(cmd.payload), ctx.at, ctx.conflicts.length ? 'conflict' : 'applied', ctx.conflicts.join('; ').slice(0, 500) || null, cmd.device])
      }
    }
    await conn.query('INSERT INTO idempotency_records SET ?', [{
      idem_key: id, shop_id: me.shopId, user_id: me.id, request_hash: hash, response_code: 200, response_body: JSON.stringify(data), expires_at: new Date('2099-01-01'),
    }])
    await conn.query('UPDATE shops SET data_rev = data_rev + 1 WHERE id=?', [me.shopId])
    await conn.commit()
    return { id, ok: true, data }
  } catch (e) {
    await conn.rollback().catch(() => {})
    if (e instanceof UserError) return { id, ok: false, error: e.message }
    const code = (e as { code?: string }).code
    if ((code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT') && attempt < 3) return runCommand(registry, me, cmd, attempt + 1)
    if (code === 'ER_DUP_ENTRY') return { id, ok: false, error: 'यह पहले से दर्ज है' }
    console.error('[command]', cmd.type, e)
    return { id, ok: false, error: 'सर्वर पर सेव नहीं हुआ, फिर से कोशिश होगी', retry: true }
  } finally {
    conn.release()
  }
}
