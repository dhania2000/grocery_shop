'use client'

import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { bankCash } from './finance'
import { todayStart } from './money'

export function useTodaySummary() {
  return useLiveQuery(async () => {
    const since = todayStart()
    const [sales, expenses, services, ledger, customers, products, bank, purchases, supplierLedger, suppliers, session, allBank] =
      await Promise.all([
        db.sales.where('createdAt').aboveOrEqual(since).toArray(),
        db.expenses.where('createdAt').aboveOrEqual(since).toArray(),
        db.services.where('createdAt').aboveOrEqual(since).toArray(),
        db.ledger.where('createdAt').aboveOrEqual(since).toArray(),
        db.customers.toArray(),
        db.products.toArray(),
        db.bankTxns.where('createdAt').aboveOrEqual(since).toArray(),
        db.purchases.where('createdAt').aboveOrEqual(since).toArray(),
        db.supplierLedger.where('createdAt').aboveOrEqual(since).toArray(),
        db.suppliers.toArray(),
        db.cashSessions.where('day').equals(since).first(),
        db.bankTxns.toArray(),
      ])
    const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0)

    const salesPaise = sum(sales, (s) => s.totalPaise)
    const grossProfitPaise = sum(sales, (s) =>
      s.items.reduce((t, l) => t + (l.lineCostPaise === null ? 0 : l.linePaise - l.lineCostPaise), 0),
    )
    const unverified = sales.some((s) => s.hasUnverifiedCost)
    const serviceIncomePaise = sum(services, (j) => j.chargePaise)
    const okBank = bank.filter((t) => t.status === 'success')
    const bankChargePaise = sum(okBank, (t) => t.chargePaise)
    const commissionConfirmedPaise = sum(okBank, (t) => t.actualCommissionPaise ?? 0)
    const businessExpensePaise = sum(expenses.filter((e) => !e.personal), (e) => e.amountPaise)
    const personalExpensePaise = sum(expenses.filter((e) => e.personal), (e) => e.amountPaise)
    const collections = ledger.filter((l) => l.kind === 'payment')
    const supplierCashPaid = sum(
      supplierLedger.filter((e) => e.kind === 'payment' && e.method === 'cash' && !e.purchaseId),
      (e) => e.amountPaise,
    )

    const bankFlows = bank.map(bankCash)
    const cashIn = {
      sales: sum(sales, (s) => s.cashPaise),
      collections: sum(collections.filter((l) => l.method === 'cash'), (l) => l.amountPaise),
      services: sum(services, (j) => j.paidPaise),
      bank: sum(bankFlows, (f) => f.in),
    }
    const cashOut = {
      expenses: sum(expenses.filter((e) => e.method === 'cash'), (e) => e.amountPaise),
      purchases: sum(purchases, (p) => p.cashPaise),
      suppliers: supplierCashPaid,
      bank: sum(bankFlows, (f) => f.out),
    }
    const cashInTotal = Object.values(cashIn).reduce((a, b) => a + b, 0)
    const cashOutTotal = Object.values(cashOut).reduce((a, b) => a + b, 0)

    const pendingSettle = allBank.filter((t) => t.status === 'success' && !t.settled && t.type === 'aeps_withdraw')

    return {
      bills: sales.length,
      salesPaise,
      grossProfitPaise,
      unverified,
      serviceIncomePaise,
      bankChargePaise,
      commissionConfirmedPaise,
      creditGivenPaise: sum(ledger.filter((l) => l.kind === 'credit'), (l) => l.amountPaise),
      collectedPaise: sum(collections, (l) => l.amountPaise),
      upiPaise: sum(sales, (s) => s.upiPaise) + sum(collections.filter((l) => l.method === 'upi'), (l) => l.amountPaise),
      businessExpensePaise,
      personalExpensePaise,
      purchasePaise: sum(purchases, (p) => p.totalPaise),
      netProfitPaise:
        grossProfitPaise + serviceIncomePaise + bankChargePaise + commissionConfirmedPaise - businessExpensePaise,
      cashIn,
      cashOut,
      cashNetPaise: cashInTotal - cashOutTotal,
      session: session ?? null,
      expectedCashPaise: session ? session.openingPaise + cashInTotal - cashOutTotal : null,
      outstandingPaise: sum(customers.filter((c) => c.balancePaise > 0), (c) => c.balancePaise),
      supplierDuePaise: sum(suppliers.filter((s) => s.balancePaise > 0), (s) => s.balancePaise),
      pendingSettlePaise: sum(pendingSettle, (t) => t.principalPaise),
      pendingBank: allBank.filter((t) => t.status === 'pending').length,
      lowStock: products.filter((p) => p.stock <= p.minStock).length,
      pendingServices: await db.services.where('status').notEqual('delivered').count(),
    }
  })
}
