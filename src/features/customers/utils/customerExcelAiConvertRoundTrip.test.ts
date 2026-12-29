import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'

import { parseCustomerExcelWorkbook, prepareCustomerExcelImport } from './customerExcelUpload'
import { transformTabularRows } from '../../../../server/customers/excelAiConvert/tabularTransform.js'
import { assignImportKeys, buildStandardWorkbookBuffer } from '../../../../server/customers/excelAiConvert/workbookBuild.js'

describe('customer excel AI convert round-trip', () => {
  it('generated xlsx parses with standard headers and normalized phone/ssn', () => {
    const headers = ['이름', '연락처', '주민등록번호']
    const dataRows = [['김테스트', '1012345678', '8505051234567']]
    const columnMap = [
      { index: 0, source: '이름', target: 'name' },
      { index: 1, source: '연락처', target: 'phone' },
      { index: 2, source: '주민등록번호', target: 'ssn' },
    ]
    const transformed = transformTabularRows(headers, dataRows, columnMap)
    assignImportKeys(transformed.basicRows, transformed.cars)
    const { buffer } = buildStandardWorkbookBuffer(
      transformed.basicRows,
      transformed.cars as unknown as Array<Record<string, string>>,
      {},
      {
        skipAssignKeys: true,
      },
    )
    const arrayBuffer = Uint8Array.from(buffer).buffer

    const parsed = parseCustomerExcelWorkbook(arrayBuffer)
    expect(parsed.basicRows.length).toBe(1)
    expect(parsed.basicRows[0].name).toBe('김테스트')
    expect(parsed.basicRows[0].phone).toContain('010')
    expect(parsed.basicRows[0].ssn.replace(/\D/g, '').length).toBe(13)

    const wb = XLSX.read(buffer, { type: 'buffer' })
    const basic = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['고객기본정보'], { header: 1 })
    expect(basic[0]?.[0]).toBe('고객번호')
    expect(basic[0]?.[1]).toBe('이름')
  })

  it('cars sheet links to the correct customer after round-trip', async () => {
    const headers = ['고객명', '핸드폰', '차량번호', '차종']
    const dataRows = [
      ['홍길동', '01011112222', '', ''],
      ['김영희', '01033334444', '12가3456', '소나타'],
      ['박철수', '01055556666', '34나5678', '카니발'],
    ]
    const columnMap = [
      { index: 0, source: '고객명', target: 'name' },
      { index: 1, source: '핸드폰', target: 'phone' },
      { index: 2, source: '차량번호', target: 'carNumber' },
      { index: 3, source: '차종', target: 'carModel' },
    ]
    const transformed = transformTabularRows(headers, dataRows, columnMap)
    assignImportKeys(transformed.basicRows, transformed.cars)
    const { buffer } = buildStandardWorkbookBuffer(
      transformed.basicRows,
      transformed.cars as unknown as Array<Record<string, string>>,
      {},
      {
        skipAssignKeys: true,
      },
    )
    const arrayBuffer = Uint8Array.from(buffer).buffer
    const parsed = parseCustomerExcelWorkbook(arrayBuffer)
    expect(parsed.related.cars).toHaveLength(2)
    const kim = parsed.basicRows.find((r) => r.name === '김영희')
    const park = parsed.basicRows.find((r) => r.name === '박철수')
    expect(kim?.importKey).toBeTruthy()
    expect(park?.importKey).toBeTruthy()
    expect(parsed.related.cars.find((c) => c.carNumber === '12가3456')?.importKey).toBe(kim?.importKey)
    expect(parsed.related.cars.find((c) => c.carNumber === '34나5678')?.importKey).toBe(park?.importKey)

    const file = new File([Uint8Array.from(buffer)], 'converted_AI정리.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const prep = await prepareCustomerExcelImport(file)
    expect(prep.stats.relatedCarRows).toBe(2)
    expect(prep.stats.uploadReadyCount).toBe(3)
  })
})