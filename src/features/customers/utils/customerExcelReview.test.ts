import { expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { prepareCustomerExcelImport } from './customerExcelUpload'
import { checkCoverage, selectedWorkbook, inspectWorkbook } from './customerExcelSourceCheck'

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
