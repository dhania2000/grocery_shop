import { db, type Customer, type Expense, type Product, type SaleLine, type ServiceJob, type ServiceStatus } from './db'

export type CartLine = SaleLine & { key: string }

function invoiceNo(prefix: string, n: number) {
  return `${prefix}-${String(n).padStart(5, '0')}`
}

/** Posts a sale atomically: sale row, stock deduction, and customer udhar in one transaction. */
export async function completeSale(input: {
  lines: CartLine[]
  cashPaise: number
  upiPaise: number
  customerId?: number
}) {
  const totalPaise = input.lines.reduce((s, l) => s + l.linePaise, 0)
  const creditPaise = totalPaise - input.cashPaise - input.upiPaise
  if (input.lines.length === 0) throw new Error('बिल खाली है')
  if (input.cashPaise < 0 || input.upiPaise < 0 || creditPaise < 0) throw new Error('पैसे की रकम गलत है')
  if (creditPaise > 0 && !input.customerId) throw new Error('उधार के लिए ग्राहक चुनें')

  return db.transaction('rw', db.sales, db.products, db.customers, db.ledger, async () => {
    const needed = new Map<number, number>()
    for (const l of input.lines) if (l.productId) needed.set(l.productId, (needed.get(l.productId) ?? 0) + l.qtyBase)
    for (const [id, qty] of needed) {
      const p = await db.products.get(id)
      if (p && p.stock < qty) throw new Error(`${p.nameHi} का स्टॉक कम है — पहले माल चढ़ाएँ`)
    }
    const count = await db.sales.count()
    const known = input.lines.filter((l) => l.lineCostPaise !== null)
    const saleId = await db.sales.add({
      uuid: crypto.randomUUID(),
      invoiceNo: invoiceNo('AD', count + 1),
      items: input.lines.map(({ key: _key, ...l }) => l),
      totalPaise,
      costPaise: known.reduce((s, l) => s + (l.lineCostPaise ?? 0), 0),
      hasUnverifiedCost: known.length !== input.lines.length,
      cashPaise: input.cashPaise,
      upiPaise: input.upiPaise,
      creditPaise,
      customerId: input.customerId,
      createdAt: Date.now(),
      synced: 0,
    })

    for (const l of input.lines) {
      if (!l.productId) continue
      const p = await db.products.get(l.productId)
      if (!p) continue
      await db.products.update(l.productId, { stock: p.stock - l.qtyBase, soldCount: p.soldCount + 1 })
    }

    if (creditPaise > 0 && input.customerId) {
      await postLedger(input.customerId, 'credit', creditPaise, 'सामान का उधार', undefined, saleId as number)
    }
    return saleId as number
  })
}

async function postLedger(
  customerId: number,
  kind: 'credit' | 'payment',
  amountPaise: number,
  note?: string,
  method?: 'cash' | 'upi',
  saleId?: number,
) {
  const c = await db.customers.get(customerId)
  if (!c) throw new Error('ग्राहक नहीं मिला')
  const balance = c.balancePaise + (kind === 'credit' ? amountPaise : -amountPaise)
  await db.customers.update(customerId, { balancePaise: balance })
  await db.ledger.add({
    uuid: crypto.randomUUID(),
    customerId,
    kind,
    amountPaise,
    balanceAfterPaise: balance,
    method,
    note,
    saleId,
    createdAt: Date.now(),
  })
}

export async function addCredit(customerId: number, amountPaise: number, note?: string) {
  if (amountPaise <= 0) throw new Error('रकम डालें')
  await db.transaction('rw', db.customers, db.ledger, () => postLedger(customerId, 'credit', amountPaise, note))
}

export async function receivePayment(customerId: number, amountPaise: number, method: 'cash' | 'upi') {
  if (amountPaise <= 0) throw new Error('रकम डालें')
  await db.transaction('rw', db.customers, db.ledger, () =>
    postLedger(customerId, 'payment', amountPaise, 'पैसे वापस मिले', method),
  )
}

export async function addCustomer(c: Pick<Customer, 'name' | 'mobile' | 'village' | 'type'>) {
  const name = c.name.trim()
  if (!name) throw new Error('नाम डालें')
  if (c.mobile && !/^[6-9]\d{9}$/.test(c.mobile)) throw new Error('मोबाइल नंबर 10 अंक का होना चाहिए')
  return (await db.customers.add({
    uuid: crypto.randomUUID(),
    name: name.slice(0, 100),
    mobile: c.mobile || undefined,
    village: c.village?.trim().slice(0, 80) || undefined,
    type: c.type,
    balancePaise: 0,
    creditLimitPaise: 200000,
    createdAt: Date.now(),
  })) as number
}

export async function addProduct(
  p: Pick<Product, 'nameHi' | 'nameEn' | 'category' | 'mode' | 'pricePaise' | 'costPaise' | 'stock' | 'minStock'> & {
    image?: string
  },
) {
  const nameHi = p.nameHi.trim()
  if (!nameHi) throw new Error('सामान का नाम डालें')
  if (p.pricePaise <= 0) throw new Error('बेचने का भाव डालें')
  return db.products.add({
    uuid: crypto.randomUUID(),
    nameHi: nameHi.slice(0, 100),
    nameEn: p.nameEn.trim().slice(0, 100),
    image: p.image,
    category: p.category,
    mode: p.mode,
    pricePaise: p.pricePaise,
    costPaise: Math.max(0, p.costPaise),
    stock: Math.max(0, p.stock),
    minStock: Math.max(0, p.minStock),
    favorite: false,
    aliases: [nameHi, p.nameEn.trim().toLowerCase()].filter(Boolean),
    soldCount: 0,
    createdAt: Date.now(),
  })
}

export async function addStock(productId: number, qtyBase: number) {
  if (qtyBase <= 0) throw new Error('मात्रा डालें')
  await db.transaction('rw', db.products, async () => {
    const p = await db.products.get(productId)
    if (!p) throw new Error('सामान नहीं मिला')
    await db.products.update(productId, { stock: p.stock + qtyBase })
  })
}

export async function addExpense(e: Pick<Expense, 'category' | 'amountPaise' | 'method' | 'personal' | 'note'>) {
  if (e.amountPaise <= 0) throw new Error('रकम डालें')
  return db.expenses.add({ ...e, uuid: crypto.randomUUID(), createdAt: Date.now() })
}

export async function addServiceJob(
  j: Pick<ServiceJob, 'service' | 'applicant' | 'mobile' | 'govtFeePaise' | 'chargePaise' | 'paidPaise'>,
) {
  if (!j.applicant.trim()) throw new Error('आवेदक का नाम डालें')
  const count = await db.services.count()
  const now = Date.now()
  return db.services.add({
    ...j,
    applicant: j.applicant.trim().slice(0, 100),
    uuid: crypto.randomUUID(),
    jobNo: invoiceNo('JB', count + 1),
    status: 'received',
    createdAt: now,
    updatedAt: now,
  })
}

export async function setServiceStatus(id: number, status: ServiceStatus) {
  await db.services.update(id, { status, updatedAt: Date.now() })
}
