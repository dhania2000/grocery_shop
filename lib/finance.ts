import { db, BANK_TYPES, type BankTxn, type BankTxnStatus, type PurchaseLine, type Supplier } from './db'
import { perUnit, todayStart } from './money'

const seq = (prefix: string, n: number) => `${prefix}-${String(n).padStart(5, '0')}`
const DUPLICATE_WINDOW_MS = 2 * 60 * 1000

/* ---------------- Banking / AEPS records ---------------- */

export async function addBankTxn(
  t: Pick<
    BankTxn,
    'type' | 'provider' | 'customerName' | 'refLast4' | 'principalPaise' | 'chargePaise' | 'expectedCommissionPaise' | 'status'
  >,
) {
  if (t.type !== 'balance' && t.principalPaise <= 0) throw new Error('रकम डालें')
  if (t.chargePaise < 0 || t.expectedCommissionPaise < 0) throw new Error('रकम गलत है')
  if (t.refLast4 && !/^\d{4}$/.test(t.refLast4)) throw new Error('आधार / खाते के आखिरी 4 अंक ही डालें')

  return db.transaction('rw', db.bankTxns, async () => {
    const since = Date.now() - DUPLICATE_WINDOW_MS
    const recent = await db.bankTxns.where('createdAt').aboveOrEqual(since).toArray()
    const dup = recent.find(
      (r) => r.type === t.type && r.principalPaise === t.principalPaise && r.refLast4 === t.refLast4 && r.status !== 'failed',
    )
    if (dup) throw new Error(`यह लेन-देन अभी ${dup.txnNo} में लिखा जा चुका है`)

    const count = await db.bankTxns.count()
    const now = Date.now()
    return db.bankTxns.add({
      ...t,
      provider: t.provider.trim().slice(0, 60) || 'AEPS',
      customerName: t.customerName?.trim().slice(0, 100) || undefined,
      principalPaise: t.type === 'balance' ? 0 : t.principalPaise,
      uuid: crypto.randomUUID(),
      txnNo: seq('BK', count + 1),
      actualCommissionPaise: null,
      settled: false,
      createdAt: now,
      updatedAt: now,
    })
  })
}

const ALLOWED_NEXT: Record<BankTxnStatus, BankTxnStatus[]> = {
  pending: ['success', 'failed'],
  success: ['reversed'],
  failed: [],
  reversed: [],
}

export async function setBankStatus(id: number, status: BankTxnStatus) {
  await db.transaction('rw', db.bankTxns, async () => {
    const t = await db.bankTxns.get(id)
    if (!t) throw new Error('लेन-देन नहीं मिला')
    if (!ALLOWED_NEXT[t.status].includes(status)) throw new Error('यह बदलाव नहीं हो सकता')
    if (t.settled && status === 'reversed') throw new Error('पैसा आ चुका है, पहले हिसाब ठीक करें')
    await db.bankTxns.update(id, { status, updatedAt: Date.now() })
  })
}

/** Provider paid the shop back (AEPS principal + commission) into bank / wallet. */
export async function markSettled(id: number, actualCommissionPaise: number) {
  if (actualCommissionPaise < 0) throw new Error('कमीशन गलत है')
  await db.transaction('rw', db.bankTxns, async () => {
    const t = await db.bankTxns.get(id)
    if (!t) throw new Error('लेन-देन नहीं मिला')
    if (t.status !== 'success') throw new Error('सिर्फ "हो गया" वाले लेन-देन का पैसा आ सकता है')
    if (t.settled) throw new Error('पैसा पहले ही आ चुका है')
    await db.bankTxns.update(id, { settled: true, actualCommissionPaise, updatedAt: Date.now() })
  })
}

/** Cash effect of a banking record on the galla. Only successful records move cash. */
export function bankCash(t: BankTxn) {
  if (t.status !== 'success') return { in: 0, out: 0 }
  const dir = BANK_TYPES[t.type].cash
  return {
    in: t.chargePaise + (dir === 'in' ? t.principalPaise : 0),
    out: dir === 'out' ? t.principalPaise : 0,
  }
}

/* ---------------- Suppliers & purchases ---------------- */

export async function addSupplier(s: Pick<Supplier, 'name' | 'mobile' | 'village'>) {
  const name = s.name.trim()
  if (!name) throw new Error('सप्लायर का नाम डालें')
  if (s.mobile && !/^\d{10}$/.test(s.mobile)) throw new Error('मोबाइल 10 अंक का होना चाहिए')
  const existing = await db.suppliers.where('name').equalsIgnoreCase(name).first()
  if (existing) throw new Error('इस नाम का सप्लायर पहले से है')
  return (await db.suppliers.add({
    uuid: crypto.randomUUID(),
    name: name.slice(0, 100),
    mobile: s.mobile || undefined,
    village: s.village?.trim().slice(0, 100) || undefined,
    balancePaise: 0,
    createdAt: Date.now(),
  })) as number
}

async function postSupplier(
  supplierId: number,
  kind: 'purchase' | 'payment',
  amountPaise: number,
  extra: { method?: 'cash' | 'upi'; purchaseId?: number; note?: string },
) {
  const s = await db.suppliers.get(supplierId)
  if (!s) throw new Error('सप्लायर नहीं मिला')
  const balance = s.balancePaise + (kind === 'purchase' ? amountPaise : -amountPaise)
  await db.suppliers.update(supplierId, { balancePaise: balance })
  await db.supplierLedger.add({
    uuid: crypto.randomUUID(),
    supplierId,
    kind,
    amountPaise,
    balanceAfterPaise: balance,
    ...extra,
    createdAt: Date.now(),
  })
}

export async function paySupplier(supplierId: number, amountPaise: number, method: 'cash' | 'upi') {
  if (amountPaise <= 0) throw new Error('रकम डालें')
  await db.transaction('rw', db.suppliers, db.supplierLedger, async () => {
    const s = await db.suppliers.get(supplierId)
    if (!s) throw new Error('सप्लायर नहीं मिला')
    await postSupplier(supplierId, 'payment', amountPaise, {
      method,
      note: amountPaise > s.balancePaise ? 'एडवांस दिया' : 'पैसे दिए',
    })
  })
}

/**
 * Posts a purchase atomically: stock in, moving-weighted-average cost update, supplier payable.
 * Historic sales keep their own lineCostPaise, so changing cost here never rewrites past profit.
 */
export async function recordPurchase(input: {
  supplierId?: number
  lines: PurchaseLine[]
  cashPaise: number
  upiPaise: number
}) {
  if (input.lines.length === 0) throw new Error('कम से कम एक सामान जोड़ें')
  if (input.lines.some((l) => l.qtyBase <= 0 || l.linePaise <= 0)) throw new Error('मात्रा और रकम दोनों डालें')
  const totalPaise = input.lines.reduce((s, l) => s + l.linePaise, 0)
  const creditPaise = totalPaise - input.cashPaise - input.upiPaise
  if (input.cashPaise < 0 || input.upiPaise < 0 || creditPaise < 0) throw new Error('पैसे की रकम गलत है')
  if (creditPaise > 0 && !input.supplierId) throw new Error('उधार माल के लिए सप्लायर चुनें')

  return db.transaction('rw', [db.purchases, db.products, db.suppliers, db.supplierLedger], async () => {
    for (const l of input.lines) {
      const p = await db.products.get(l.productId)
      if (!p) throw new Error(`${l.name} नहीं मिला`)
      const oldQty = Math.max(0, p.stock)
      const oldValue = (oldQty * p.costPaise) / perUnit(p)
      const newQty = oldQty + l.qtyBase
      const costPaise = Math.round(((oldValue + l.linePaise) * perUnit(p)) / newQty)
      await db.products.update(l.productId, { stock: p.stock + l.qtyBase, costPaise })
    }

    const count = await db.purchases.count()
    const purchaseId = (await db.purchases.add({
      uuid: crypto.randomUUID(),
      purchaseNo: seq('PU', count + 1),
      supplierId: input.supplierId,
      items: input.lines,
      totalPaise,
      cashPaise: input.cashPaise,
      upiPaise: input.upiPaise,
      creditPaise,
      createdAt: Date.now(),
    })) as number

    if (input.supplierId) {
      await postSupplier(input.supplierId, 'purchase', totalPaise, { purchaseId, note: 'माल खरीदा' })
      const paid = input.cashPaise + input.upiPaise
      if (paid > 0) {
        await postSupplier(input.supplierId, 'payment', paid, {
          purchaseId,
          method: input.cashPaise >= input.upiPaise ? 'cash' : 'upi',
          note: 'खरीद के समय दिए',
        })
      }
    }
    return purchaseId
  })
}

/* ---------------- Cash register (galla) ---------------- */

export async function openCashSession(openingPaise: number) {
  if (openingPaise < 0) throw new Error('रकम गलत है')
  const day = todayStart()
  const existing = await db.cashSessions.where('day').equals(day).first()
  if (existing) throw new Error('आज का गल्ला पहले ही खुल चुका है')
  return db.cashSessions.add({ uuid: crypto.randomUUID(), day, openingPaise, openedAt: Date.now() })
}

export async function closeCashSession(id: number, expectedPaise: number, countedPaise: number, note: string) {
  if (countedPaise < 0) throw new Error('गिनी हुई रकम डालें')
  const diff = countedPaise - expectedPaise
  if (diff !== 0 && note.trim().length < 3) throw new Error('फर्क क्यों है, यह लिखना ज़रूरी है')
  await db.transaction('rw', db.cashSessions, async () => {
    const s = await db.cashSessions.get(id)
    if (!s) throw new Error('गल्ला नहीं मिला')
    if (s.closedAt) throw new Error('आज का गल्ला बंद हो चुका है')
    await db.cashSessions.update(id, {
      closedAt: Date.now(),
      expectedPaise,
      countedPaise,
      note: note.trim().slice(0, 300) || undefined,
    })
  })
}
