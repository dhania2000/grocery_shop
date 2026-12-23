import { istDate } from './core'
import type { Customer, LedgerEntry, Product, Sale } from './db'
import { dateHi, qtyLabel, rupees } from './money'

/** 30 days back from today, at the start of that day in India. */
export const monthAgo = (now = Date.now()) => +new Date(`${istDate(now)}T00:00:00+05:30`) - 30 * 86400000

/** Words the shopkeeper typed for a quick entry, without any money in them. */
const noMoney = (s: string) => s.replace(/(₹|rs\.?|रु\.?)\s*[\d,.]+/gi, ' ').replace(/[\d,.]+\s*(रुपये|रुपए|रुपया|रूपये|रु\.?|rs\.?|rupees?|₹|\/-)/gi, ' ').replace(/\s+/g, ' ').replace(/ (?=,)/g, '').trim()

/**
 * What a customer took on credit in the last 30 days, day by day, what was paid in those days, and what is due now. Never the rate or price of an item.
 * Cancelled bills and goods that came back are left out. '' = nothing taken, nothing paid and nothing due.
 */
export function udharMessage(c: Customer, shop: string, data: { sales: Sale[]; ledger: LedgerEntry[]; modes: Map<string, Product['mode']> }, now = Date.now()) {
  const from = monthAgo(now)
  const rows: { at: number; what: string }[] = []
  const seen = new Set<string>()
  for (const s of data.sales) {
    if (s.customerUuid !== c.uuid) continue
    seen.add(s.uuid)
    if (s.creditPaise <= 0 || s.status === 'voided' || s.createdAt < from) continue
    for (const i of s.items) {
      const left = i.qtyBase - i.returnedQty
      if (left <= 0) continue
      const mode = i.productUuid ? data.modes.get(i.productUuid) : 'packed'
      rows.push({ at: s.createdAt, what: `${i.name} ${left === i.qtyBase ? i.qtyLabel : mode ? qtyLabel({ mode }, left) : `${i.qtyLabel} (कुछ वापस)`}` })
    }
  }
  const undone = new Set(data.ledger.flatMap((l) => (l.txnType === 'reversal' && l.saleUuid ? [l.saleUuid] : [])))
  for (const l of data.ledger) {
    if (l.customerUuid !== c.uuid || l.undone || l.kind !== 'credit' || l.createdAt < from) continue
    if (l.txnType === 'quick_credit') rows.push({ at: l.createdAt, what: noMoney(l.note ?? '') || 'उधार सामान' })
    // The bill itself is not on this phone (made by someone else, or a very busy shop): say so instead of leaving the day out.
    else if (l.txnType === 'credit_sale' && !(l.saleUuid && (seen.has(l.saleUuid) || undone.has(l.saleUuid)))) rows.push({ at: l.createdAt, what: 'उधार सामान (बिल दुकान पर देखें)' })
  }
  const paid = data.ledger.reduce((n, l) => n + (l.customerUuid === c.uuid && l.txnType === 'payment' && !l.undone && l.createdAt >= from ? l.amountPaise : 0), 0)
  if (!rows.length && !paid && !c.balancePaise) return ''
  const days = new Map<string, string[]>()
  for (const r of rows.sort((a, b) => a.at - b.at)) { const d = istDate(r.at); days.set(d, [...(days.get(d) ?? []), r.what]) }
  return [
    `नमस्ते ${c.name} जी,`,
    rows.length ? `*${shop}* से पिछले 30 दिन में आपने उधार पर यह सामान लिया:` : `*${shop}* पर आपके खाते का हिसाब:`,
    ...[...days].map(([d, l]) => `\n*${dateHi(d)}*\n${l.map((x) => `• ${x}`).join('\n')}`),
    `\nपिछले 30 दिन में जमा किए: *${rupees(paid)}*`,
    c.balancePaise < 0 ? `आपका जमा पैसा: *${rupees(-c.balancePaise)}*` : `कुल बाकी उधार: *${rupees(c.balancePaise)}*`,
    '\nधन्यवाद!',
  ].join('\n')
}
