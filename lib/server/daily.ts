import path from 'node:path'
import { readFile, rm } from 'node:fs/promises'
import { backup } from '@/scripts/backup-lib.mjs'
import { dbUrl } from '@/scripts/db-url.mjs'
import { istDate } from '@/lib/core'
import { UserError } from './errors'
import { purgeExpired } from './files'
import { HOST_SHOP, getPool } from './mysql'

const all = async (sql: string, args: unknown[] = []) => (await getPool().query(sql, args))[0] as Record<string, any>[]
const dir = () => path.resolve(/* turbopackIgnore: true */ process.env.BACKUP_DIR || 'backups')
export const backupReady = () => (process.env.BACKUP_KEY?.length ?? 0) >= 16

export async function makeBackup() {
  if (!backupReady()) throw new UserError('सर्वर पर BACKUP_KEY सेट नहीं है, इसलिए बैकअप नहीं बन सकता')
  const db = getPool()
  const [r] = (await db.query(`INSERT INTO backup_metadata (shop_id, backup_type, storage_key, is_encrypted, status, started_at) VALUES (${HOST_SHOP},'full','',1,'running',UTC_TIMESTAMP())`)) as unknown as [{ insertId: number }]
  try {
    const b = await backup({ uri: dbUrl()!, secret: process.env.BACKUP_KEY!, dir: dir(), storage: path.resolve(/* turbopackIgnore: true */ process.env.STORAGE_DIR || 'storage') })
    await db.query(`UPDATE backup_metadata SET storage_key=?, size_bytes=?, sha256=?, status='completed', finished_at=UTC_TIMESTAMP() WHERE id=?`, [b.name, b.size, b.sha256, r.insertId])
    const keep = Math.max(3, Number((await all(`SELECT setting_value v FROM shop_settings WHERE shop_id=${HOST_SHOP} AND setting_key='backup_keep'`))[0]?.v ?? 14))
    for (const old of await all(`SELECT id, storage_key FROM backup_metadata WHERE status='completed' ORDER BY id DESC LIMIT 1000 OFFSET ?`, [keep])) {
      await rm(path.join(dir(), path.basename(old.storage_key)), { force: true })
      await db.query('DELETE FROM backup_metadata WHERE id=?', [old.id])
    }
    return b
  } catch (e) {
    await db.query(`UPDATE backup_metadata SET status='failed', finished_at=UTC_TIMESTAMP() WHERE id=?`, [r.insertId])
    await tell(HOST_SHOP, 'backup', 'बैकअप नहीं बन पाया', 'सर्वर की जगह और BACKUP_KEY जाँचें')
    throw e
  }
}

export async function readBackup(id: number) {
  const [b] = await all(`SELECT storage_key k FROM backup_metadata WHERE id=? AND status='completed'`, [id])
  if (!b) throw new UserError('बैकअप नहीं मिला')
  return { name: path.basename(b.k), data: await readFile(path.join(dir(), path.basename(b.k))) }
}

const tell = (shop: number, kind: string, title: string, body: string) =>
  getPool().query('INSERT INTO notifications (shop_id, kind, title_hi, body_hi) VALUES (?,?,?,?)', [shop, kind, title.slice(0, 200), body.slice(0, 500)])

/** Tells one shop what needs doing today. */
async function remind(shop: number, today: string) {
  const set = Object.fromEntries((await all('SELECT setting_key k, setting_value v FROM shop_settings WHERE shop_id=?', [shop])).map((r) => [r.k, r.v]))
  const rs = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`
  const say = async (kind: string, rows: Record<string, any>[], title: (n: number) => string, line: (r: Record<string, any>) => string) => {
    if (rows.length) await tell(shop, kind, title(rows.length), rows.slice(0, 6).map(line).join(', ') + (rows.length > 6 ? ' …' : ''))
  }
  await say('low_stock', await all('SELECT p.name_hi n FROM products p JOIN inventory_balances b ON b.product_id=p.id WHERE p.shop_id=? AND p.is_active=1 AND p.deleted_at IS NULL AND p.min_stock>0 AND b.qty_on_hand<=p.min_stock', [shop]), (n) => `${n} सामान कम है`, (r) => r.n)
  await say('expiry', await all(`SELECT p.name_hi n, b.expiry_date d FROM product_batches b JOIN products p ON p.id=b.product_id WHERE p.shop_id=? AND b.qty_remaining>0 AND b.expiry_date<=? + INTERVAL ? DAY ORDER BY b.expiry_date`, [shop, today, Number(set.expiry_warning_days ?? 30)]), (n) => `${n} सामान की तारीख निकलने वाली है`, (r) => `${r.n} (${r.d})`)
  await say('credit_due', await all('SELECT c.name n, SUM(t.amount_paise-t.settled_paise) p FROM customer_credit_transactions t JOIN customers c ON c.id=t.customer_id WHERE t.shop_id=? AND t.amount_paise>t.settled_paise AND t.due_date<=? AND c.reminder_enabled=1 GROUP BY c.id', [shop, today]), (n) => `${n} ग्राहकों से आज पैसे लेने हैं`, (r) => `${r.n} ${rs(r.p)}`)
  await say('credit_due', await all('SELECT name n, monthly_balance_paise p FROM customers WHERE shop_id=? AND monthly_balance_paise>0 AND reminder_enabled=1 AND billing_day=DAY(?)', [shop, today]), (n) => `${n} महीने के खाते आज गिनने हैं`, (r) => `${r.n} ${rs(r.p)}`)
  await say('supplier_due', await all(`SELECT s.name n, SUM(p.total_paise-p.paid_paise) p FROM purchase_invoices p JOIN suppliers s ON s.id=p.supplier_id WHERE p.shop_id=? AND p.due_date<=? AND p.paid_paise<p.total_paise AND s.balance_paise>0 GROUP BY s.id`, [shop, today]), (n) => `${n} सप्लायर को पैसे देने हैं`, (r) => r.n)
  await say('service_followup', await all(`SELECT job_no n, applicant_name a FROM service_requests WHERE shop_id=? AND status NOT IN ('delivered','cancelled','refunded') AND (followup_date<=? OR expected_date<=?)`, [shop, today, today]), (n) => `${n} ऑनलाइन काम आज देखने हैं`, (r) => `${r.a} (${r.n})`)
  await say('settlement_pending', await all(`SELECT txn_no n FROM banking_transactions WHERE shop_id=? AND status='success' AND txn_type IN ('aeps_withdrawal','micro_atm') AND settled_paise<amount_paise AND created_at<UTC_TIMESTAMP()-INTERVAL 2 DAY`, [shop]), (n) => `${n} लेन-देन का पैसा 2 दिन से नहीं आया`, (r) => r.n)
  await say('wallet_low', await all('SELECT name n, balance_paise p FROM wallet_accounts WHERE shop_id=? AND is_active=1 AND low_balance_alert_paise>0 AND balance_paise<=low_balance_alert_paise', [shop]), (n) => `${n} वॉलेट में पैसे कम हैं`, (r) => `${r.n} ${rs(r.p)}`)
  await say('cash_difference', await all(`SELECT s.business_date n FROM cash_sessions s JOIN cash_registers g ON g.id=s.cash_register_id WHERE g.shop_id=? AND s.status='open' AND s.business_date<?`, [shop, today]), () => 'कल का गल्ला बंद नहीं हुआ', (r) => r.n)
  await say('system', await all(`SELECT c.name_hi n, e.amount_paise p FROM expenses e JOIN expense_categories c ON c.id=e.category_id WHERE e.shop_id=? AND e.status='posted' AND e.next_due_date=?`, [shop, today]), (n) => `${n} खर्च आज देने हैं`, (r) => `${r.n} ${rs(r.p)}`)
  await getPool().query('UPDATE shops SET data_rev=data_rev+1 WHERE id=?', [shop])
}

/** Reminders, clean-up and backup. Safe to call often: each shop's work is done once per Indian calendar day. */
export async function runDaily() {
  const db = getPool()
  const today = istDate(Date.now())
  const due = await all(`SELECT s.id FROM shops s LEFT JOIN shop_settings d ON d.shop_id=s.id AND d.setting_key='last_daily' WHERE COALESCE(d.setting_value,'')<>? ORDER BY s.id`, [today])
  const ran: number[] = []
  for (const { id } of due) {
    await db.query(`INSERT IGNORE INTO shop_settings (shop_id, setting_key, setting_value) VALUES (?,'last_daily','')`, [id])
    const [won] = (await db.query(`UPDATE shop_settings SET setting_value=? WHERE shop_id=? AND setting_key='last_daily' AND setting_value<>?`, [today, id, today])) as unknown as [{ affectedRows: number }]
    if (!won.affectedRows) continue
    ran.push(Number(id))
    // One shop's trouble must not cost the others their reminders.
    await remind(Number(id), today).catch((e) => console.error('[daily] shop', id, e))
  }
  // Clean-up and backup cover the whole server, so they go with the first shop's turn.
  if (!ran.includes(HOST_SHOP)) return { ran: ran.length > 0 }

  const files = await purgeExpired()
  await db.query('DELETE FROM user_sessions WHERE expires_at<UTC_TIMESTAMP()-INTERVAL 30 DAY')
  await db.query('DELETE FROM notifications WHERE created_at<UTC_TIMESTAMP()-INTERVAL 60 DAY')
  const saved = backupReady() ? await makeBackup().then((b) => b.name, () => null) : null
  return { ran: true, files, backup: saved }
}
