import Dexie, { type EntityTable } from 'dexie'
import type { Attrs, Group } from './library'
import type { Pull } from './server/pull'
import { BANK_NEXT, JOB_STATUS, type BankStatus, type JobStatus } from './core'

/**
 * On-device copy of the shop's books plus the queue of work not yet sent to the server.
 * Money = integer paise. Stock = base units (g / ml / pc). uuid is the key everywhere.
 */
export type Mode = 'weight' | 'volume' | 'packed'
export type Product = {
  uuid: string; nameHi: string; nameEn: string; image?: string; category: string; subcategory?: string; mode: Mode
  pricePaise: number; offerPaise?: number; offerUntil?: number | null; costPaise: number; mrpPaise?: number | null; wholesalePaise?: number | null
  stock: number; expiredQty: number; nextExpiry?: string | null; minStock: number; reorderQty: number; favorite: boolean; active: boolean; aliases: string[]; soldCount: number
  brand?: string; description?: string; packLabel?: string; packQty?: number | null; trackExpiry: boolean; taxConfigId?: number | null; hsn?: string; supplierUuid?: string | null; createdAt: number
  /** Its type in the library (or the parent itself). Empty = not placed yet. netQty = what one packet holds, in netUnit. */
  groupUuid?: string | null; masterUuid?: string | null; netQty?: number | null; netUnit?: string | null; attrs?: Attrs
  /** Names of its type and parent, added when the list is read (never stored), so that search and voice know the family. */
  family?: string[]; parentUuid?: string; familyPhoto?: string
  /** Taken off the selling screen by the owner. Everywhere else it is as before. */
  offBill?: boolean
}
export type Customer = {
  uuid: string; name: string; nickname?: string; mobile?: string; village?: string; address?: string; type: 'udhar' | 'monthly'; photo?: string; notes?: string
  balancePaise: number; tempPaise: number; monthlyPaise: number; creditLimitPaise: number; billingDay?: number | null; paymentCycle?: string; reminder: boolean; consent: boolean; prices: Record<string, number>; createdAt: number
}
export type LedgerEntry = {
  uuid: string; customerUuid: string; kind: 'credit' | 'payment'; txnType: string; khata: 'temporary' | 'monthly'; amountPaise: number; openPaise: number; balanceAfterPaise: number
  method?: string; note?: string; dueDate?: string | null; saleUuid?: string | null; by?: string; createdAt: number
  /** Written by mistake and taken back. */
  undone?: boolean
}
export type SaleLine = { productUuid?: string | null; name: string; qtyBase: number; qtyLabel: string; unitPricePaise: number; linePaise: number; discountPaise: number; free: boolean; returnedQty: number; lineCostPaise: number | null }
export type Sale = {
  uuid: string; invoiceNo: string | null; items: SaleLine[]; totalPaise: number; discountPaise: number; roundPaise: number; taxPaise: number; costPaise: number; hasUnverifiedCost: boolean; cashPaise: number; upiPaise: number; creditPaise: number
  cashReceivedPaise?: number | null; status: string; conflict: boolean; note?: string; by?: string; customerUuid?: string | null; createdAt: number
}
export type Expense = { uuid: string; category: string; amountPaise: number; method: string; personal: boolean; kind: 'business' | 'personal' | 'capital'; vendor?: string; note?: string; recurrence?: string; nextDue?: string | null; createdAt: number }
export type JobDoc = { name: string; received: boolean; attachmentId?: number | null }
export type ServiceJob = {
  uuid: string; jobNo: string | null; serviceId: number; service: string; applicant: string; mobile?: string; customerUuid?: string | null; applicationNo?: string; govtFeePaise: number; portalPaise: number; chargePaise: number; otherPaise: number; totalPaise: number
  paidPaise: number; khataPaise: number; feePaidPaise: number; refundedPaise: number; status: JobStatus; urgent: boolean; expectedDate?: string | null; followupDate?: string | null; assignedTo?: number | null; assignedName?: string; note?: string; documents: JobDoc[]; createdAt: number; updatedAt: number
}
export type BankTxnType = 'aeps_withdrawal' | 'micro_atm' | 'aeps_balance' | 'aeps_deposit' | 'money_transfer' | 'recharge' | 'bill_payment' | 'other'
/** What the operator did on the provider's own portal, written down by hand. Never provider-verified. */
export type BankTxn = {
  uuid: string; txnNo: string | null; type: BankTxnType; providerId: number; provider: string; customerUuid?: string | null; customerName?: string; mobile?: string; refLast4?: string; rrn?: string; principalPaise: number; chargePaise: number
  expectedCommissionPaise: number; actualCommissionPaise: number | null; settledPaise: number; settleStatus: string; paidVia: string; status: BankStatus; note?: string; createdAt: number; updatedAt: number
}
export type Supplier = { uuid: string; name: string; contact?: string; mobile?: string; village?: string; gstin?: string; termsDays: number; balancePaise: number; notes?: string; createdAt: number }
export type SupplierEntry = { uuid: string; supplierUuid: string; kind: 'purchase' | 'payment'; amountPaise: number; balanceAfterPaise: number; method?: string; note?: string; undone?: boolean; createdAt: number }
export type PurchaseLine = { productUuid: string; name: string; qtyBase: number; qtyLabel: string; linePaise: number }
export type Purchase = { uuid: string; purchaseNo: string | null; supplierUuid?: string | null; invoiceNo?: string; items: PurchaseLine[]; totalPaise: number; paidPaise: number; freightPaise: number; discountPaise: number; dueDate?: string | null; attachmentId?: number | null; createdAt: number }
export type CashSession = { uuid: string; day: string; openingPaise: number; openedAt: number; closedAt?: number | null; expectedPaise?: number | null; countedPaise?: number | null; differencePaise?: number | null; note?: string }

export type Outbox = { seq?: number; id: string; user: number; type: string; payload: unknown; at: number; cash: number; state: 'pending' | 'failed'; error?: string }
export type HeldCart = { id: string; label: string; at: number; data: unknown }
export type Ref = Pull['ref']

class ShopDB extends Dexie {
  products!: EntityTable<Product, 'uuid'>
  customers!: EntityTable<Customer, 'uuid'>
  ledger!: EntityTable<LedgerEntry, 'uuid'>
  sales!: EntityTable<Sale, 'uuid'>
  expenses!: EntityTable<Expense, 'uuid'>
  services!: EntityTable<ServiceJob, 'uuid'>
  bankTxns!: EntityTable<BankTxn, 'uuid'>
  suppliers!: EntityTable<Supplier, 'uuid'>
  supplierLedger!: EntityTable<SupplierEntry, 'uuid'>
  purchases!: EntityTable<Purchase, 'uuid'>
  cashSessions!: EntityTable<CashSession, 'uuid'>
  groups!: EntityTable<Group, 'uuid'>
  meta!: EntityTable<{ key: string; value: unknown }, 'key'>
  outbox!: EntityTable<Outbox, 'seq'>
  carts!: EntityTable<HeldCart, 'id'>

  constructor() {
    // The first version of the app kept its books in "apni-dukaan"; that data is left untouched for the one-time import.
    super('apni-dukaan-2')
    this.version(1).stores({
      products: 'uuid', customers: 'uuid', ledger: 'uuid, customerUuid, createdAt', sales: 'uuid, createdAt, customerUuid', expenses: 'uuid, createdAt', services: 'uuid, status, createdAt', bankTxns: 'uuid, status, createdAt',
      suppliers: 'uuid', supplierLedger: 'uuid, supplierUuid, createdAt', purchases: 'uuid, supplierUuid, createdAt', cashSessions: 'uuid, day', meta: 'key', outbox: '++seq, &id, state', carts: 'id, at',
    })
    this.version(2).stores({ groups: 'uuid' })
  }
}
export const db = new ShopDB()

/** Tables that are a copy of the server and are replaced on every pull. */
export const MIRROR = ['products', 'customers', 'ledger', 'sales', 'expenses', 'services', 'bankTxns', 'suppliers', 'supplierLedger', 'purchases', 'cashSessions', 'groups'] as const

/** cash: which way the principal moves through the galla. out = shop gives cash, in = customer gives cash. */
export const BANK_TYPES: Record<BankTxnType, { label: string; cash: 'out' | 'in' | 'none'; providers: string[] }> = {
  aeps_withdrawal: { label: 'पैसे निकालना (AEPS)', cash: 'out', providers: ['aeps'] },
  micro_atm: { label: 'कार्ड से निकालना', cash: 'out', providers: ['micro_atm', 'aeps'] },
  aeps_deposit: { label: 'पैसे जमा', cash: 'in', providers: ['aeps', 'dmt', 'csc_wallet'] },
  money_transfer: { label: 'पैसे भेजना', cash: 'in', providers: ['dmt', 'emitra_wallet', 'csc_wallet'] },
  recharge: { label: 'रिचार्ज', cash: 'in', providers: ['recharge', 'emitra_wallet', 'csc_wallet'] },
  bill_payment: { label: 'बिल भरना', cash: 'in', providers: ['bill_pay', 'emitra_wallet', 'csc_wallet'] },
  aeps_balance: { label: 'बैलेंस देखना', cash: 'none', providers: ['aeps'] },
  other: { label: 'दूसरा काम', cash: 'in', providers: [] },
}
export const BANK_STATUS: Record<BankStatus, string> = { pending: 'रुका हुआ', success: 'हो गया', failed: 'फेल', reversed: 'वापस हुआ', disputed: 'शिकायत', refund_pending: 'ग्राहक को लौटाना है', refunded: 'लौटा दिया' }
export { BANK_NEXT, JOB_STATUS }
