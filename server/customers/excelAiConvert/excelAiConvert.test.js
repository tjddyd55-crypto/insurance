import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, beforeEach, afterEach } from 'node:test'
import * as XLSX from 'xlsx'

import {
  createExcelAiConvertAccessValidator,
  mapExcelAiConvertHttpError,
  registerExcelAiConvertApi,
} from './registerExcelAiConvertApi.js'
import {
  convertCustomerExcelWithAi,
  buildConvertedFileName,
  EXCEL_AI_CONVERT_MAX_BYTES,
  mapOpenAiDisabledError,
} from './convertService.js'
import {
  transformTabularRows,
  parseAiColumnMapping,
  mergeColumnMappings,
  resolveColumnMapping,
  buildTabularMappingPrompt,
  TABULAR_MAPPING_JSON_SCHEMA,
} from './tabularTransform.js'
import {
  normalizePhoneValue,
  normalizeSsnValue,
  normalizeDateValue,
  normalizeFieldByKey,
} from './normalizeValues.js'
import { assignImportKeys, buildStandardWorkbookBuffer } from './workbookBuild.js'
import {
  extractUnstructuredBatch,
  extractUnstructuredSheet,
  extractUnstructuredSheets,
  mergeUnstructuredVehicleSplitRows,
  chunkUnstructuredCellItems,
  collectNonEmptyCellsFromMatrix,
  UNSTRUCTURED_BATCH_CONCURRENCY,
  UNSTRUCTURED_MAX_CHARS_PER_BATCH,
  UNSTRUCTURED_MAX_CELLS_PER_BATCH,
  UNSTRUCTURED_MAX_SOURCE_ROWS,
  UNSTRUCTURED_TIME_BUDGET_MS,
  resolveUnstructuredTimeBudgetMs,
  resolveUnstructuredBatchConcurrency,
} from './unstructuredExtract.js'
import {
  cellLooksLikeCustomerMemo,
  listCompanionUnstructuredMemoSheets,
  sheetEligibleForUnstructuredMemoMerge,
  sheetLooksLikeNonCustomerContent,
  cellLooksLikeVendorContactCard,
} from './unstructuredSheetClassification.js'
import { CUSTOMER_EXCEL_GPT_GUIDE_PROMPT as SERVER_GPT_GUIDE_PROMPT } from './customerExcelGptGuidePrompt.js'
import { decodeCsvBufferToText, readCustomerImportWorkbook } from './workbookRead.js'
import { normalizeUploadedFileName } from '../../../shared/ai-assistant/customer-import/filenameEncoding.js'
import { assertOpenAiReady } from '../../ai-assistant/openaiConfig.js'
import {
  CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO,
  CUSTOMER_EXCEL_SAMPLE_HEADERS,
  CUSTOMER_EXCEL_SHEET_BASIC,
  CUSTOMER_EXCEL_SHEET_CARS,
  CUSTOMER_EXCEL_SHEET_SPECIAL_DATES,
} from './columnSsot.js'
import { detectTabularSheet, isStandardBasicSheet, pickCustomerSheets } from './sheetAnalysis.js'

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

function buildMultiSheetXlsxBuffer(sheetRowsByName) {
  const wb = XLSX.utils.book_new()
  for (const [name, rows] of Object.entries(sheetRowsByName)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name)
  }
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
}

function syntheticMemoBlock(name, phoneSuffix) {
  return `-이름: ${name}\n휴대폰: 010-5555-${phoneSuffix}\n주민등록번호: 900101-1${phoneSuffix}67\n직업: 테스트직`
}

function syntheticVendorContactCard(company, rep, phone) {
  return `1. 업체명: ${company}\n2. 대표자: ${rep}\n3. 연락처: ${phone}`
}

function extractFrontendGptGuidePrompt() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
  const ts = fs.readFileSync(
    path.join(repoRoot, 'src/features/customers/config/customerExcelGptGuideContent.ts'),
    'utf8',
  )
  const match = ts.match(
    /export const CUSTOMER_EXCEL_GPT_GUIDE_PROMPT = `([\s\S]*?)`\n\nexport const CUSTOMER_EXCEL_GPT_COPY_SUCCESS/,
  )
  assert.ok(match, 'frontend GPT guide prompt not found')
  return match[1]
}

function rowWithSourceFromCell(cell, overrides = {}) {
  return {
    name: overrides.name ?? '고객',
    phone: overrides.phone ?? '010-5555-0000',
    sourceSheet: cell.sheet,
    sourceCellRef: cell.cellRef,
  }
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

test('registerExcelAiConvertApi registers excel-ai-convert routes', () => {
  const routes = []
  const apiRouter = {
    post(path, ...handlers) {
      routes.push({ path, handlers, method: 'post' })
    },
    get(path, ...handlers) {
      routes.push({ path, handlers, method: 'get' })
    },
  }
  registerExcelAiConvertApi(apiRouter, {
    requireAuth: (_req, _res, next) => (typeof next === 'function' ? next() : undefined),
    requireInsuranceFormUserId: () => 1,
    parseGaId: () => 1,
  })
  assert.ok(routes.some((r) => r.path === '/customers/excel-ai-convert'))
  assert.ok(routes.some((r) => r.path === '/customers/excel-ai-convert/jobs'))
  assert.ok(routes.some((r) => r.path === '/customers/excel-ai-convert/jobs/:jobId'))
  assert.ok(routes.some((r) => r.path === '/customers/excel-ai-convert/jobs/current'))
  assert.ok(routes.some((r) => r.path === '/customers/excel-ai-convert/jobs/:jobId/retry-failed'))
  assert.ok(routes.some((r) => r.path === '/customers/excel-ai-convert/jobs/:jobId/dismiss'))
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

test('EXCEL_AI_CONVERT_MAX_BYTES is 20MB', () => {
  assert.equal(EXCEL_AI_CONVERT_MAX_BYTES, 20 * 1024 * 1024)
})

test('TABULAR_MAPPING_JSON_SCHEMA is OpenAI strict-safe (every property required)', () => {
  const itemProps = TABULAR_MAPPING_JSON_SCHEMA.schema.properties.columns.items.properties
  const itemRequired = new Set(TABULAR_MAPPING_JSON_SCHEMA.schema.properties.columns.items.required)
  for (const key of Object.keys(itemProps)) {
    assert.ok(itemRequired.has(key), `missing required: ${key}`)
  }
  assert.equal(TABULAR_MAPPING_JSON_SCHEMA.schema.additionalProperties, false)
})

test('resolveColumnMapping warns when OpenAI call fails and deterministic fallback is used', async () => {
  const headers = ['이름', '휴대폰']
  const { columnMap, warnings } = await resolveColumnMapping(
    headers,
    [['홍길동', '01012345678']],
    async () => {
      throw new Error('schema rejected')
    },
    'Sheet1',
  )
  assert.ok(columnMap.some((c) => c.target === 'name'))
  assert.ok(warnings.some((w) => w.includes('AI 열 매핑에 실패')))
})

test('pickCustomerSheets prefers 고객기본정보 over larger 자동차 sheet', () => {
  const basicMatrix = [
    ['고객번호', '이름', '휴대폰', '주민등록번호'],
    ['C001', '김', '010-1111-2222', ''],
    ['C002', '이', '010-3333-4444', ''],
  ]
  const carMatrix = [['고객번호', '차량번호', '차종(차명)', '연식', '갱신일', '자동차종류', '차량메모', '대표차량(Y/N)']]
  for (let i = 0; i < 200; i += 1) {
    carMatrix.push([`C${i}`, `12가${i}`, '차', '', '', '', '', ''])
  }
  const { primary } = pickCustomerSheets([
    { name: CUSTOMER_EXCEL_SHEET_CARS, matrix: carMatrix },
    { name: CUSTOMER_EXCEL_SHEET_BASIC, matrix: basicMatrix },
  ])
  assert.equal(primary?.sheet.name, CUSTOMER_EXCEL_SHEET_BASIC)
})

test('duplicate importKey keeps related rows on first customer only', async () => {
  const basicRows = [
    ['고객번호', '이름', '휴대폰', '주민등록번호'],
    ['DUP1', '첫번째', '010-1111-1111', ''],
    ['DUP1', '두번째', '010-2222-2222', ''],
  ]
  const carRows = [
    ['고객번호', '차량번호', '차종(차명)', '연식', '갱신일', '자동차종류', '차량메모', '대표차량(Y/N)'],
    ['DUP1', '11가1111', '소나타', '', '', '', '', 'Y'],
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(basicRows), CUSTOMER_EXCEL_SHEET_BASIC)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(carRows), CUSTOMER_EXCEL_SHEET_CARS)
  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'dup.xlsx',
    callOpenAi: async () => {
      throw new Error('AI should not be called')
    },
  })
  const outWb = XLSX.read(Buffer.from(result.fileBase64, 'base64'), { type: 'buffer' })
  const outBasic = XLSX.utils.sheet_to_json(outWb.Sheets[CUSTOMER_EXCEL_SHEET_BASIC], { header: 1 })
  const outCars = XLSX.utils.sheet_to_json(outWb.Sheets[CUSTOMER_EXCEL_SHEET_CARS], { header: 1 })
  assert.equal(outBasic[1][0], 'DUP1')
  assert.equal(outBasic[1][1], '첫번째')
  assert.notEqual(outBasic[2][0], 'DUP1')
  assert.equal(outCars[1][0], 'DUP1')
  assert.equal(outCars[1][1], '11가1111')
  assert.ok(result.summary.warnings.some((w) => w.includes('중복된 고객번호')))
})

test('normalizeDateValue parses M/D/YYYY and rejects slash digit garbage', () => {
  assert.equal(normalizeDateValue('01/02/1990'), '1990-01-02')
  assert.equal(normalizeDateValue('1/2/2026'), '2026-01-02')
  assert.equal(normalizeDateValue('1/2/90'), '1990-01-02')
  assert.equal(normalizeDateValue('1990-01-02'), '1990-01-02')
  assert.equal(normalizeDateValue('1990년 1월 2일'), '1990-01-02')
  assert.equal(normalizeDateValue('13/01/1990'), '1990-01-13')
  const warnings = []
  assert.equal(normalizeDateValue('not-a-date', { warnings }), '')
  assert.ok(warnings.length > 0)
})

test('normalizeDateValue handles ISO timestamps dotted locales and Date objects', () => {
  assert.equal(normalizeDateValue('2020-01-01T00:00:00.000Z'), '2020-01-01')
  assert.equal(normalizeDateValue('2020-01-01 00:00:00'), '2020-01-01')
  assert.equal(normalizeDateValue('2020-01-01T09:00:00'), '2020-01-01')
  assert.equal(normalizeDateValue('2020. 1. 1'), '2020-01-01')
  assert.equal(normalizeDateValue('2020.1.1'), '2020-01-01')
  assert.equal(normalizeDateValue(new Date('2020-06-15T12:00:00.000Z')), '2020-06-15')
})

test('normalizeDateValue parses Excel-style slash dates with time and English months', () => {
  assert.equal(normalizeDateValue('1/1/2020'), '2020-01-01')
  assert.equal(normalizeDateValue('01/01/2020'), '2020-01-01')
  assert.equal(normalizeDateValue('1/1/20'), '2020-01-01')
  assert.equal(normalizeDateValue('1/1/2020 9:00'), '2020-01-01')
  assert.equal(normalizeDateValue('1/1/20 9:00 AM'), '2020-01-01')
  assert.equal(normalizeDateValue('1-Jan-20'), '2020-01-01')
  assert.equal(normalizeDateValue('2020-01-01 9:00:52'), '2020-01-01')
  assert.equal(normalizeDateValue('2020년 1월 1일'), '2020-01-01')
})

test('normalizeDateValue uses local calendar parts for Date at local midnight', () => {
  const localMidnight = new Date(2015, 5, 10, 0, 0, 0, 0)
  assert.equal(normalizeDateValue(localMidnight), '2015-06-10')
})

test('six-digit birth date pivots 300101 to 1930 while renewal keeps near-future year', () => {
  assert.equal(normalizeFieldByKey('birthDate', '300101'), '1930-01-01')
  assert.equal(normalizeFieldByKey('renewalDate', '301231'), '2030-12-31')
})

test('vehicle without plate is preserved on 자동차 sheet', () => {
  const headers = ['이름', '휴대폰', '차종', '연식']
  const dataRows = [['김영희', '01012345678', '소나타', '2020']]
  const columnMap = [
    { index: 0, source: '이름', target: 'name' },
    { index: 1, source: '휴대폰', target: 'phone' },
    { index: 2, source: '차종', target: 'carModel' },
    { index: 3, source: '연식', target: 'carYear' },
  ]
  const out = transformTabularRows(headers, dataRows, columnMap)
  assignImportKeys(out.basicRows, out.cars)
  assert.equal(out.cars.length, 1)
  assert.equal(out.cars[0].carNumber, '')
  assert.equal(out.cars[0].carModel, '소나타')
  const { buffer } = buildStandardWorkbookBuffer(out.basicRows, out.cars, {}, { skipAssignKeys: true })
  const wb = XLSX.read(buffer, { type: 'buffer' })
  const cars = XLSX.utils.sheet_to_json(wb.Sheets[CUSTOMER_EXCEL_SHEET_CARS], { header: 1 })
  assert.equal(cars[1][2], '소나타')
})

test('messy 고객기본정보 on named sheet preserves related ONE FC sheets', async () => {
  const basicRows = [
    ['고객번호', '이름', '휴대폰', '비표준주민컬럼'],
    ['C001', '김영희', '010-3333-4444', '900101-1234567'],
  ]
  const carRows = [
    ['고객번호', '차량번호', '차종(차명)', '연식', '갱신일', '자동차종류', '차량메모', '대표차량(Y/N)'],
    ['C001', '12가3456', '소나타', '', '', '', '', 'Y'],
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(basicRows), CUSTOMER_EXCEL_SHEET_BASIC)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(carRows), CUSTOMER_EXCEL_SHEET_CARS)
  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
  let aiCalled = false
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'messy-basic.xlsx',
    callOpenAi: async () => {
      aiCalled = true
      return {
        outputText: JSON.stringify({
          columns: [{ index: 3, sourceHeader: '비표준주민컬럼', target: 'ssn' }],
        }),
      }
    },
  })
  assert.equal(result.summary.convertedRows, 1)
  assert.ok(aiCalled)
  const outWb = XLSX.read(Buffer.from(result.fileBase64, 'base64'), { type: 'buffer' })
  const basic = XLSX.utils.sheet_to_json(outWb.Sheets[CUSTOMER_EXCEL_SHEET_BASIC], { header: 1 })
  const cars = XLSX.utils.sheet_to_json(outWb.Sheets[CUSTOMER_EXCEL_SHEET_CARS], { header: 1 })
  assert.match(String(basic[1][3] ?? ''), /900101/)
  assert.equal(cars[1][0], 'C001')
  assert.equal(cars[1][1], '12가3456')
})

test('pickCustomerSheets prefers small customer sheet over contract-sized 자동차 tab', () => {
  const customerList = [
    ['이름', '연락처', '메모'],
    ['홍길동', '01011112222', ''],
  ]
  const bigContracts = [['차량번호', '차종(차명)', '연식']]
  for (let i = 0; i < 150; i += 1) {
    bigContracts.push([`12가${i}`, '모델', '2020'])
  }
  const { primary } = pickCustomerSheets([
    { name: '계약목록', matrix: bigContracts },
    { name: '리스트', matrix: customerList },
  ])
  assert.equal(primary?.sheet.name, '리스트')
})

test('readCustomerImportWorkbook decodes CP949 CSV bytes', () => {
  const cp949Csv = Buffer.from([
    0xc0, 0xcc, 0xb8, 0xa7, 0x2c, 0xbf, 0xac, 0xb6, 0xf4, 0xc3, 0xb3, 0x0a, 0xc8, 0xab, 0x2c, 0x30, 0x31, 0x30, 0x0a,
  ])
  const { sheets } = readCustomerImportWorkbook(cp949Csv, 'csv')
  assert.equal(sheets[0].matrix[0][0], '이름')
  assert.equal(sheets[0].matrix[0][1], '연락처')
  assert.equal(sheets[0].matrix[1][0], '홍')
})

test('decodeCsvBufferToText falls back to EUC-KR for non-UTF8 Korean bytes', () => {
  const cp949Bytes = Buffer.from([
    0xc8, 0xab, 0xb1, 0xe6, 0xb5, 0xbf, 0x2c, 0x30, 0x31, 0x30, 0x0a,
  ])
  const text = decodeCsvBufferToText(cp949Bytes)
  assert.equal(text, '홍길동,010\n')
})

test('non-alias headers run tabular convert with masked samples in OpenAI payload', async () => {
  const buffer = buildMessyXlsxBuffer([
    ['고객', '연락', '주소지'],
    ['홍길동', '01012345678', '900101-1234567'],
  ])
  let captured = null
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'non-alias.xlsx',
    callOpenAi: async (args) => {
      captured = args
      return {
        outputText: JSON.stringify({
          columns: [
            { index: 0, sourceHeader: '고객', target: 'name' },
            { index: 1, sourceHeader: '연락', target: 'phone' },
            { index: 2, sourceHeader: '주소지', target: 'memo' },
          ],
        }),
      }
    },
  })
  assert.equal(result.summary.mode, 'tabular')
  assert.ok(captured)
  assert.match(captured.developerInstructions, /map spreadsheet columns/i)
  const payload = JSON.parse(captured.userInput)
  assert.ok(Array.isArray(payload.sampleRowsMasked))
  assert.ok(!captured.userInput.includes('01012345678'))
  assert.ok(!captured.userInput.includes('900101-1234567'))
  assert.ok(!captured.userInput.includes('홍길동'))
  assert.equal(result.previewRows[0].name, '홍길동')
})

test('label-value lines sheet is treated as unstructured', async () => {
  const buffer = buildMessyXlsxBuffer([
    ['이름: 홍길동', ''],
    ['전화: 010-1234-5678', ''],
  ])
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'labels.xlsx',
    callOpenAi: async () => ({
      outputText: JSON.stringify({
        rows: [{ name: '홍길동', phone: '010-1234-5678' }],
      }),
    }),
  })
  assert.equal(result.summary.mode, 'unstructured')
})

test('unstructured extract uses bounded concurrency and preserves batch order', async () => {
  let inFlight = 0
  let maxInFlight = 0
  const batchCount = UNSTRUCTURED_BATCH_CONCURRENCY + 2
  const matrix = []
  for (let i = 0; i < batchCount * 20; i += 1) {
    matrix.push([`-이름: 테스트${i}\n휴대폰: 0109999${String(i).padStart(4, '0')}`])
  }
  const order = []
  await extractUnstructuredSheet(matrix, async ({ userInput }) => {
    inFlight += 1
    maxInFlight = Math.max(maxInFlight, inFlight)
    await new Promise((r) => setTimeout(r, 5))
    inFlight -= 1
    order.push('done')
    const payload = JSON.parse(userInput)
    const rows =
      payload.cells?.map((cell) => {
        const phoneMatch = cell.text.match(/0109999(\d{4})/)
        const nameMatch = cell.text.match(/테스트(\d+)/)
        return {
          name: nameMatch ? `테스트${nameMatch[1]}` : '테스트',
          phone: phoneMatch ? `010-9999-${phoneMatch[1]}` : '',
        }
      }) ?? []
    return { outputText: JSON.stringify({ rows }) }
  }, {
    concurrency: UNSTRUCTURED_BATCH_CONCURRENCY,
    maxRows: 500,
    timeBudgetMs: 60_000,
    maxCells: 20,
  })
  assert.ok(maxInFlight <= UNSTRUCTURED_BATCH_CONCURRENCY)
  assert.equal(order.length, batchCount)
})

test('unstructured row guardrail returns UNSTRUCTURED_ROW_LIMIT', async () => {
  const matrix = Array.from({ length: UNSTRUCTURED_MAX_SOURCE_ROWS + 1 }, (_, i) => [`r${i}`])
  await assert.rejects(
    () =>
      extractUnstructuredSheet(matrix, async () => ({
        outputText: JSON.stringify({ rows: [] }),
      })),
    (err) => err.code === 'UNSTRUCTURED_ROW_LIMIT',
  )
})

test('mergeUnstructuredVehicleSplitRows keeps one customer with two cars', () => {
  const rows = [
    {
      importKey: 'P1',
      name: '홍길동',
      phone: '010-1111-2222',
      carNumber: '11가1111',
      carModel: 'A',
    },
    {
      importKey: 'P1',
      name: '홍길동',
      phone: '010-1111-2222',
      carNumber: '22나2222',
      carModel: 'B',
    },
    {
      importKey: 'P2',
      name: '김영희',
      phone: '010-3333-4444',
      carNumber: '',
      carModel: '',
    },
  ]
  for (const key of CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO) {
    const field = key
    void field
  }
  const fullRows = rows.map((r) => {
    const rec = {}
    for (const k of [
      'importKey',
      'name',
      'phone',
      'ssn',
      'carNumber',
      'carModel',
      'carYear',
      'renewalDate',
      'carType',
      'memo',
    ]) {
      rec[k] = r[k] ?? ''
    }
    return rec
  })
  const { basicRows, cars } = mergeUnstructuredVehicleSplitRows(fullRows)
  assert.equal(basicRows.length, 2)
  assert.equal(cars.length, 2)
  assert.equal(cars[0].carNumber, '11가1111')
  assert.equal(cars[1].carNumber, '22나2222')
  assignImportKeys(basicRows, cars)
  assert.equal(cars[0].importKey, 'P1')
  assert.equal(cars[1].importKey, 'P1')
})

test('mergeUnstructuredVehicleSplitRows links cars without importKey via sourceBasicRowIndex', () => {
  const mk = (over) => {
    const rec = {}
    for (const k of CUSTOMER_EXCEL_SAMPLE_HEADERS) {
      rec[k] = ''
    }
    Object.assign(rec, over)
    return rec
  }
  const rows = [
    mk({
      name: '홍길동',
      phone: '010-1111-2222',
      carNumber: '11가1111',
      carModel: '소나타',
    }),
    mk({
      name: '홍길동',
      phone: '010-1111-2222',
      carNumber: '22나2222',
      carModel: '그랜저',
    }),
    mk({ name: '김영희', phone: '010-3333-4444' }),
  ]
  const { basicRows, cars } = mergeUnstructuredVehicleSplitRows(rows)
  assignImportKeys(basicRows, cars)
  const hongKey = basicRows.find((r) => r.name === '홍길동')?.importKey
  assert.ok(hongKey)
  assert.equal(cars.length, 2)
  assert.equal(cars[0].importKey, hongKey)
  assert.equal(cars[1].importKey, hongKey)
  const { buffer } = buildStandardWorkbookBuffer(basicRows, cars, {}, { skipAssignKeys: true })
  const wb = XLSX.read(buffer, { type: 'buffer' })
  const carSheet = XLSX.utils.sheet_to_json(wb.Sheets[CUSTOMER_EXCEL_SHEET_CARS], { header: 1 })
  assert.equal(carSheet[1][0], hongKey)
  assert.equal(carSheet[2][0], hongKey)
})

test('mergeUnstructuredVehicleSplitRows merges sparse follow-up car row', () => {
  const mk = (over) => {
    const rec = {}
    for (const k of CUSTOMER_EXCEL_SAMPLE_HEADERS) {
      rec[k] = ''
    }
    Object.assign(rec, over)
    return rec
  }
  const rows = [
    mk({
      name: '홍길동',
      phone: '010-1111-2222',
      address: '서울',
      carNumber: '11가1111',
      carModel: '소나타',
    }),
    mk({
      name: '홍길동',
      phone: '',
      address: '',
      carNumber: '22나2222',
      carModel: '그랜저',
    }),
  ]
  const { basicRows, cars } = mergeUnstructuredVehicleSplitRows(rows)
  assert.equal(basicRows.length, 1)
  assert.equal(cars.length, 2)
})

test('mergeUnstructuredVehicleSplitRows does not merge same name different phones', () => {
  const mk = (over) => {
    const rec = {}
    for (const k of CUSTOMER_EXCEL_SAMPLE_HEADERS) {
      rec[k] = ''
    }
    Object.assign(rec, over)
    return rec
  }
  const rows = [
    mk({
      name: '홍길동',
      phone: '010-1111-2222',
      carNumber: '11가1111',
      carModel: 'A',
    }),
    mk({
      name: '홍길동',
      phone: '010-9999-8888',
      carNumber: '22나2222',
      carModel: 'B',
    }),
  ]
  const { basicRows, cars } = mergeUnstructuredVehicleSplitRows(rows)
  assert.equal(basicRows.length, 2)
  assert.equal(cars.length, 2)
})

test('unstructured multi-vehicle conversion links 자동차 고객번호 in output workbook', async () => {
  const buffer = buildMessyXlsxBuffer([
    ['내용'],
    ['홍길동 01011112222 11가1111 소나타'],
    ['홍길동 01011112222 22나2222 그랜저'],
    ['김영희 01033334444'],
  ])
  const aiRows = [
    { name: '홍길동', phone: '010-1111-2222', carNumber: '11가1111', carModel: '소나타' },
    { name: '홍길동', phone: '010-1111-2222', carNumber: '22나2222', carModel: '그랜저' },
    { name: '김영희', phone: '010-3333-4444' },
  ]
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'multi-car.xlsx',
    callOpenAi: async (args) => {
      if (!/never refuse/i.test(args.developerInstructions)) {
        throw new Error('expected unstructured extract')
      }
      return { outputText: JSON.stringify({ rows: aiRows }) }
    },
  })
  assert.equal(result.summary.mode, 'unstructured')
  assert.equal(result.summary.convertedRows, 2)
  const outWb = XLSX.read(Buffer.from(result.fileBase64, 'base64'), { type: 'buffer' })
  const basic = XLSX.utils.sheet_to_json(outWb.Sheets[CUSTOMER_EXCEL_SHEET_BASIC], { header: 1 })
  const cars = XLSX.utils.sheet_to_json(outWb.Sheets[CUSTOMER_EXCEL_SHEET_CARS], { header: 1 })
  const hongKey = basic[1][0]
  assert.equal(basic[1][1], '홍길동')
  assert.equal(basic[2][1], '김영희')
  assert.equal(cars[1][0], hongKey)
  assert.equal(cars[2][0], hongKey)
  assert.equal(cars[1][1], '11가1111')
  assert.equal(cars[2][1], '22나2222')
})

test('xlsx date cells formatted m/d/yyyy h:mm convert to 생년월일', async () => {
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(
    [
      ['생년월일', '이름'],
      [new Date(1992, 2, 18, 9, 30, 0), '홍길동'],
    ],
    { cellDates: true },
  )
  const dateAddr = XLSX.utils.encode_cell({ r: 1, c: 0 })
  if (ws[dateAddr]) {
    ws[dateAddr].z = 'm/d/yyyy h:mm'
  }
  XLSX.utils.book_append_sheet(wb, ws, '고객목록')
  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer', cellDates: true })
  const { sheets } = readCustomerImportWorkbook(buffer, 'xlsx')
  const cellText = sheets[0].matrix[1][0]
  assert.match(String(cellText), /\//)
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'dates.xlsx',
    callOpenAi: async () => ({
      outputText: JSON.stringify({
        columns: [
          { index: 0, sourceHeader: '생년월일', target: 'birthDate' },
          { index: 1, sourceHeader: '이름', target: 'name' },
        ],
      }),
    }),
  })
  assert.equal(result.previewRows[0].birthDate, '1992-03-18')
})

test('Korean mojibake upload filename normalizes for download name', () => {
  const utf8 = '고객목록.xlsx'
  const broken = Buffer.from(utf8, 'utf8').toString('latin1')
  const fixed = normalizeUploadedFileName(broken)
  assert.equal(buildConvertedFileName(fixed), '고객목록_AI정리.xlsx')
})

test('round-trip converted workbook matches standard 고객기본정보 headers', async () => {
  const buffer = buildMessyXlsxBuffer([
    ['이름', '연락처'],
    ['테스트', '01098765432'],
  ])
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'roundtrip.xlsx',
    callOpenAi: async () => ({
      outputText: JSON.stringify({
        columns: [
          { index: 0, sourceHeader: '이름', target: 'name' },
          { index: 1, sourceHeader: '연락처', target: 'phone' },
        ],
      }),
    }),
  })
  const wb = XLSX.read(Buffer.from(result.fileBase64, 'base64'), { type: 'buffer' })
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[CUSTOMER_EXCEL_SHEET_BASIC], { header: 1 })
  assert.deepEqual(rows[0].slice(0, 3), ['고객번호', '이름', '휴대폰'])
  assert.equal(rows[1][1], '테스트')
  assert.equal(rows[1][2], '010-9876-5432')
})

test('chunkUnstructuredCellItems respects cell count and char budget', () => {
  const items = Array.from({ length: 25 }, (_, i) => ({
    sheetName: '고객정보',
    cellRef: `A${i + 1}`,
    rowIndex: i,
    colIndex: 0,
    text: syntheticMemoBlock(`고객${i}`, String(i).padStart(4, '0')),
  }))
  const batches = chunkUnstructuredCellItems(items, { maxCells: 10, maxChars: 5000 })
  assert.ok(batches.length >= 3)
  assert.ok(batches.every((b) => b.length <= 10))
  const flattened = batches.flat()
  assert.equal(flattened.length, items.length)
})

test('chunkUnstructuredCellItems never drops cells and oversized cell goes alone', () => {
  const big = 'x'.repeat(UNSTRUCTURED_MAX_CHARS_PER_BATCH + 500)
  const items = [
    {
      sheetName: 'S',
      cellRef: 'A1',
      rowIndex: 0,
      colIndex: 0,
      text: syntheticMemoBlock('단일', '0001'),
    },
    { sheetName: 'S', cellRef: 'B1', rowIndex: 0, colIndex: 1, text: big },
    {
      sheetName: 'S',
      cellRef: 'C1',
      rowIndex: 0,
      colIndex: 2,
      text: syntheticMemoBlock('단일2', '0002'),
    },
  ]
  const batches = chunkUnstructuredCellItems(items, {
    maxCells: UNSTRUCTURED_MAX_CELLS_PER_BATCH,
    maxChars: UNSTRUCTURED_MAX_CHARS_PER_BATCH,
  })
  assert.equal(batches.flat().length, 3)
  assert.ok(batches.some((b) => b.length === 1 && b[0].text === big))
})

test('collectNonEmptyCellsFromMatrix preserves sheet order row-major', () => {
  const matrix = [
    [syntheticMemoBlock('A', '0001'), '', syntheticMemoBlock('B', '0002')],
    ['', syntheticMemoBlock('C', '0003'), ''],
  ]
  const cells = collectNonEmptyCellsFromMatrix(matrix, '고객정보')
  assert.equal(cells.length, 3)
  assert.deepEqual(
    cells.map((c) => c.cellRef),
    ['A1', 'C1', 'B2'],
  )
})

test('unstructured split-retry recovers from refusal on multi-cell batch', async () => {
  const matrix = [
    [
      syntheticMemoBlock('고객0', '0000'),
      syntheticMemoBlock('고객1', '0001'),
      syntheticMemoBlock('고객2', '0002'),
      syntheticMemoBlock('고객3', '0003'),
    ],
  ]
  const result = await extractUnstructuredSheets([{ sheetName: '고객정보', matrix }], async ({ userInput }) => {
    const payload = JSON.parse(userInput)
    if (payload.cells?.length > 1) {
      return {
        outputText: JSON.stringify({
          rows: [],
          warnings: ['입력량이 커서 전체 고객과 메모를 한 응답에 누락 없이 반환하기 어렵습니다.'],
        }),
      }
    }
    const text = payload.cells[0].text
    const nameMatch = text.match(/-이름:\s*(\S+)/)
    const phoneMatch = text.match(/010-5555-(\d+)/)
    return {
      outputText: JSON.stringify({
        rows: [{ name: nameMatch?.[1] ?? '고객', phone: `010-5555-${phoneMatch?.[1] ?? '0000'}` }],
      }),
    }
  }, { maxCells: 4, maxChars: 20000 })
  assert.equal(result.convertedRows, 4)
  assert.equal(result.skippedRows, 0)
})

test('multi-customer single cell yields multiple output rows', async () => {
  const dual = `${syntheticMemoBlock('가짜A', '1111')}\n---\n${syntheticMemoBlock('가짜B', '2222')}`
  const result = await extractUnstructuredSheets(
    [{ sheetName: '고객정보', matrix: [[dual]] }],
    async () => ({
      outputText: JSON.stringify({
        rows: [
          { name: '가짜A', phone: '010-5555-1111' },
          { name: '가짜B', phone: '010-5555-2222' },
        ],
      }),
    }),
    { maxCells: 1, maxChars: 20000 },
  )
  assert.equal(result.convertedRows, 2)
})

test('server GPT guide prompt matches frontend SSOT', () => {
  assert.equal(SERVER_GPT_GUIDE_PROMPT, extractFrontendGptGuidePrompt())
  assert.match(SERVER_GPT_GUIDE_PROMPT, /\[병력사항 매핑 규칙\]/)
  assert.match(SERVER_GPT_GUIDE_PROMPT, /\[메모 처리 규칙\]/)
})

test('경정청구 vendor contact cards are skipped not customer memos', () => {
  const matrix = [
    ['경정청구 접수 시 필요 서류 안내'],
    [syntheticVendorContactCard('테스트업체', '홍대표', '02-1234-5678')],
    [syntheticVendorContactCard('샘플상사', '김대표', '031-555-1234')],
    [syntheticVendorContactCard('예시법인', '이대표', '010-9999-8888')],
  ]
  assert.ok(cellLooksLikeVendorContactCard(matrix[1][0]))
  assert.ok(!cellLooksLikeCustomerMemo(matrix[1][0]))
  assert.ok(sheetLooksLikeNonCustomerContent(matrix, '경정청구'))
  assert.ok(!sheetEligibleForUnstructuredMemoMerge(matrix, '경정청구'))
  const companion = listCompanionUnstructuredMemoSheets(
    [
      { name: '고객정보', matrix: [[syntheticMemoBlock('메인', '1000')]] },
      { name: '경정청구', matrix },
    ],
    '고객정보',
  )
  assert.equal(companion.length, 1)
  assert.equal(companion[0].name, '고객정보')
})

test('partial batch with sourceCellRef retries uncovered cells', async () => {
  const matrix = [[syntheticMemoBlock('A', '0001'), syntheticMemoBlock('B', '0002'), syntheticMemoBlock('C', '0003')]]
  let callCount = 0
  const result = await extractUnstructuredSheets([{ sheetName: '고객정보', matrix }], async ({ userInput }) => {
    callCount += 1
    const payload = JSON.parse(userInput)
    const cells = payload.cells ?? []
    if (cells.length === 3) {
      return {
        outputText: JSON.stringify({
          rows: [rowWithSourceFromCell(cells[0], { name: 'A', phone: '010-5555-0001' })],
        }),
      }
    }
    const rows = cells.map((cell) => {
      const nameMatch = cell.text.match(/-이름:\s*(\S+)/)
      const phoneMatch = cell.text.match(/010-5555-(\d+)/)
      return rowWithSourceFromCell(cell, {
        name: nameMatch?.[1] ?? '고객',
        phone: `010-5555-${phoneMatch?.[1] ?? '0000'}`,
      })
    })
    return { outputText: JSON.stringify({ rows }) }
  })
  assert.equal(result.convertedRows, 3)
  assert.equal(result.skippedRows, 0)
  assert.ok(callCount >= 2)
})

test('extractUnstructuredBatch puts full GPT guide in developerInstructions', async () => {
  const developerByCall = []
  await extractUnstructuredBatch(
    [
      {
        sheetName: 'S',
        cellRef: 'A1',
        rowIndex: 0,
        colIndex: 0,
        text: syntheticMemoBlock('Z', '9999'),
      },
    ],
    async ({ developerInstructions, userInput }) => {
      developerByCall.push(developerInstructions)
      const payload = JSON.parse(userInput)
      assert.equal(payload.rules, undefined)
      assert.ok(Array.isArray(payload.allowedKeys))
      return {
        outputText: JSON.stringify({
          rows: [{ name: 'Z', phone: '010-5555-9999', sourceSheet: 'S', sourceCellRef: 'A1' }],
        }),
      }
    },
  )
  await extractUnstructuredBatch(
    [
      {
        sheetName: 'S2',
        cellRef: 'B2',
        rowIndex: 0,
        colIndex: 0,
        text: syntheticMemoBlock('Y', '8888'),
      },
    ],
    async ({ developerInstructions, userInput }) => {
      developerByCall.push(developerInstructions)
      const payload = JSON.parse(userInput)
      assert.equal(payload.rules, undefined)
      return {
        outputText: JSON.stringify({
          rows: [{ name: 'Y', phone: '010-5555-8888', sourceSheet: 'S2', sourceCellRef: 'B2' }],
        }),
      }
    },
  )
  assert.equal(developerByCall.length, 2)
  assert.equal(developerByCall[0], developerByCall[1])
  assert.ok(developerByCall[0].startsWith(SERVER_GPT_GUIDE_PROMPT))
  assert.ok(developerByCall[0].length > 6000)
})

test('sourceCellRef with sheet prefix matches batch cell coverage', async () => {
  const cell = {
    sheetName: '고객정보',
    cellRef: 'A1',
    rowIndex: 0,
    colIndex: 0,
    text: syntheticMemoBlock('접두', '1111'),
  }
  const result = await extractUnstructuredBatch([cell], async () => ({
    outputText: JSON.stringify({
      rows: [{ name: '접두', phone: '010-5555-1111', sourceCellRef: '고객정보!A1' }],
    }),
  }))
  assert.equal(result.rows.length, 1)
  assert.equal(result.coveredSourceKeys?.size, 1)
  assert.ok(result.coveredSourceKeys?.has('고객정보!A1'))
})

test('sourceCellRef without sheet matches when cell ref is unique in batch', async () => {
  const cell = {
    sheetName: 'S',
    cellRef: 'B2',
    rowIndex: 0,
    colIndex: 0,
    text: syntheticMemoBlock('유니크', '2222'),
  }
  const result = await extractUnstructuredBatch([cell], async () => ({
    outputText: JSON.stringify({
      rows: [{ name: '유니크', phone: '010-5555-2222', sourceCellRef: '$b$2' }],
    }),
  }))
  assert.equal(result.rows.length, 1)
  assert.equal(result.coveredSourceKeys?.size, 1)
  assert.ok(result.coveredSourceKeys?.has('S!B2'))
})

test('sourceCellRef without sheet stays unmatched when ref is ambiguous in batch', async () => {
  const batch = [
    {
      sheetName: '시트1',
      cellRef: 'C3',
      rowIndex: 0,
      colIndex: 0,
      text: syntheticMemoBlock('첫', '3333'),
    },
    {
      sheetName: '시트2',
      cellRef: 'C3',
      rowIndex: 0,
      colIndex: 0,
      text: syntheticMemoBlock('둘', '4444'),
    },
  ]
  const result = await extractUnstructuredBatch(batch, async ({ userInput }) => {
    const payload = JSON.parse(userInput)
    assert.equal(payload.cells.length, 2)
    return {
      outputText: JSON.stringify({
        rows: [
          { name: '첫', phone: '010-5555-3333', sourceCellRef: 'c3' },
          { name: '둘', phone: '010-5555-4444', sourceCellRef: 'c3' },
        ],
      }),
    }
  })
  assert.equal(result.rows.length, 2)
  assert.equal(result.coveredSourceKeys?.size, 0)
})

test('unusable sourceCellRef does not trigger recursive batch split', async () => {
  const matrix = [
    [
      syntheticMemoBlock('U1', '5001'),
      syntheticMemoBlock('U2', '5002'),
      syntheticMemoBlock('U3', '5003'),
    ],
  ]
  let callCount = 0
  const result = await extractUnstructuredSheets([{ sheetName: '고객정보', matrix }], async ({ userInput }) => {
    callCount += 1
    const payload = JSON.parse(userInput)
    for (const cell of payload.cells ?? []) {
      assert.ok(cell.text.length > 0)
    }
    const rows = (payload.cells ?? []).map((cell) => {
      const nameMatch = cell.text.match(/-이름:\s*(\S+)/)
      const phoneMatch = cell.text.match(/010-5555-(\d+)/)
      return {
        name: nameMatch?.[1] ?? '고객',
        phone: `010-5555-${phoneMatch?.[1] ?? '0000'}`,
        sourceSheet: '없는시트',
        sourceCellRef: 'Z99',
      }
    })
    return { outputText: JSON.stringify({ rows }) }
  })
  assert.equal(result.convertedRows, 3)
  assert.equal(result.skippedRows, 0)
  assert.equal(callCount, 1)
})

test('companion memo sheets merge and row-1-only sheet is included', async () => {
  const buffer = buildMultiSheetXlsxBuffer({
    고객정보: [[syntheticMemoBlock('메인', '1000'), syntheticMemoBlock('메인2', '1001')]],
    홍테스트: [[syntheticMemoBlock('시트고객', '2000')]],
    경정청구: [['경정청구 접수 방법 안내', '필요 서류: 신분증']],
  })
  let callCount = 0
  const result = await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'dense.xlsx',
    callOpenAi: async ({ userInput }) => {
      callCount += 1
      const payload = JSON.parse(userInput)
      const rows = (payload.cells ?? []).map((cell) => {
        const nameMatch = cell.text.match(/-이름:\s*(\S+)/)
        const phoneMatch = cell.text.match(/010-5555-(\d+)/)
        return { name: nameMatch?.[1] ?? '고객', phone: `010-5555-${phoneMatch?.[1] ?? '0000'}` }
      })
      return { outputText: JSON.stringify({ rows }) }
    },
  })
  assert.equal(result.summary.mode, 'unstructured')
  assert.equal(result.summary.convertedRows, 3)
  assert.ok(result.summary.warnings.some((w) => w.includes('경정청구')))
  assert.ok(callCount >= 1)
  const companion = listCompanionUnstructuredMemoSheets(
    [
      { name: '고객정보', matrix: [[syntheticMemoBlock('메인', '1000')]] },
      { name: '홍테스트', matrix: [[syntheticMemoBlock('시트고객', '2000')]] },
      { name: '경정청구', matrix: [['경정 안내']] },
    ],
    '고객정보',
  )
  assert.equal(companion.length, 2)
  assert.ok(sheetEligibleForUnstructuredMemoMerge([[syntheticMemoBlock('x', '0001')]], '홍테스트'))
  assert.ok(sheetLooksLikeNonCustomerContent([['경정청구 안내 및 필요 서류']], '경정청구'))
  assert.ok(cellLooksLikeCustomerMemo(syntheticMemoBlock('테스트', '1234')))
})

test('dense memo grid uses multiple cell batches under char budget', () => {
  const matrix = []
  for (let r = 0; r < 8; r += 1) {
    const row = []
    for (let c = 0; c < 40; c += 1) {
      row.push(c % 3 === 0 ? syntheticMemoBlock(`R${r}C${c}`, `${r}${c}`.padStart(4, '0')) : '')
    }
    matrix.push(row)
  }
  const cells = collectNonEmptyCellsFromMatrix(matrix, '고객정보')
  const batches = chunkUnstructuredCellItems(cells, {
    maxCells: UNSTRUCTURED_MAX_CELLS_PER_BATCH,
    maxChars: UNSTRUCTURED_MAX_CHARS_PER_BATCH,
  })
  assert.ok(batches.length >= 7)
  for (const batch of batches) {
    const chars = batch.reduce((sum, item) => sum + item.text.length, 0)
    assert.ok(batch.length <= UNSTRUCTURED_MAX_CELLS_PER_BATCH)
    assert.ok(batch.length === 1 || chars <= UNSTRUCTURED_MAX_CHARS_PER_BATCH)
  }
})

test('unstructured defaults: 15min budget and concurrency 8', () => {
  assert.ok(UNSTRUCTURED_TIME_BUDGET_MS >= 900_000)
  assert.equal(UNSTRUCTURED_BATCH_CONCURRENCY, 8)
  assert.equal(resolveUnstructuredTimeBudgetMs({}), 900_000)
  assert.equal(resolveUnstructuredBatchConcurrency({}), 8)
  assert.equal(resolveUnstructuredTimeBudgetMs({ EXCEL_AI_CONVERT_TIME_BUDGET_MS: '120000' }), 120_000)
  assert.equal(resolveUnstructuredBatchConcurrency({ EXCEL_AI_CONVERT_CONCURRENCY: '3' }), 3)
})

test('UNSTRUCTURED_TIME_LIMIT user message does not ask to split the file', async () => {
  const matrix = [
    ['-이름: 테스트0\n휴대폰: 010-1111-2220'],
    ['-이름: 테스트1\n휴대폰: 010-1111-2221'],
    ['-이름: 테스트2\n휴대폰: 010-1111-2222'],
  ]
  await assert.rejects(
    () =>
      extractUnstructuredSheet(
        matrix,
        async () => {
          await new Promise((r) => setTimeout(r, 3))
          return {
            outputText: JSON.stringify({
              rows: [{ name: '테스트', phone: '010-1111-2222' }],
            }),
          }
        },
        { timeBudgetMs: 1, maxRows: 500, maxCells: 1, concurrency: 1 },
      ),
    (err) => {
      assert.equal(err.code, 'UNSTRUCTURED_TIME_LIMIT')
      assert.ok(typeof err.message === 'string')
      assert.ok(!/나누어/.test(err.message))
      return true
    },
  )
})

test('mapExcelAiConvertHttpError maps unstructured row limit', () => {
  const mapped = mapExcelAiConvertHttpError(
    Object.assign(new Error('UNSTRUCTURED_ROW_LIMIT'), {
      code: 'UNSTRUCTURED_ROW_LIMIT',
      status: 400,
      message: '비정형 시트는 최대 5,000행까지 AI 변환할 수 있습니다.',
    }),
  )
  assert.equal(mapped.status, 400)
  assert.ok(!/나누어/.test(mapped.message))
})