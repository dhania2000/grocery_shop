import ExcelJS from 'exceljs'
import { istDate } from '@/lib/core'
import { json, route } from '@/lib/server/api'
import { AuthError } from '@/lib/server/errors'
import { getPool } from '@/lib/server/mysql'
import { reportList, runReport, type Col } from '@/lib/server/reports'

const value = (c: Col, v: unknown) => (v === null || v === undefined ? '' : c.type === 'money' ? Number(v) / 100 : c.type === 'num' ? Number(v) : c.type === 'time' ? new Date(+new Date(v as string) + 330 * 60000).toISOString().slice(0, 16).replace('T', ' ') : String(v))
/** Text that starts like a formula must stay text when Excel opens the file. */
const cell = (v: string | number) => {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

export const GET = route(async (me, req) => {
  const q = new URL(req.url).searchParams
  const key = q.get('key')
  if (!key) return json({ reports: reportList(me) })
  const today = istDate(Date.now())
  const args = { from: q.get('from') || today, to: q.get('to') || today, id: Number(q.get('id')) || undefined }
  const customer = q.get('uuid')
  if (customer) {
    const table = key === 'supplier_statement' ? 'suppliers' : 'customers'
    const [r] = (await getPool().query(`SELECT id FROM ${table} WHERE uuid=? AND shop_id=?`, [customer, me.shopId])) as unknown as [{ id: number }[]]
    args.id = r[0]?.id
  }
  const r = await runReport(me, key, args)
  const format = q.get('format')
  if (!format) return json(r)

  if (!me.permissions.includes('data.export')) throw new AuthError('डेटा डाउनलोड करने की अनुमति नहीं है')
  await getPool().query('INSERT INTO audit_logs SET ?', [{ shop_id: me.shopId, user_id: me.id, action: 'export', entity_type: 'report', reason: `${key} ${args.from}..${args.to} ${format}` }])
  const head = (type: string, ext: string) => ({ headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${key}_${args.from}_${args.to}.${ext}"`, 'Cache-Control': 'private, no-store' } })
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet(r.title.replace(/[\\/*?:[\]]/g, ' ').slice(0, 30))
    ws.columns = r.columns.map((c) => ({ header: c.label, key: c.key, width: c.type ? 14 : 28, style: c.type === 'money' ? { numFmt: '#,##0.00' } : {} }))
    ws.getRow(1).font = { bold: true }
    for (const row of r.rows) ws.addRow(r.columns.map((c) => value(c, row[c.key])))
    return new Response(await wb.xlsx.writeBuffer(), head('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'))
  }
  const csv = [r.columns.map((c) => cell(c.label)), ...r.rows.map((row) => r.columns.map((c) => cell(value(c, row[c.key]))))].map((l) => l.join(',')).join('\r\n')
  return new Response(`\uFEFF${csv}`, head('text/csv; charset=utf-8', 'csv'))
}, 120)
