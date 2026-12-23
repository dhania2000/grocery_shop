import Dexie, { type EntityTable } from 'dexie'

/**
 * On-device (offline) store. Field names mirror database/apni_dukaan.sql so records
 * can later be synced to the MySQL server using each row's `uuid`.
 * Money = integer paise. Stock = base units (g / ml / pc).
 */
export type Product = {
  id?: number
  uuid: string
  nameHi: string
  nameEn: string
  image?: string
  category: string
  mode: 'weight' | 'volume' | 'packed'
  pricePaise: number
  costPaise: number
  stock: number
  minStock: number
  favorite: boolean
  aliases: string[]
  soldCount: number
  createdAt: number
}

export type Customer = {
  id?: number
  uuid: string
  name: string
  mobile?: string
  village?: string
  type: 'udhar' | 'monthly'
  balancePaise: number
  creditLimitPaise: number
  createdAt: number
}

export type LedgerEntry = {
  id?: number
  uuid: string
  customerId: number
  kind: 'credit' | 'payment'
  amountPaise: number
  balanceAfterPaise: number
  method?: 'cash' | 'upi'
  note?: string
  saleId?: number
  createdAt: number
}

export type SaleLine = {
  productId?: number
  name: string
  qtyBase: number
  qtyLabel: string
  unitPricePaise: number
  linePaise: number
  lineCostPaise: number | null
}

export type Sale = {
  id?: number
  uuid: string
  invoiceNo: string
  items: SaleLine[]
  totalPaise: number
  costPaise: number
  hasUnverifiedCost: boolean
  cashPaise: number
  upiPaise: number
  creditPaise: number
  customerId?: number
  createdAt: number
  synced: 0 | 1
}

export type Expense = {
  id?: number
  uuid: string
  category: string
  amountPaise: number
  method: 'cash' | 'upi'
  personal: boolean
  note?: string
  createdAt: number
}

export type ServiceStatus = 'received' | 'in_progress' | 'submitted' | 'ready' | 'delivered'

export type ServiceJob = {
  id?: number
  uuid: string
  jobNo: string
  service: string
  applicant: string
  mobile?: string
  govtFeePaise: number
  chargePaise: number
  paidPaise: number
  status: ServiceStatus
  createdAt: number
  updatedAt: number
}

export type BankTxnType = 'aeps_withdraw' | 'deposit' | 'transfer' | 'recharge' | 'bill' | 'balance'
export type BankTxnStatus = 'pending' | 'success' | 'failed' | 'reversed'

/**
 * Banking-correspondent record (AEPS, money transfer, recharge…). The app only records what the
 * operator did on the provider portal — status is always "manually recorded", never provider-verified.
 * Principal is never revenue: only the customer charge and a *confirmed* commission are income.
 */
export type BankTxn = {
  id?: number
  uuid: string
  txnNo: string
  type: BankTxnType
  provider: string
  customerName?: string
  refLast4?: string
  principalPaise: number
  chargePaise: number
  expectedCommissionPaise: number
  actualCommissionPaise: number | null
  status: BankTxnStatus
  settled: boolean
  createdAt: number
  updatedAt: number
}

export type Supplier = {
  id?: number
  uuid: string
  name: string
  mobile?: string
  village?: string
  balancePaise: number
  createdAt: number
}

export type SupplierEntry = {
  id?: number
  uuid: string
  supplierId: number
  kind: 'purchase' | 'payment'
  amountPaise: number
  balanceAfterPaise: number
  method?: 'cash' | 'upi'
  purchaseId?: number
  note?: string
  createdAt: number
}

export type PurchaseLine = { productId: number; name: string; qtyBase: number; qtyLabel: string; linePaise: number }

export type Purchase = {
  id?: number
  uuid: string
  purchaseNo: string
  supplierId?: number
  items: PurchaseLine[]
  totalPaise: number
  cashPaise: number
  upiPaise: number
  creditPaise: number
  createdAt: number
}

export type CashSession = {
  id?: number
  uuid: string
  day: number
  openingPaise: number
  openedAt: number
  closedAt?: number
  expectedPaise?: number
  countedPaise?: number
  note?: string
}

class ShopDB extends Dexie {
  products!: EntityTable<Product, 'id'>
  customers!: EntityTable<Customer, 'id'>
  ledger!: EntityTable<LedgerEntry, 'id'>
  sales!: EntityTable<Sale, 'id'>
  expenses!: EntityTable<Expense, 'id'>
  services!: EntityTable<ServiceJob, 'id'>
  bankTxns!: EntityTable<BankTxn, 'id'>
  suppliers!: EntityTable<Supplier, 'id'>
  supplierLedger!: EntityTable<SupplierEntry, 'id'>
  purchases!: EntityTable<Purchase, 'id'>
  cashSessions!: EntityTable<CashSession, 'id'>

  constructor() {
    super('apni-dukaan')
    this.version(1).stores({
      products: '++id, &uuid, category, favorite, soldCount',
      customers: '++id, &uuid, name, type, balancePaise',
      ledger: '++id, &uuid, customerId, createdAt',
      sales: '++id, &uuid, createdAt, customerId, synced',
      expenses: '++id, &uuid, createdAt',
      services: '++id, &uuid, status, createdAt',
    })
    this.version(2).stores({
      bankTxns: '++id, &uuid, status, settled, createdAt',
      suppliers: '++id, &uuid, name',
      supplierLedger: '++id, &uuid, supplierId, createdAt',
      purchases: '++id, &uuid, supplierId, createdAt',
      cashSessions: '++id, &uuid, &day',
    })
    this.on('populate', (tx) => {
      const now = Date.now()
      const p = (
        nameHi: string,
        nameEn: string,
        image: string,
        category: string,
        mode: Product['mode'],
        price: number,
        cost: number,
        stock: number,
        minStock: number,
        aliases: string[],
      ): Product => ({
        uuid: crypto.randomUUID(),
        nameHi,
        nameEn,
        image: `/products/${image}.png`,
        category,
        mode,
        pricePaise: price * 100,
        costPaise: cost * 100,
        stock,
        minStock,
        favorite: true,
        aliases,
        soldCount: 0,
        createdAt: now,
      })
      tx.table('products').bulkAdd([
        p('आटा', 'Atta', 'atta', 'आटा और अनाज', 'weight', 38, 32, 50000, 10000, ['आटा', 'aata', 'atta', 'गेहूं']),
        p('चीनी', 'Sugar', 'cheeni', 'चीनी और गुड़', 'weight', 45, 40, 30000, 10000, ['चीनी', 'शक्कर', 'cheeni', 'sugar']),
        p('चावल', 'Rice', 'chawal', 'चावल', 'weight', 60, 48, 25000, 10000, ['चावल', 'chawal', 'rice']),
        p('तूर दाल', 'Toor Dal', 'dal', 'दालें', 'weight', 140, 120, 10000, 5000, ['दाल', 'तूर', 'अरहर', 'dal']),
        p('सरसों तेल', 'Mustard Oil', 'tel', 'तेल और घी', 'volume', 170, 150, 15000, 5000, ['तेल', 'सरसों', 'tel', 'oil']),
        p('बिस्कुट', 'Biscuit', 'biscuit', 'बिस्कुट', 'packed', 10, 8.5, 48, 20, ['बिस्कुट', 'biscuit']),
        p('चाय पत्ती', 'Tea', 'chai', 'चाय और कॉफी', 'packed', 60, 52, 20, 10, ['चाय', 'पत्ती', 'chai', 'tea']),
        p('साबुन', 'Soap', 'sabun', 'साबुन', 'packed', 35, 30, 36, 12, ['साबुन', 'sabun', 'soap']),
        p('नमक', 'Salt', 'namak', 'नमक', 'packed', 28, 22, 25, 10, ['नमक', 'namak', 'salt']),
        p('दूध', 'Milk', 'doodh', 'दूध और डेयरी', 'packed', 33, 29, 20, 10, ['दूध', 'doodh', 'milk']),
      ])
    })
  }
}

export const db = new ShopDB()

export const CATEGORIES = [
  'आटा और अनाज', 'चावल', 'दालें', 'चीनी और गुड़', 'नमक', 'मसाले', 'तेल और घी', 'दूध और डेयरी',
  'बिस्कुट', 'नमकीन', 'चॉकलेट और टॉफी', 'चाय और कॉफी', 'कोल्ड ड्रिंक', 'साबुन', 'शैम्पू',
  'डिटर्जेंट', 'घरेलू सफाई', 'व्यक्तिगत देखभाल', 'स्टेशनरी', 'पूजा सामग्री', 'अन्य सामान',
]

export const EXPENSE_CATEGORIES = [
  { name: 'बिजली बिल', personal: false },
  { name: 'दुकान किराया', personal: false },
  { name: 'कर्मचारी वेतन', personal: false },
  { name: 'इंटरनेट', personal: false },
  { name: 'प्रिंटर स्याही / कागज़', personal: false },
  { name: 'गाड़ी भाड़ा', personal: false },
  { name: 'चाय-पानी', personal: false },
  { name: 'मरम्मत', personal: false },
  { name: 'घर का खर्च', personal: true },
  { name: 'अन्य खर्च', personal: false },
]

export const SERVICES = [
  { name: 'जाति प्रमाण पत्र', govt: 0, charge: 70 },
  { name: 'मूल निवास प्रमाण पत्र', govt: 0, charge: 70 },
  { name: 'आय प्रमाण पत्र', govt: 0, charge: 70 },
  { name: 'बिजली बिल जमा', govt: 0, charge: 10 },
  { name: 'वृद्धावस्था पेंशन', govt: 0, charge: 50 },
  { name: 'आयुष्मान कार्ड', govt: 0, charge: 30 },
  { name: 'पैन कार्ड आवेदन', govt: 107, charge: 50 },
  { name: 'भर्ती फॉर्म', govt: 0, charge: 50 },
  { name: 'फोटोकॉपी / प्रिंट', govt: 0, charge: 10 },
]

/** cash: which way the principal moves through the galla. out = shop gives cash, in = customer gives cash. */
export const BANK_TYPES: Record<BankTxnType, { label: string; cash: 'out' | 'in' | 'none' }> = {
  aeps_withdraw: { label: 'पैसे निकालना (AEPS)', cash: 'out' },
  deposit: { label: 'पैसे जमा', cash: 'in' },
  transfer: { label: 'पैसे भेजना', cash: 'in' },
  recharge: { label: 'रिचार्ज', cash: 'in' },
  bill: { label: 'बिल भरना', cash: 'in' },
  balance: { label: 'बैलेंस देखना', cash: 'none' },
}

export const BANK_STATUS: Record<BankTxnStatus, string> = {
  pending: 'रुका हुआ',
  success: 'हो गया',
  failed: 'फेल',
  reversed: 'वापस हुआ',
}

export const SERVICE_STATUS: Record<ServiceStatus, string> = {
  received: 'काम मिला',
  in_progress: 'काम चालू',
  submitted: 'जमा हो गया',
  ready: 'तैयार है',
  delivered: 'दे दिया',
}
