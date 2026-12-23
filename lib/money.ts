import type { Product } from './db'

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 })

/** Paise (integer) → "₹1,234.50" */
export function rupees(paise: number) {
  const sign = paise < 0 ? '-' : ''
  return `${sign}₹${inr.format(Math.abs(paise) / 100)}`
}

/** A selling price that leaves this much percent over the cost, in steps people pay: 50 paise, or whole rupees from ₹10 up. */
export function marginPrice(costPaise: number, percent: number) {
  const p = costPaise * (1 + percent / 100)
  const step = p >= 1000 ? 100 : 50
  return costPaise > 0 ? Math.ceil((p - 0.001) / step) * step : 0
}
export function toPaise(rupeeInput: string | number) {
  const n = typeof rupeeInput === 'number' ? rupeeInput : Number.parseFloat(rupeeInput)
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 100)
}

/** Base units per 1 priced unit: 1 kg = 1000 g, 1 L = 1000 ml, packed = 1 */
export function perUnit(p: Pick<Product, 'mode'>) {
  return p.mode === 'packed' ? 1 : 1000
}

export function unitLabel(p: Pick<Product, 'mode'>) {
  if (p.mode === 'weight') return 'किलो'
  if (p.mode === 'volume') return 'लीटर'
  return 'पीस'
}

export function qtyLabel(p: Pick<Product, 'mode'>, qtyBase: number) {
  if (p.mode === 'weight') return Math.abs(qtyBase) >= 1000 ? `${trim(qtyBase / 1000)} किलो` : `${trim(qtyBase)} ग्राम`
  if (p.mode === 'volume') return Math.abs(qtyBase) >= 1000 ? `${trim(qtyBase / 1000)} लीटर` : `${trim(qtyBase)} मिली`
  return `${trim(qtyBase)} पीस`
}

function trim(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, '')
}

/** Integer-safe line total: price per unit × qty in base units. */
export function lineTotal(pricePaise: number, qtyBase: number, mode: Product['mode']) {
  return Math.round((pricePaise * qtyBase) / perUnit({ mode }))
}

/** ₹ amount → quantity in base units, rounded to the weighing precision (default 5 g / 5 ml). */
export function qtyForAmount(amountPaise: number, pricePaise: number, mode: Product['mode'], precision = 5) {
  if (pricePaise <= 0) return 0
  const raw = (amountPaise * perUnit({ mode })) / pricePaise
  if (mode === 'packed') return Math.max(1, Math.floor(raw))
  return Math.max(precision, Math.round(raw / precision) * precision)
}

export function todayStart() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function timeHi(ts: number) {
  return new Date(ts).toLocaleString('hi-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export const priceUnit = (p: Pick<Product, 'mode'>) => (p.mode === 'packed' ? 'पीस' : p.mode === 'volume' ? 'लीटर' : 'किलो')
export const dateHi = (d: string | number | null | undefined) => (d ? new Date(typeof d === 'string' ? `${d.slice(0, 10)}T12:00:00+05:30` : d).toLocaleDateString('hi-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }) : '')
export const fromPaise = (p?: number | null) => (p ? String(p / 100) : '')
