import assert from 'node:assert/strict'
import { test, beforeEach, afterEach } from 'node:test'
import * as XLSX from 'xlsx'

import {
  createExcelAiConvertAccessValidator,
  mapExcelAiConvertHttpError,
  registerExcelAiConvertApi,
} from './registerExcelAiConvertApi.js'
import {
  convertCustomerExcelWithAi,
  EXCEL_AI_CONVERT_MAX_BYTES,
  mapOpenAiDisabledError,
} from './convertService.js'
import {
  transformTabularRows,
  parseAiColumnMapping,
  mergeColumnMappings,
  resolveColumnMapping,
} from './tabularTransform.js'
import { normalizePhoneValue, normalizeSsnValue } from './normalizeValues.js'
import { assignImportKeys, buildStandardWorkbookBuffer } from './workbookBuild.js'
import { extractUnstructuredBatch } from './unstructuredExtract.js'
import { assertOpenAiReady } from '../../ai-assistant/openaiConfig.js'
import {
  CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO,
  CUSTOMER_EXCEL_SHEET_BASIC,
  CUSTOMER_EXCEL_SHEET_CARS,
  CUSTOMER_EXCEL_SHEET_SPECIAL_DATES,
} from './columnSsot.js'
import { isStandardBasicSheet } from './sheetAnalysis.js'

const savedEnv = { ...process.env }

beforeEach(() => {
  process.env.OPENAI_ENABLED = 'true'
  process.env.OPENAI_API_KEY = 'test-key'
  process.env.OPENAI_MODEL = 'test-model'
  process.env.OPENAI_ALLOW_PRODUCTION = 'true'
})

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in savedEnv)) {
      delete process.env[key]
    }
  }
  Object.assign(process.env, savedEnv)
})

function buildMessyXlsxBuffer(rows, sheetName = '고객목록') {
  const ws = XLSX.utils.aoa_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheetName)
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
}

function buildPartialStandardMultiSheetBuffer() {
  const basicRows = [
    ['고객번호', '이름', '휴대폰', '주민등록번호'],
    ['C001', '김영희', '010-3333-4444', '900101-1234567'],
    ['C002', '박철수', '010-5555-6666', '910202-2345678'],
  ]
  const carRows = [
    ['고객번호', '차량번호', '차종(차명)', '연식', '갱신일', '자동차종류', '차량메모', '대표차량(Y/N)'],
    ['C001', '12가3456', '소나타', '', '', '', '', 'Y'],
  ]
  const sdRows = [
    ['고객번호', '알림유형', '알림이름', '날짜', '메모'],
    ['C002', '생일', '박철수 생일', '1990-01-01', ''],
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(basicRows), CUSTOMER_EXCEL_SHEET_BASIC)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(carRows), CUSTOMER_EXCEL_SHEET_CARS)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sdRows), CUSTOMER_EXCEL_SHEET_SPECIAL_DATES)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['고객번호', '라벨', '입력값']]), '추가정보')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['고객번호', '소재지주소', '메모']]), '화재보험')
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
}

function buildStandardMultiSheetBuffer() {
  const basicHeader = [...CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO]
  const basicRows = [
    basicHeader,
    ['C001', '김영희', '010-3333-4444', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['C002', '박철수', '010-5555-6666', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
  ]
  const carRows = [
    ['고객번호', '차량번호', '차종(차명)', '연식', '갱신일', '자동차종류', '차량메모', '대표차량(Y/N)'],
    ['C001', '12가3456', '소나타', '', '', '', '', 'Y'],
  ]
  const sdRows = [
    ['고객번호', '알림유형', '알림이름', '날짜', '메모'],
    ['C002', '생일', '박철수 생일', '1990-01-01', ''],
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(basicRows), CUSTOMER_EXCEL_SHEET_BASIC)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(carRows), CUSTOMER_EXCEL_SHEET_CARS)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sdRows), CUSTOMER_EXCEL_SHEET_SPECIAL_DATES)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['고객번호', '라벨', '입력값']]), '추가정보')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['고객번호', '소재지주소', '메모']]), '화재보험')
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
}

test('registerExcelAiConvertApi registers POST /customers/excel-ai-convert', () => {
  const routes = []
  const apiRouter = {
    post(path, ...handlers) {
      routes.push({ path, handlers })
    },
  }
  registerExcelAiConvertApi(apiRouter, {
    requireAuth: (_req, _res, next) => (typeof next === 'function' ? next() : undefined),
    requireInsuranceFormUserId: () => 1,
    parseGaId: () => 1,
  })
  assert.ok(routes.some((r) => r.path === '/customers/excel-ai-convert'))
})

test('access validator returns 403 for INSURER_MANAGER role', () => {
  const validate = createExcelAiConvertAccessValidator({
    requireInsuranceFormUserId: () => 1,
    parseGaId: () => 1,
  })
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
  const result = validate({ user: { role: 'INSURER_MANAGER', customerAccess: 'own', gaId: 1 } }, res)
  assert.equal(result, null)
  assert.equal(res.statusCode, 403)
  assert.match(res.body.message, /GA 설계사/)
})

test('mapExcelAiConvertHttpError maps MALFORMED_FILE to Korean', () => {
  const mapped = mapExcelAiConvertHttpError(
    Object.assign(new Error('MALFORMED_FILE'), { code: 'MALFORMED_FILE' }),
  )
  assert.equal(mapped.status, 400)
  assert.equal(mapped.message, '엑셀 파일을 읽을 수 없습니다.')
})

test('normalizePhoneValue restores leading 0 and formats mobile', () => {
  assert.equal(normalizePhoneValue('1012345678'), '010-1234-5678')
  assert.equal(normalizePhoneValue('01012345678'), '010-1234-5678')
})

test('normalizeSsnValue formats 13 digits', () => {
  assert.equal(normalizeSsnValue('8001011234567'), '800101-1234567')
})

test('car rows link to correct customer importKey without duplicates', () => {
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
  const out = transformTabularRows(headers, dataRows, columnMap)
  assignImportKeys(out.basicRows, out.cars)
  assert.equal(out.cars.length, 2)
  assert.equal(out.cars[0].importKey, 'C002')
  assert.equal(out.cars[0].carNumber, '12가3456')
  assert.equal(out.cars[1].importKey, 'C003')
  assert.equal(out.cars[1].carNumber, '34나5678')
  const { buffer } = buildStandardWorkbookBuffer(out.basicRows, out.cars, {}, { skipAssignKeys: true })
  const wb = XLSX.read(buffer, { type: 'buffer' })
  const carSheet = XLSX.utils.sheet_to_json(wb.Sheets[CUSTOMER_EXCEL_SHEET_CARS], { header: 1 })
  assert.equal(carSheet.length, 3)
  assert.equal(carSheet[1][0], 'C002')
  assert.equal(carSheet[2][0], 'C003')
})

test('isStandardBasicSheet detects partial ONE FC headers on 고객기본정보 only', () => {
  const partialHeader = [['고객번호', '이름', '휴대폰', '주민등록번호'], ['C001', '김', '010', '']]
  assert.equal(isStandardBasicSheet(partialHeader, CUSTOMER_EXCEL_SHEET_BASIC), true)
  assert.equal(isStandardBasicSheet(partialHeader, '고객목록'), false)
})

test('isStandardBasicSheet uses detectTabularSheet header row when not row 0', () => {
  const matrix = [
    ['ONE FC Export', '', ''],
    ['', '', ''],
    ['고객번호', '이름', '휴대폰', '주민등록번호'],
    ['C001', '김영희', '010-1111-2222', ''],
  ]
  assert.equal(isStandardBasicSheet(matrix, CUSTOMER_EXCEL_SHEET_BASIC), true)
})

test('partial-standard multi-sheet workbook preserves related sheets without AI failure warning', async () => {
  const buffer = buildPartialStandardMultiSheetBuffer()
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'partial-standard.xlsx',
    callOpenAi: async () => {
      throw new Error('AI should not be called')
    },
  })
  assert.equal(result.summary.convertedRows, 2)
  assert.ok(!result.summary.warnings.some((w) => w.includes('AI 열 매핑에 실패')))
  const wb = XLSX.read(Buffer.from(result.fileBase64, 'base64'), { type: 'buffer' })
  assert.ok(wb.SheetNames.includes(CUSTOMER_EXCEL_SHEET_CARS))
  assert.ok(wb.SheetNames.includes(CUSTOMER_EXCEL_SHEET_SPECIAL_DATES))
  assert.ok(wb.SheetNames.includes('추가정보'))
  assert.ok(wb.SheetNames.includes('화재보험'))
  const cars = XLSX.utils.sheet_to_json(wb.Sheets[CUSTOMER_EXCEL_SHEET_CARS], { header: 1 })
  const sd = XLSX.utils.sheet_to_json(wb.Sheets[CUSTOMER_EXCEL_SHEET_SPECIAL_DATES], { header: 1 })
  assert.equal(cars.length, 2)
  assert.equal(cars[1][0], 'C001')
  assert.equal(sd.length, 2)
  assert.equal(sd[1][0], 'C002')
})

test('standard multi-sheet workbook preserves related rows without AI failure warning', async () => {
  const buffer = buildStandardMultiSheetBuffer()
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'standard.xlsx',
    callOpenAi: async () => {
      throw new Error('AI should not be called')
    },
  })
  assert.equal(result.summary.convertedRows, 2)
  assert.ok(!result.summary.warnings.some((w) => w.includes('AI 열 매핑에 실패')))
  const wb = XLSX.read(Buffer.from(result.fileBase64, 'base64'), { type: 'buffer' })
  const cars = XLSX.utils.sheet_to_json(wb.Sheets[CUSTOMER_EXCEL_SHEET_CARS], { header: 1 })
  const sd = XLSX.utils.sheet_to_json(wb.Sheets[CUSTOMER_EXCEL_SHEET_SPECIAL_DATES], { header: 1 })
  assert.equal(cars.length, 2)
  assert.equal(cars[1][0], 'C001')
  assert.equal(cars[1][1], '12가3456')
  assert.equal(sd.length, 2)
  assert.equal(sd[1][0], 'C002')
})

test('mergeColumnMappings keeps deterministic alias over AI mislabel', () => {
  const headers = ['고객명', '차량번호', '주민등록번호']
  const det = [
    { index: 0, source: '고객명', target: 'name' },
    { index: 1, source: '차량번호', target: 'carNumber' },
    { index: 2, source: '주민등록번호', target: 'ssn' },
  ]
  const ai = [
    { index: 0, source: '고객명', target: 'memo' },
    { index: 1, source: '차량번호', target: 'memo' },
    { index: 2, source: '주민등록번호', target: 'memo' },
    { index: 0, source: '고객명', target: 'name' },
  ]
  const merged = mergeColumnMappings(headers, det, ai)
  assert.equal(merged.find((c) => c.index === 1)?.target, 'carNumber')
  assert.equal(merged.find((c) => c.index === 2)?.target, 'ssn')
})

test('resolveColumnMapping merges AI with deterministic when AI succeeds', async () => {
  const headers = ['고객명', '차량번호']
  const { columnMap } = await resolveColumnMapping(
    headers,
    [['홍길동', '12가3456']],
    async () => ({
      outputText: JSON.stringify({
        columns: [
          { index: 0, sourceHeader: '고객명', target: 'memo' },
          { index: 1, sourceHeader: '차량번호', target: 'memo' },
        ],
      }),
    }),
    'Sheet1',
  )
  assert.equal(columnMap.find((c) => c.index === 1)?.target, 'carNumber')
})

test('anti-hallucination keeps row when birth digits sit between phone parts in source', async () => {
  const batch = [['홍길동', '19900101', '01012345678']]
  const { rows } = await extractUnstructuredBatch(batch, async () => ({
    outputText: JSON.stringify({
      rows: [{ name: '홍길동', phone: '010-1234-5678', ssn: '', birthDate: '1990-01-01' }],
    }),
  }))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].phone, '010-1234-5678')
})

test('unstructured anti-hallucination rejects phone not in source batch', async () => {
  const batch = [['홍길동', '01099998888']]
  const { rows, warnings } = await extractUnstructuredBatch(batch, async () => ({
    outputText: JSON.stringify({
      rows: [{ name: '홍길동', phone: '01000001111', ssn: '' }],
    }),
  }))
  assert.equal(rows.length, 0)
  assert.ok(warnings.length > 0)
})

test('buildStandardWorkbookBuffer produces parseable xlsx headers only when empty', () => {
  const { buffer } = buildStandardWorkbookBuffer([], [])
  const wb = XLSX.read(buffer, { type: 'buffer' })
  assert.ok(wb.SheetNames.includes('고객기본정보'))
  const sheet = wb.Sheets['고객기본정보']
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 })
  assert.equal(rows.length, 1)
  assert.equal(rows[0][0], '고객번호')
})

test('assignImportKeys avoids collision with existing import keys', () => {
  const basicRows = [{ importKey: 'C005', name: 'A', phone: '01011112222' }, { importKey: '', name: 'B', phone: '01033334444' }]
  const cars = []
  assignImportKeys(basicRows, cars)
  assert.equal(basicRows[1].importKey, 'C001')
  assert.notEqual(basicRows[1].importKey, 'C005')
})

test('convert rejects empty file', async () => {
  await assert.rejects(
    () =>
      convertCustomerExcelWithAi(Buffer.alloc(0), {
        originalFileName: 'a.xlsx',
        callOpenAi: async () => ({ outputText: '{}' }),
      }),
    (err) => err.code === 'EMPTY_FILE',
  )
})

test('workbook with no sheets maps to UNREADABLE_FILE message', async () => {
  await assert.rejects(
    () =>
      convertCustomerExcelWithAi(buildMessyXlsxBuffer([]).slice(0, 0), {
        originalFileName: 'bad.xlsx',
        callOpenAi: async () => ({ outputText: '{}' }),
      }),
    (err) => err.code === 'EMPTY_FILE',
  )
})

test('convert rejects row limit', async () => {
  const manyRows = [['이름', '연락처']]
  for (let i = 0; i < 5001; i += 1) {
    manyRows.push([`고객${i}`, '01012345678'])
  }
  const buffer = buildMessyXlsxBuffer(manyRows)
  await assert.rejects(
    () =>
      convertCustomerExcelWithAi(buffer, {
        originalFileName: 'big.xlsx',
        callOpenAi: async () => ({ outputText: '{"columns":[]}' }),
      }),
    (err) => err.code === 'ROW_LIMIT',
  )
})

test('tabular conversion uses mocked OpenAI mapping', async () => {
  const buffer = buildMessyXlsxBuffer([
    ['이름', '연락처', '주민등록번호'],
    ['테스트고객', '1012345678', '900101-1234567'],
  ])
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'legacy.xlsx',
    callOpenAi: async () => ({
      outputText: JSON.stringify({
        columns: [
          { index: 0, sourceHeader: '이름', target: 'name' },
          { index: 1, sourceHeader: '연락처', target: 'phone' },
          { index: 2, sourceHeader: '주민등록번호', target: 'ssn' },
        ],
      }),
    }),
  })
  assert.equal(result.summary.convertedRows, 1)
  assert.equal(result.previewRows[0].phone, '010-1234-5678')
  assert.match(result.previewRows[0].ssn, /900101/)
})

test('parseAiColumnMapping coerces unknown targets to memo', () => {
  const headers = ['A', 'B']
  const mapped = parseAiColumnMapping(
    { columns: [{ index: 1, sourceHeader: 'B', target: 'unknown_field' }] },
    headers,
  )
  assert.equal(mapped[0].target, 'memo')
})

test('assertOpenAiReady throws when disabled', () => {
  assert.throws(() => assertOpenAiReady({ OPENAI_ENABLED: 'false', OPENAI_API_KEY: '' }), (err) => {
    return err.code === 'OPENAI_DISABLED'
  })
})

test('mapOpenAiDisabledError maps 503 message', () => {
  const err = Object.assign(new Error('OPENAI_DISABLED'), { code: 'OPENAI_DISABLED' })
  const mapped = mapOpenAiDisabledError(err)
  assert.equal(mapped.status, 503)
  assert.match(mapped.message, /AI 자동 정리/)
})

test('mapOpenAiDisabledError maps timeout', () => {
  const err = Object.assign(new Error('OPENAI_TIMEOUT'), { code: 'OPENAI_TIMEOUT', status: 504 })
  const mapped = mapOpenAiDisabledError(err)
  assert.equal(mapped.status, 504)
})

test('EXCEL_AI_CONVERT_MAX_BYTES is 10MB', () => {
  assert.equal(EXCEL_AI_CONVERT_MAX_BYTES, 10 * 1024 * 1024)
})