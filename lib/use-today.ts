'use client'

import { useLiveQuery } from 'dexie-react-hooks'
import { istDate, JOB_CLOSED } from './core'
import { db } from './db'
import { getRef } from './sync'

/** Today at a glance. Counts come from this phone; profit is what the server's books say. */
export function useTodaySummary() {
  return useLiveQuery(async () => {
    const day = istDate(Date.now())
    const since = Date.parse(`${day}T00:00:00+05:30`)
    const today = <T,>(t: { where: (k: string) => any }) => t.where('createdAt').aboveOrEqual(since).toArray() as Promise<T[]>
    const [sales, expenses, ledger, customers, products, suppliers, bank, jobs, box, sessions, ref, purchases] = await Promise.all([
      today<import('./db').Sale>(db.sales as any), today<import('./db').Expense>(db.expenses as any), today<import('./db').LedgerEntry>(db.ledger as any), db.customers.toArray(), db.products.toArray(), db.suppliers.toArray(), db.bankTxns.toArray(), db.services.toArray(), db.outbox.where('state').equals('pending').toArray(), db.cashSessions.toArray(), getRef(), today<import('./db').Purchase>(db.purchases as any),
    ])
    const sum = <T,>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0)
    const live = sales.filter((s) => s.status !== 'voided')
    const session = sessions.find((s) => s.day === day) ?? null
    return {
      bills: live.length, salesPaise: sum(live, (s) => s.totalPaise), cashPaise: sum(live, (s) => s.cashPaise), upiPaise: sum(live, (s) => s.upiPaise), creditPaise: sum(live, (s) => s.creditPaise),
      collectedPaise: sum(ledger.filter((l) => l.txnType === 'payment'), (l) => l.amountPaise), quickCreditPaise: sum(ledger.filter((l) => l.txnType === 'quick_credit'), (l) => l.amountPaise),
      expensePaise: sum(expenses.filter((e) => e.kind === 'business'), (e) => e.amountPaise), personalPaise: sum(expenses.filter((e) => e.kind === 'personal'), (e) => e.amountPaise), purchasePaise: sum(purchases, (p) => p.totalPaise),
      serviceIncomePaise: sum(jobs.filter((j) => j.createdAt >= since && !['cancelled', 'refunded'].includes(j.status)), (j) => j.chargePaise + j.otherPaise),
      outstandingPaise: sum(customers, (c) => Math.max(0, c.balancePaise)), supplierDuePaise: sum(suppliers, (s) => Math.max(0, s.balancePaise)),
      lowStock: products.filter((p) => p.active && p.minStock > 0 && p.stock <= p.minStock).length, expired: products.filter((p) => p.expiredQty > 0).length,
      pendingJobs: jobs.filter((j) => !JOB_CLOSED.includes(j.status)).length, stuckBank: bank.filter((t) => ['pending', 'disputed', 'refund_pending'].includes(t.status)).length,
      settlePaise: sum(bank.filter((t) => t.status === 'success' && ['aeps_withdrawal', 'micro_atm'].includes(t.type)), (t) => t.principalPaise - t.settledPaise),
      /** A day whose drawer nobody has closed yet: today's, or an earlier one that was forgotten. */
      openDay: sessions.find((x) => !x.closedAt)?.day ?? null,
      session, sessionOpen: !!session && !session.closedAt,
      cashNowPaise: ref?.cashNowPaise == null ? null : ref.cashNowPaise + sum(box, (o) => o.cash),
      profit: ref?.profit?.day === day ? ref.profit : null, unsent: box.length, unread: ref?.notifications.filter((n) => !n.isRead).length ?? 0, reviews: ref?.reviews.length ?? 0,
    }
  }, [])
}
