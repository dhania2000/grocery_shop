/** Reads the first sheet of an .xlsx or a .csv into rows of text. */
export async function readTable(file: File): Promise<string[][]> {
  if (file.size > 5_000_000) throw new Error('फ़ाइल 5 MB से छोटी रखें')
  if (/\.xlsx$/i.test(file.name)) {
    const { default: Excel } = await import('exceljs')
    const wb = new Excel.Workbook()
    await wb.xlsx.load(await file.arrayBuffer())
    const out: string[][] = []
    wb.worksheets[0]?.eachRow((r) => { const v: string[] = []; r.eachCell({ includeEmpty: true }, (c, i) => { v[i - 1] = c.value instanceof Date ? c.value.toISOString().slice(0, 10) : c.text }); out.push(v.map((x) => x ?? '')) })
    return out
  }
  return parseCsv((await file.text()).replace(/^\uFEFF/, ''))
}
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false; else cell += c }
    else if (c === '"') quoted = true
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = '' }
    else if (c === '\n') { rows[rows.length - 1].push(cell.replace(/\r$/, '')); cell = ''; rows.push([]) }
    else cell += c
  }
  rows[rows.length - 1].push(cell)
  return rows.filter((r) => r.some((c) => c.trim()))
}
export const amount = (s: string) => Number(String(s ?? '').replace(/[₹,\s]/g, '')) || 0
export function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
const safe = (v: string | number) => { const s = typeof v === 'string' && /^[=+\-@\t]/.test(v) ? `'${v}` : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s }
export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(safe).join(',')).join('\r\n')
