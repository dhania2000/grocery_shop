import type { Pool, PoolConnection } from 'mysql2/promise'

export type Check = { name: string; ok: boolean; detail?: string }

/** Proves that the journal is balanced and that every detailed book equals its total account. */
export async function checkIntegrity(db: Pool | PoolConnection, shopId: number): Promise<Check[]> {
  const n = async (sql: string, args: unknown[] = []) => Number(((await db.query(sql, args)) as unknown as [{ n: number }[]])[0][0]?.n ?? 0)
  const gl = (...codes: string[]) => n(`SELECT COALESCE(SUM(jl.debit_paise-jl.credit_paise),0) n FROM journal_lines jl JOIN financial_accounts f ON f.id=jl.account_id WHERE f.shop_id=? AND f.code IN (?)`, [shopId, codes])
  const same = async (name: string, a: Promise<number>, b: Promise<number>): Promise<Check> => {
    const [x, y] = [await a, await b]
    return { name, ok: x === y, detail: x === y ? undefined : `${x} ≠ ${y}` }
  }
  const zero = (name: string, sql: string, args: unknown[] = []) => same(name, n(sql, args), Promise.resolve(0))
  return [
    await zero('हर एंट्री बराबर (नाम = जमा)', `SELECT COUNT(*) n FROM (SELECT je.id FROM journal_entries je LEFT JOIN journal_lines jl ON jl.journal_entry_id=je.id WHERE je.shop_id=? GROUP BY je.id HAVING COALESCE(SUM(jl.debit_paise),0)<>COALESCE(SUM(jl.credit_paise),0) OR COUNT(jl.id)<2) x`, [shopId]),
    await same('ग्राहक खाते', gl('1100', '2010'), n('SELECT COALESCE(SUM(balance_paise),0) n FROM customers WHERE shop_id=?', [shopId])),
    await zero('ग्राहक खाते की हर लाइन', `SELECT COUNT(*) n FROM (SELECT c.id FROM customers c LEFT JOIN customer_credit_transactions t ON t.customer_id=c.id WHERE c.shop_id=? GROUP BY c.id
        HAVING MAX(c.balance_paise)<>COALESCE(SUM(t.amount_paise),0) OR MAX(c.temp_balance_paise)<>COALESCE(SUM(IF(t.khata='temporary',t.amount_paise,0)),0) OR MAX(c.monthly_balance_paise)<>COALESCE(SUM(IF(t.khata='monthly',t.amount_paise,0)),0)) x`, [shopId]),
    await same('सप्लायर खाते', gl('2000', '1300'), n('SELECT -COALESCE(SUM(balance_paise),0) n FROM suppliers WHERE shop_id=?', [shopId])),
    await zero('सप्लायर खाते की हर लाइन', `SELECT COUNT(*) n FROM (SELECT s.id FROM suppliers s LEFT JOIN supplier_ledger t ON t.supplier_id=s.id WHERE s.shop_id=? GROUP BY s.id HAVING MAX(s.balance_paise)<>COALESCE(SUM(t.amount_paise),0)) x`, [shopId]),
    await same('माल की कीमत', gl('1200'), n('SELECT COALESCE(SUM(value_paise),0) n FROM inventory_balances WHERE shop_id=?', [shopId])),
    await zero('माल की मात्रा', `SELECT COUNT(*) n FROM (SELECT b.product_id FROM inventory_balances b LEFT JOIN inventory_movements m ON m.product_id=b.product_id WHERE b.shop_id=? GROUP BY b.product_id HAVING ABS(MAX(b.qty_on_hand)-COALESCE(SUM(m.qty_change),0))>0.0005) x`, [shopId]),
    await same('बैंक खाते', gl('1010'), n('SELECT COALESCE(SUM(balance_paise),0) n FROM bank_accounts WHERE shop_id=?', [shopId])),
    await same('वॉलेट', gl('1030'), n('SELECT COALESCE(SUM(balance_paise),0) n FROM wallet_accounts WHERE shop_id=?', [shopId])),
    await same('कंपनी से आना बाकी', gl('1110'), n(`SELECT COALESCE(SUM(t.amount_paise-t.settled_paise),0) n FROM banking_transactions t WHERE t.shop_id=? AND t.txn_type IN ('aeps_withdrawal','micro_atm')
        AND EXISTS (SELECT 1 FROM journal_entries je WHERE je.source_type='banking' AND je.source_id=t.id AND je.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM journal_entries r WHERE r.reverses_id=je.id))`, [shopId])),
    await same('ऑनलाइन काम का बाकी', gl('1105'), n('SELECT COALESCE(SUM(GREATEST(0,total_paise-paid_paise-khata_paise)),0) n FROM service_requests WHERE shop_id=?', [shopId])),
    await same('ग्राहक को लौटाना बाकी', gl('2040'), n(`SELECT -COALESCE(SUM(amount_paise+customer_charge_paise),0) n FROM banking_transactions WHERE shop_id=? AND status='refund_pending'`, [shopId])),
    await zero('हर बिल का हिसाब', `SELECT COUNT(*) n FROM sales s WHERE s.shop_id=? AND s.total_paise>0 AND NOT EXISTS (SELECT 1 FROM journal_entries je WHERE je.source_type='sale' AND je.source_id=s.id)`, [shopId]),
    await zero('बेनाम एंट्री', `SELECT COUNT(*) n FROM journal_entries je WHERE je.shop_id=? AND je.source_type='sale' AND NOT EXISTS (SELECT 1 FROM sales s WHERE s.id=je.source_id)`, [shopId]),
  ]
}
