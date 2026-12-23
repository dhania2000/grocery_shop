import { expect, test } from 'vitest'
import ExcelJS from 'exceljs'
import { readTable } from '@/lib/sheet'

test('an Excel item list is written and read back', async () => {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('माल')
  ws.addRows([['नाम', 'भाव', 'तारीख'], ['चीनी', 45.5, new Date('2026-12-23')], ['आटा', null, 'नहीं']])
  const file = new File([await wb.xlsx.writeBuffer()], 'maal.xlsx')
  expect(await readTable(file)).toEqual([['नाम', 'भाव', 'तारीख'], ['चीनी', '45.5', '2026-12-23'], ['आटा', '', 'नहीं']])
})
