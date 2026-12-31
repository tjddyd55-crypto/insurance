import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as XLSX from 'xlsx'
import { assembleExcelAiConvertJobResult } from './excelAiConvertAssemble.js'
import { transformTabularRows } from './tabularTransform.js'
import { buildDeterministicColumnMap } from './headerAliases.js'

test('vehicle indices follow accepted customers across 500-row batches', () => {
  const headers = ['이름', '연락처', '차량번호', '보험회사']
  const map = buildDeterministicColumnMap(headers)
  const rows = Array.from({ length: 1001 }, (_, i) =>
    i === 99 ? ['', '', '', ''] : ['고객' + i, '01012345678', '12가' + (1000 + i), '회사' + i])
  const chunks = [0, 500, 1000].map((start) => ({
    kind: 'tabular_rows', status: 'completed',
    result_payload: transformTabularRows(headers, rows.slice(start, start + 500), map),
  }))
  const result = assembleExcelAiConvertJobResult({ mode: 'tabular' }, chunks)
  const book = XLSX.read(result.result_file, { type: 'buffer' })
  const people = XLSX.utils.sheet_to_json(book.Sheets['고객기본정보'])
  const cars = XLSX.utils.sheet_to_json(book.Sheets['자동차'])
  assert.equal(cars.length, 1000)
  const owners = new Map(people.map((row) => [row.고객번호, row.이름]))
  for (const car of cars) {
    const i = Number(car.차량번호.slice(3)) - 1000
    assert.equal(owners.get(car.고객번호), '고객' + i)
    assert.equal(car.보험회사, '회사' + i)
  }
  assert.equal(chunks[1].result_payload.cars[0].sourceBasicRowIndex, 0)
})
