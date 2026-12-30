import { buildExcludedWorkbook } from './customerExcelExcluded'
import { expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { prepareCustomerExcelImport } from './customerExcelUpload'
import { isStandardCustomerSheet, checkCoverage, selectedWorkbook, inspectWorkbook } from './customerExcelSourceCheck'

function fixture(id: string, plate: string, name = '테스트') {
  const book = XLSX.utils.book_new()
  const add = (sheet: string, rows: string[][]) => XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), sheet)
  add('고객기본정보', [
    ['고객번호', '이름', '휴대폰', '주민등록번호'],
    ['C001', '테스트', '01011112222', '8505051234567'],
    ['C002', name, '01011112222', id],
    ['C003', '별도', '01033334444', ''],
  ])
  add('자동차', [['고객번호', '차량번호', '보험회사'], ['C001', '11가1111', '가'], ['C002', plate, '나']])
  add('추가정보', [['고객번호', '라벨', '입력값'], ['C002', '분류', '법인']])
  return book
}

async function prepare(book: XLSX.WorkBook) {
  return prepareCustomerExcelImport(selectedWorkbook(book, book.SheetNames, 'test.xlsx'))
}

it('combines matching customers and preserves both cars and related rows', async () => {
  const result = await prepare(fixture('8505051234567', '22나2222'))
  expect(result.payloads).toHaveLength(2)
  expect(result.relatedSheets.cars.map((r) => [r.importKey, r.insuranceCompany])).toEqual([['C001', '가'], ['C001', '나']])
  expect(result.relatedSheets.customFields[0].importKey).toBe('C001')
})

it('holds both owners of a conflicting plate, leaving independent customers ready', async () => {
  const result = await prepare(fixture('8605051234567', '11가 1111', '타인'))
  expect(result.plateConflicts).toBe(1)
  expect(result.reviewCount).toBe(2)
  expect(result.payloads).toHaveLength(1)
  expect(result.relatedSheets.cars).toHaveLength(0)
})

it('does not merge conflicting names on the same identifier', async () => {
  const result = await prepare(fixture('8505051234567', '22나2222', '타인'))
  expect(result.reviewCount).toBe(2)
})

it('only exports selected sheets and reports missing numbers without personal values', async () => {
  const book = fixture('8505051234567', '22나2222')
  const result = await inspectWorkbook(selectedWorkbook(book, ['고객기본정보'], 'test.xlsx'))
  expect(result.SheetNames).toEqual(['고객기본정보'])
  result.Sheets['고객기본정보'].C4.v = ''
  delete result.Sheets['고객기본정보'].C4.w
  const report = checkCoverage(book, result.SheetNames, result).join(' ')
  expect(report).toContain('고객기본정보!C4')
  expect(report).not.toContain('01033334444')
})

it('retains both owners, insurance and all related sheets through manual correction', async () => {
  const book = fixture('8605051234567', '11가1111', '타인')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['고객번호', '알림이름', '날짜'], ['C001', '기념일', '2026-12-31'],
  ]), '알림일')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['고객번호', '소재지주소'], ['C002', '가상 소재지'],
  ]), '화재보험')
  const result = await prepare(book)
  expect(result.heldEntries).toHaveLength(5)
  const output = buildExcludedWorkbook(result.excludedRows, result.heldEntries)
  expect(isStandardCustomerSheet(output, '고객기본정보')).toBe(true)
  expect(isStandardCustomerSheet(output, '자동차')).toBe(false)
  const sheet = output.Sheets['자동차']
  const vehicles = XLSX.utils.sheet_to_json<Record<string, string>>(sheet)
  expect(vehicles.map((v) => [v['원본 고객명(참고)'], v['고객번호'], v['보험회사']]))
    .toEqual([['테스트', 'C001', '가'], ['타인', 'C002', '나']])
  expect(vehicles[0]['제외 사유']).toContain('중복')
  const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 })
  matrix[2][matrix[0].indexOf('차량번호')] = '22나2222'
  output.Sheets['자동차'] = XLSX.utils.aoa_to_sheet(matrix)
  const fixed = await prepare(output)
  expect(fixed.payloads).toHaveLength(2)
  expect(fixed.relatedSheets.cars.map((row) => row.carNumber)).toEqual(['11가1111', '22나2222'])
  expect(fixed.relatedSheets.customFields[0].importKey).toBe('C002')
  expect(fixed.relatedSheets.specialDates[0].importKey).toBe('C001')
  expect(fixed.relatedSheets.fireLocations[0].importKey).toBe('C002')
  expect(fixed.heldEntries).toHaveLength(0)
})

it('exports unmatched and missing keys without including successfully linked vehicles', async () => {
  const book = fixture('8605051234567', '22나2222', '타인')
  XLSX.utils.sheet_add_aoa(book.Sheets['자동차'], [['', '33다3333'], ['C999', '44라4444']], { origin: -1 })
  const result = await prepare(book)
  expect(result.excludedRows).toHaveLength(0)
  expect(result.heldCars).toBe(2)
  expect(result.heldEntries?.map((entry) => entry.row)).toEqual([4, 5])
  const output = buildExcludedWorkbook(result.excludedRows, result.heldEntries)
  expect(XLSX.utils.sheet_to_json(output.Sheets['자동차'])).toHaveLength(2)
})

it('holds the full owner group for incomplete related rows and allows a single repair', async () => {
  const book = fixture('8505051234567', '22나2222')
  book.Sheets['추가정보'] = XLSX.utils.aoa_to_sheet([['고객번호', '라벨', '입력값'], ['C002', '', '법인']])
  const result = await prepare(book)
  expect(result.payloads).toHaveLength(1)
  expect(result.excludedRows.map((row) => row.values.importKey)).toEqual(['C001', 'C002'])
  expect(result.heldCars).toBe(2)
  const output = buildExcludedWorkbook(result.excludedRows, result.heldEntries)
  const cells = XLSX.utils.sheet_to_json<string[]>(output.Sheets['추가정보'], { header: 1 })
  cells[1][cells[0].indexOf('라벨')] = '분류'
  output.Sheets['추가정보'] = XLSX.utils.aoa_to_sheet(cells)
  const fixed = await prepare(output)
  expect(fixed.payloads).toHaveLength(1)
  expect(fixed.relatedSheets.cars).toHaveLength(2)
  expect(fixed.relatedSheets.customFields[0].importKey).toBe('C001')
  expect(fixed.heldEntries).toHaveLength(0)
})

it('keeps custom columns on the conversion path even with a standard sheet name', () => {
  const book = fixture('8505051234567', '22나2222')
  expect(isStandardCustomerSheet(book, '고객기본정보')).toBe(true)
  XLSX.utils.sheet_add_aoa(book.Sheets['고객기본정보'], [['비고'], ['보존할 내용']], { origin: 'E1' })
  expect(isStandardCustomerSheet(book, '고객기본정보')).toBe(false)
})
