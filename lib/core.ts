/** Pure rules shared by the phone (instant answer, offline) and the server (final answer). */

export type SellMode = 'weight' | 'volume' | 'packed'
export const unitsPer = (mode: SellMode) => (mode === 'packed' ? 1 : 1000)

export type BillLine = { unitPricePaise: number; qtyBase: number; mode: SellMode; discountPaise?: number; free?: boolean }

export function lineAmount(l: BillLine) {
  if (l.free) return 0
  return Math.max(0, Math.round((l.unitPricePaise * l.qtyBase) / unitsPer(l.mode)) - (l.discountPaise ?? 0))
}

/** total = lines − bill discount, rounded to a full rupee when the shop wants that. */
export function billTotals(lines: BillLine[], billDiscountPaise = 0, roundToRupee = true) {
  const subtotal = lines.reduce((s, l) => s + lineAmount(l), 0)
  const net = Math.max(0, subtotal - Math.max(0, billDiscountPaise))
  const total = roundToRupee ? Math.round(net / 100) * 100 : net
  // A tiny bill must never round down to nothing.
  const safeTotal = net > 0 && total === 0 ? net : total
  return { subtotal, net, roundOff: safeTotal - net, total: safeTotal }
}

/** GST that is already inside a tax-inclusive amount. */
export const taxInside = (paise: number, rateBp: number) => paise - Math.round((paise * 10000) / (10000 + rateBp))

export type CommissionRate = {
  providerId: number
  txnType: string
  minPaise: number
  maxPaise: number | null
  fixedPaise: number
  rateBp: number
  capPaise: number | null
  validFrom: string
  validTo: string | null
}

export function commissionFor(rates: CommissionRate[], providerId: number, txnType: string, paise: number, date: string) {
  const r = rates
    .filter(
      (x) =>
        x.providerId === providerId && x.txnType === txnType && paise >= x.minPaise &&
        (x.maxPaise === null || paise <= x.maxPaise) && x.validFrom <= date && (!x.validTo || x.validTo >= date),
    )
    .sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1))[0]
  if (!r) return null
  const raw = r.fixedPaise + Math.round((paise * r.rateBp) / 10000)
  return r.capPaise === null ? raw : Math.min(raw, r.capPaise)
}

export const JOB_STATUS = {
  received: 'नया काम',
  documents_pending: 'दस्तावेज बाकी',
  prepared: 'आवेदन तैयार',
  submitted: 'आवेदन जमा',
  payment_pending: 'भुगतान बाकी',
  in_progress: 'प्रक्रिया में',
  objection: 'सुधार आवश्यक',
  approved: 'स्वीकृत',
  rejected: 'अस्वीकृत',
  completed: 'पूरा हुआ',
  ready: 'डिलीवरी बाकी',
  delivered: 'ग्राहक को दिया',
  cancelled: 'रद्द',
  refund_pending: 'रिफंड बाकी',
  refunded: 'रिफंड पूरा',
} as const
export type JobStatus = keyof typeof JOB_STATUS
export const JOB_CLOSED: JobStatus[] = ['delivered', 'cancelled', 'refunded']

const open: JobStatus[] = ['documents_pending', 'prepared', 'submitted', 'payment_pending', 'in_progress', 'objection', 'cancelled', 'refund_pending']
/** Allowed next steps; the first one is what the big button offers. */
export const JOB_NEXT: Record<JobStatus, JobStatus[]> = {
  received: ['prepared', 'documents_pending', 'submitted', 'completed', 'delivered', ...open.filter((s) => !['documents_pending', 'prepared', 'submitted'].includes(s))],
  documents_pending: ['prepared', 'submitted', 'cancelled', 'refund_pending'],
  prepared: ['submitted', 'documents_pending', 'payment_pending', 'cancelled', 'refund_pending'],
  payment_pending: ['submitted', 'in_progress', 'prepared', 'cancelled', 'refund_pending'],
  submitted: ['in_progress', 'approved', 'rejected', 'objection', 'completed', 'refund_pending'],
  in_progress: ['approved', 'objection', 'rejected', 'completed', 'payment_pending', 'refund_pending'],
  objection: ['submitted', 'documents_pending', 'rejected', 'cancelled', 'refund_pending'],
  approved: ['ready', 'completed', 'delivered'],
  rejected: ['delivered', 'refund_pending', 'submitted', 'cancelled'],
  completed: ['ready', 'delivered', 'refund_pending'],
  ready: ['delivered', 'refund_pending'],
  delivered: ['refund_pending'],
  cancelled: ['refund_pending'],
  refund_pending: [],
  refunded: [],
}

export type BankStatus = 'pending' | 'success' | 'failed' | 'reversed' | 'disputed' | 'refund_pending' | 'refunded'
export const BANK_NEXT: Record<BankStatus, BankStatus[]> = {
  pending: ['success', 'failed', 'disputed'],
  success: ['reversed', 'disputed'],
  disputed: ['success', 'reversed', 'failed'],
  failed: [],
  reversed: [],
  refund_pending: ['refunded'],
  refunded: [],
}

export const istDate = (d: Date | number) => new Date(+new Date(d) + 330 * 60000).toISOString().slice(0, 10)
export function fiscalYear(date: string) {
  const y = Number(date.slice(0, 4))
  const start = Number(date.slice(5, 7)) >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}
