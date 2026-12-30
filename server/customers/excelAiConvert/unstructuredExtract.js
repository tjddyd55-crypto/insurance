import { CUSTOMER_EXCEL_STANDARD_KEYS } from './columnSsot.js'
import { CUSTOMER_EXCEL_GPT_GUIDE_PROMPT } from './customerExcelGptGuidePrompt.js'
import { cellToString, isEmptyPlaceholder, normalizeFieldByKey, normalizePhoneValue } from './normalizeValues.js'
import { recordHasCarDetails } from './tabularTransform.js'
import {
  chunkUnstructuredCellItems,
  collectNonEmptyCellsFromMatrix,
  collectNonEmptyCellsFromSheets,
  UNSTRUCTURED_MAX_CHARS_PER_BATCH,
  UNSTRUCTURED_MAX_CELLS_PER_BATCH,
  UNSTRUCTURED_MAX_OUTPUT_TOKENS,
} from './unstructuredChunking.js'

export {
  chunkUnstructuredCellItems,
  collectNonEmptyCellsFromMatrix,
  collectNonEmptyCellsFromSheets,
  columnIndexToCellLetter,
  UNSTRUCTURED_MAX_CELLS_PER_BATCH,
  UNSTRUCTURED_MAX_CHARS_PER_BATCH,
  UNSTRUCTURED_MAX_OUTPUT_TOKENS,
} from './unstructuredChunking.js'

/** @deprecated row-based batching; kept for tests referencing the constant */
export const UNSTRUCTURED_BATCH_SIZE = 20
/** @deprecated use EXCEL_AI_CONVERT_MAX_ROWS via options.maxRows */
export const UNSTRUCTURED_MAX_SOURCE_ROWS = 5000
/** Async jobs + generous per-request timeouts; sync endpoint may share the same budget */
export const UNSTRUCTURED_TIME_BUDGET_MS = 900_000
export const UNSTRUCTURED_BATCH_CONCURRENCY = 8
export const UNSTRUCTURED_MAX_BATCH_CONCURRENCY = 8
export const UNSTRUCTURED_SPLIT_RETRY_MAX_DEPTH = 6

const MIN_TIME_BUDGET_MS = 60_000

/**
 * @param {typeof process.env} [env]
 */
export function resolveUnstructuredTimeBudgetMs(env = process.env) {
  const raw = Number(env.EXCEL_AI_CONVERT_TIME_BUDGET_MS)
  if (Number.isFinite(raw) && raw > 0) {
    return Math.max(MIN_TIME_BUDGET_MS, Math.floor(raw))
  }
  return UNSTRUCTURED_TIME_BUDGET_MS
}

/**
 * @param {typeof process.env} [env]
 */
export function resolveUnstructuredBatchConcurrency(env = process.env) {
  const raw = Number(env.EXCEL_AI_CONVERT_CONCURRENCY)
  if (Number.isFinite(raw) && raw >= 1) {
    return Math.min(UNSTRUCTURED_MAX_BATCH_CONCURRENCY, Math.floor(raw))
  }
  return UNSTRUCTURED_BATCH_CONCURRENCY
}

const CAR_FIELD_KEYS = new Set(['carNumber', 'carModel', 'carYear', 'renewalDate', 'carType', 'insuranceCompany'])

const UNSTRUCTURED_SERVER_OUTPUT_CONTRACT = `[서버 자동 변환 — 출력 계약]
위 GPT 지시문의 매핑·형식·추측 금지·원본 보존 규칙을 그대로 따른다.
단, 이 요청은 서버가 이미 셀 단위로 나눈 배치이므로:
- 입력을 거부하거나 사용자에게 나누어 보내라고 요청하지 말 것
- 제공된 모든 셀을 변환할 것
- 최종 XLSX 대신 JSON만 반환: { "rows": [...], "warnings"?: string[] }
- rows 항목은 allowedKeys + memo 만 사용 (표준 워크북은 서버가 생성)
- 출력 행마다 sourceSheet(입력 sheet)와 sourceCellRef(입력 cellRef)를 반드시 포함
- 한 셀에서 여러 고객으로 쪼갠 경우 같은 sourceCellRef를 공유
- 서로 다른 고객을 임의 병합·중복 제거하지 말 것
- 한 셀 = 기본 1고객; 한 셀에 별개 고객이 여러 명이면 여러 행으로 분리`

const UNSTRUCTURED_DEVELOPER_INSTRUCTIONS = `${CUSTOMER_EXCEL_GPT_GUIDE_PROMPT}

${UNSTRUCTURED_SERVER_OUTPUT_CONTRACT}

Operational constraints: never refuse; convert every input cell; JSON output only; include sourceSheet and sourceCellRef on each row.
Do not invent identifiers not present in source text.`

const REFUSAL_WARNING_PATTERNS = [
  /나누어\s*보내/i,
  /입력량이\s*커서/i,
  /변환\s*결과를\s*생성하지\s*않/i,
  /누락\s*없이\s*반환하기\s*어렵/i,
  /전체\s*고객.*한\s*응답/i,
]

function digitsOnly(value) {
  return cellToString(value).replace(/\D/g, '')
}

function isCellItemBatch(batch) {
  return batch.length > 0 && typeof batch[0] === 'object' && batch[0] !== null && 'text' in batch[0] && 'cellRef' in batch[0]
}

function batchCellDigitStrings(batch) {
  const cells = []
  if (isCellItemBatch(batch)) {
    for (const item of batch) {
      const d = digitsOnly(item.text)
      if (d.length >= 4) {
        cells.push(d)
      }
    }
    return cells
  }
  for (const row of batch) {
    if (!Array.isArray(row)) {
      continue
    }
    for (const cell of row) {
      const d = digitsOnly(cell)
      if (d.length >= 4) {
        cells.push(d)
      }
    }
  }
  return cells
}

function rowDigitConcat(batch) {
  if (isCellItemBatch(batch)) {
    return batch
      .map((item) => item.text)
      .join('')
      .replace(/\D/g, '')
  }
  return batch
    .map((row) => (Array.isArray(row) ? row.map((c) => cellToString(c)).join('') : ''))
    .join('')
    .replace(/\D/g, '')
}

function digitPatternMatchesSource(pattern, batch) {
  const normalized = digitsOnly(pattern)
  if (!normalized || normalized.length < 4) {
    return true
  }
  const variants = new Set([normalized])
  if (normalized.startsWith('0')) {
    variants.add(normalized.replace(/^0+/, ''))
  }
  const rowDigits = rowDigitConcat(batch)
  if ([...variants].some((v) => v.length >= 4 && rowDigits.includes(v))) {
    return true
  }
  const cellStrings = batchCellDigitStrings(batch)
  return [...variants].some((v) => cellStrings.some((cell) => cell.includes(v)))
}

function batchPlainText(batch) {
  if (isCellItemBatch(batch)) {
    return batch
      .map((item) => item.text)
      .join(' ')
      .replace(/\s+/g, '')
  }
  return batch
    .map((row) => (Array.isArray(row) ? row.map((c) => cellToString(c)).join(' ') : ''))
    .join(' ')
    .replace(/\s+/g, '')
}

function nameAppearsInBatch(name, batch) {
  const n = cellToString(name).trim().replace(/\s+/g, '')
  if (!n) {
    return true
  }
  const hay = batchPlainText(batch)
  return hay.includes(n)
}

function looksFabricated(row, batch) {
  const phone = digitsOnly(row.phone)
  const ssn = digitsOnly(row.ssn)
  const hasPhone = phone.length >= 10
  const hasSsn = ssn.length >= 13
  if (hasPhone && !digitPatternMatchesSource(phone, batch)) {
    return true
  }
  if (hasSsn && !digitPatternMatchesSource(ssn, batch)) {
    return true
  }
  if (row.name?.trim() && !nameAppearsInBatch(row.name, batch) && !hasPhone && !hasSsn) {
    return true
  }
  return false
}

function antiHallucinationFilter(sourceBatch, aiRows) {
  const warnings = []
  const rows = []
  for (const row of aiRows) {
    if (looksFabricated(row, sourceBatch)) {
      warnings.push('원본에 없는 전화·주민번호 패턴이 감지되어 해당 행을 제외했습니다.')
      continue
    }
    if (row.name?.trim() && !nameAppearsInBatch(row.name, sourceBatch)) {
      warnings.push(`추출된 이름(${row.name})이 원본 텍스트에서 확인되지 않습니다.`)
    }
    rows.push(row)
  }
  if (rows.length !== aiRows.length) {
    warnings.push('일부 행이 원본 데이터와 일치하지 않아 제외되었습니다.')
  }
  return { rows, warnings }
}

const ROW_HELPER_KEYS = new Set(['sourceSheet', 'sourceCellRef', 'sheet', 'cellRef'])

function normalizeExcelCellRef(cellRef) {
  const r = cellToString(cellRef).trim()
  if (!r) {
    return ''
  }
  return r.replace(/\$/g, '').toUpperCase()
}

function sourceCellKey(sheet, cellRef) {
  const s = cellToString(sheet).trim()
  const r = normalizeExcelCellRef(cellRef)
  if (!s || !r) {
    return ''
  }
  return `${s}!${r}`
}

/**
 * @returns {{ sheet: string, cellRef: string }}
 */
function parseRowSourceFields(row) {
  let sheet = cellToString(row?.sourceSheet ?? row?.sheet).trim()
  let refRaw = cellToString(row?.sourceCellRef ?? row?.cellRef).trim()
  if (!refRaw) {
    return { sheet: '', cellRef: '' }
  }
  const bang = refRaw.lastIndexOf('!')
  if (bang >= 0) {
    const refSheet = refRaw.slice(0, bang).trim()
    refRaw = refRaw.slice(bang + 1)
    if (!sheet && refSheet) {
      sheet = refSheet
    }
  }
  return { sheet, cellRef: normalizeExcelCellRef(refRaw) }
}

/**
 * @param {import('./unstructuredChunking.js').UnstructuredCellItem[]} batch
 */
function buildBatchRefIndex(batch) {
  /** @type {Map<string, number>} */
  const refCounts = new Map()
  /** @type {Set<string>} */
  const allKeys = new Set()
  for (const item of batch) {
    const key = sourceCellKey(item.sheetName, item.cellRef)
    if (key) {
      allKeys.add(key)
    }
    const ref = normalizeExcelCellRef(item.cellRef)
    if (ref) {
      refCounts.set(ref, (refCounts.get(ref) ?? 0) + 1)
    }
  }
  /** @type {Map<string, string>} */
  const refToKey = new Map()
  for (const item of batch) {
    const ref = normalizeExcelCellRef(item.cellRef)
    if (!ref || refCounts.get(ref) !== 1) {
      continue
    }
    const key = sourceCellKey(item.sheetName, item.cellRef)
    if (key) {
      refToKey.set(ref, key)
    }
  }
  return { allKeys, refToKey }
}

/**
 * @param {Record<string, unknown>} row
 * @param {{ allKeys: Set<string>, refToKey: Map<string, string> }} batchIndex
 */
function resolveRowSourceKey(row, batchIndex) {
  const { sheet, cellRef } = parseRowSourceFields(row)
  if (!cellRef) {
    return ''
  }
  if (sheet) {
    const key = sourceCellKey(sheet, cellRef)
    return batchIndex.allKeys.has(key) ? key : ''
  }
  return batchIndex.refToKey.get(cellRef) ?? ''
}

/**
 * @param {unknown[][] | import('./unstructuredChunking.js').UnstructuredCellItem[]} batch
 */
function coveredSourceKeysFromRawRows(rawRows, batch) {
  /** @type {Set<string>} */
  const covered = new Set()
  const batchIndex = isCellItemBatch(batch) ? buildBatchRefIndex(batch) : null
  for (const r of rawRows) {
    if (batchIndex) {
      const key = resolveRowSourceKey(r, batchIndex)
      if (key) {
        covered.add(key)
      }
      continue
    }
    const { sheet, cellRef } = parseRowSourceFields(r)
    const key = sourceCellKey(sheet, cellRef)
    if (key) {
      covered.add(key)
    }
  }
  return covered
}

/**
 * @param {import('./unstructuredChunking.js').UnstructuredCellItem[]} batch
 */
function sourceRefsUsableForBatch(batch, coveredKeys) {
  if (!isCellItemBatch(batch) || !coveredKeys?.size) {
    return false
  }
  const batchKeys = new Set(batch.map((item) => sourceCellKey(item.sheetName, item.cellRef)))
  for (const key of coveredKeys) {
    if (batchKeys.has(key)) {
      return true
    }
  }
  return false
}

function convertedSourceCellCount(batch, result, coveredKeys) {
  if (isCellItemBatch(batch) && sourceRefsUsableForBatch(batch, coveredKeys)) {
    return coveredKeys.size
  }
  if (result.rows.length > 0) {
    return isCellItemBatch(batch) ? batch.length : result.rows.length
  }
  return 0
}

function uncoveredCellItems(batch, coveredKeys) {
  if (!isCellItemBatch(batch)) {
    return []
  }
  return batch.filter((item) => !coveredKeys.has(sourceCellKey(item.sheetName, item.cellRef)))
}

function normalizeExtractedRows(rawRows) {
  /** @type {Record<string, string>[]} */
  const normalized = []
  for (const r of rawRows) {
    const record = {}
    for (const key of CUSTOMER_EXCEL_STANDARD_KEYS) {
      record[key] = ''
    }
    for (const key of CUSTOMER_EXCEL_STANDARD_KEYS) {
      const raw = r?.[key]
      if (isEmptyPlaceholder(raw)) {
        continue
      }
      record[key] = normalizeFieldByKey(key, raw, record.ssn)
    }
    for (const [key, raw] of Object.entries(r ?? {})) {
      if (CUSTOMER_EXCEL_STANDARD_KEYS.includes(key) || ROW_HELPER_KEYS.has(key)) {
        continue
      }
      if (isEmptyPlaceholder(raw)) {
        continue
      }
      const fragment = `${key}: ${cellToString(raw).trim()}`
      record.memo = record.memo.trim() ? `${record.memo.trim()} / ${fragment}` : fragment
    }
    const extraMemo = cellToString(r?.memo).trim()
    if (extraMemo) {
      record.memo = record.memo.trim() ? `${record.memo.trim()} / ${extraMemo}` : extraMemo
    }
    if (record.name || record.phone || record.ssn) {
      normalized.push(record)
    }
  }
  return normalized
}

function batchFailureWarnings(warnings) {
  if (!warnings?.length) {
    return false
  }
  return warnings.some((w) => REFUSAL_WARNING_PATTERNS.some((re) => re.test(String(w))))
}

function batchLooksFailed(batch, result, coveredKeys) {
  if (!result.rows.length) {
    return true
  }
  if (batchLooksUnparsed(result)) {
    return true
  }
  if (batch.length > 1 && batchFailureWarnings(result.warnings)) {
    return true
  }
  if (isCellItemBatch(batch) && sourceRefsUsableForBatch(batch, coveredKeys)) {
    const uncovered = uncoveredCellItems(batch, coveredKeys)
    if (uncovered.length > 0) {
      return true
    }
  }
  return false
}

function batchLooksUnparsed(result) {
  return result.warnings?.some((w) => String(w).includes('AI 응답을 해석하지 못했습니다'))
}

function cellFailureLabel(batch) {
  const item = batch[0]
  if (isCellItemBatch(batch) && item) {
    return `${item.sheetName}!${item.cellRef}`
  }
  return '알 수 없는 위치'
}

/**
 * @param {unknown[][] | import('./unstructuredChunking.js').UnstructuredCellItem[]} batch
 * @param {(args: object) => Promise<{ outputText: string }>} callOpenAi
 * @param {{ batchIndex?: number }} [callMeta]
 */
export async function extractUnstructuredBatch(batch, callOpenAi, callMeta = {}) {
  const cellBatch = isCellItemBatch(batch)
  const allowedRowKeys = [...CUSTOMER_EXCEL_STANDARD_KEYS, 'memo', 'sourceSheet', 'sourceCellRef']
  const payload = cellBatch
    ? JSON.stringify({
        cells: batch.map((item) => ({
          sheet: item.sheetName,
          cellRef: item.cellRef,
          text: item.text,
        })),
        allowedKeys: allowedRowKeys,
      })
    : JSON.stringify({
        rows: batch.slice(0, UNSTRUCTURED_BATCH_SIZE),
        allowedKeys: allowedRowKeys,
      })
  const { outputText } = await callOpenAi({
    developerInstructions: UNSTRUCTURED_DEVELOPER_INSTRUCTIONS,
    userInput: payload,
    requestOptions: { maxOutputTokens: UNSTRUCTURED_MAX_OUTPUT_TOKENS },
    excelCallMeta: callMeta.batchIndex != null ? { batchIndex: callMeta.batchIndex } : undefined,
  })
  let parsed
  try {
    parsed = JSON.parse(outputText)
  } catch {
    return { rows: [], warnings: ['AI 응답을 해석하지 못했습니다.'] }
  }
  const rawRows = Array.isArray(parsed?.rows) ? parsed.rows : []
  const coveredSourceKeys = coveredSourceKeysFromRawRows(rawRows, batch)
  const normalized = normalizeExtractedRows(rawRows)
  const { rows, warnings } = antiHallucinationFilter(batch, normalized)
  return {
    rows,
    coveredSourceKeys,
    warnings: [...warnings, ...(Array.isArray(parsed?.warnings) ? parsed.warnings : [])],
  }
}

/**
 * @param {import('./unstructuredChunking.js').UnstructuredCellItem[]} batch
 */
function throwIfTimeBudgetExceeded(startedAt, timeBudgetMs) {
  if (Date.now() - startedAt > timeBudgetMs) {
    throw Object.assign(new Error('UNSTRUCTURED_TIME_LIMIT'), {
      code: 'UNSTRUCTURED_TIME_LIMIT',
      status: 400,
      message:
        '비정형 시트 AI 변환이 제한 시간 안에 끝나지 않았습니다. 잠시 후 다시 시도해 주세요.',
    })
  }
}

function mergeCoveredKeySets(...sets) {
  const merged = new Set()
  for (const s of sets) {
    if (!s) {
      continue
    }
    for (const k of s) {
      merged.add(k)
    }
  }
  return merged
}

/**
 * @param {import('./unstructuredChunking.js').UnstructuredCellItem[]} batch
 */
export async function extractUnstructuredBatchWithRetry(batch, callOpenAi, depth = 0, timing = {}) {
  const { startedAt = Date.now(), timeBudgetMs = resolveUnstructuredTimeBudgetMs(), batchIndex } = timing
  throwIfTimeBudgetExceeded(startedAt, timeBudgetMs)

  const result = await extractUnstructuredBatch(batch, callOpenAi, { batchIndex })
  let coveredKeys = result.coveredSourceKeys ?? new Set()

  if (isCellItemBatch(batch) && sourceRefsUsableForBatch(batch, coveredKeys)) {
    const uncovered = uncoveredCellItems(batch, coveredKeys)
    if (uncovered.length > 0 && uncovered.length < batch.length && depth < UNSTRUCTURED_SPLIT_RETRY_MAX_DEPTH) {
      const retry = await extractUnstructuredBatchWithRetry(uncovered, callOpenAi, depth + 1, timing)
      return {
        rows: [...result.rows, ...retry.rows],
        warnings: [...result.warnings, ...retry.warnings],
        coveredSourceKeys: mergeCoveredKeySets(coveredKeys, retry.coveredSourceKeys),
      }
    }
  }

  if (!batchLooksFailed(batch, result, coveredKeys)) {
    const convertedCount = convertedSourceCellCount(batch, result, coveredKeys)
    return { ...result, coveredSourceKeys: coveredKeys, convertedSourceCells: convertedCount }
  }
  if (batch.length <= 1 || depth >= UNSTRUCTURED_SPLIT_RETRY_MAX_DEPTH) {
    const extra = []
    if (batch.length <= 1 && !result.rows.length) {
      extra.push(`셀 ${cellFailureLabel(batch)}에서 고객 정보를 추출하지 못했습니다.`)
    } else if (isCellItemBatch(batch) && sourceRefsUsableForBatch(batch, coveredKeys)) {
      const uncovered = uncoveredCellItems(batch, coveredKeys)
      if (uncovered.length > 0) {
        extra.push(
          `${uncovered.length}개 셀(${uncovered.map((u) => `${u.sheetName}!${u.cellRef}`).join(', ')})에서 고객 정보를 추출하지 못했습니다.`,
        )
      }
    }
    const convertedCount = convertedSourceCellCount(batch, result, coveredKeys)
    return {
      rows: result.rows,
      warnings: [...result.warnings, ...extra],
      coveredSourceKeys: coveredKeys,
      convertedSourceCells: convertedCount,
    }
  }
  const mid = Math.ceil(batch.length / 2)
  const left = await extractUnstructuredBatchWithRetry(batch.slice(0, mid), callOpenAi, depth + 1, timing)
  const right = await extractUnstructuredBatchWithRetry(batch.slice(mid), callOpenAi, depth + 1, timing)
  const mergedKeys = mergeCoveredKeySets(left.coveredSourceKeys, right.coveredSourceKeys)
  return {
    rows: [...left.rows, ...right.rows],
    warnings: [...left.warnings, ...right.warnings],
    coveredSourceKeys: mergedKeys,
    convertedSourceCells: (left.convertedSourceCells ?? 0) + (right.convertedSourceCells ?? 0),
  }
}

/**
 * @template T
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item: T, index: number) => Promise<unknown>} worker
 */
async function mapBatchesWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length)
  let nextIndex = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    for (;;) {
      const current = nextIndex
      nextIndex += 1
      if (current >= items.length) {
        break
      }
      results[current] = await worker(items[current], current)
    }
  })
  await Promise.all(runners)
  return results
}

function resolveConcurrency(_batchCount, options) {
  const env = options.env ?? process.env
  const base = options.concurrency ?? resolveUnstructuredBatchConcurrency(env)
  return Math.min(UNSTRUCTURED_MAX_BATCH_CONCURRENCY, base)
}

function carRowFromRecord(record, importKey = '', sourceBasicRowIndex = undefined) {
  if (!recordHasCarDetails(record)) {
    return null
  }
  /** @type {{ importKey: string, carNumber: string, carModel: string, carYear: string, renewalDate: string, carType: string, insuranceCompany: string, memo: string, isPrimary: string, sourceBasicRowIndex?: number }} */
  const car = {
    importKey,
    carNumber: record.carNumber ?? '',
    carModel: record.carModel ?? '',
    carYear: record.carYear ?? '',
    renewalDate: record.renewalDate ?? '',
    carType: record.carType ?? '',
    insuranceCompany: record.insuranceCompany ?? '',
    memo: '',
    isPrimary: '',
  }
  if (Number.isInteger(sourceBasicRowIndex) && sourceBasicRowIndex >= 0) {
    car.sourceBasicRowIndex = sourceBasicRowIndex
  }
  return car
}

function clearCarFields(record) {
  for (const key of CAR_FIELD_KEYS) {
    record[key] = ''
  }
}

function sameIdentityForMerge(a, b) {
  const keyA = cellToString(a.importKey).trim()
  const keyB = cellToString(b.importKey).trim()
  if (keyA && keyB && keyA === keyB) {
    return true
  }
  const nameA = cellToString(a.name).trim()
  const nameB = cellToString(b.name).trim()
  if (!nameA || nameA !== nameB) {
    return false
  }
  const phoneA = normalizePhoneValue(a.phone)
  const phoneB = normalizePhoneValue(b.phone)
  if (phoneA && phoneB && phoneA !== phoneB) {
    return false
  }
  const ssnA = digitsOnly(a.ssn)
  const ssnB = digitsOnly(b.ssn)
  const ssnFullA = ssnA.length >= 13
  const ssnFullB = ssnB.length >= 13
  if (ssnFullA && ssnFullB && ssnA !== ssnB) {
    return false
  }
  if (keyA && keyB) {
    return false
  }
  if (phoneA && phoneB && phoneA === phoneB) {
    return true
  }
  if (ssnFullA && ssnFullB && ssnA === ssnB) {
    return true
  }
  if ((phoneA && !phoneB) || (!phoneA && phoneB)) {
    return true
  }
  if ((ssnFullA && !ssnFullB) || (!ssnFullA && ssnFullB)) {
    return true
  }
  return false
}

function nonCarFieldsCompatible(prev, following) {
  for (const key of CUSTOMER_EXCEL_STANDARD_KEYS) {
    if (CAR_FIELD_KEYS.has(key)) {
      continue
    }
    const va = cellToString(prev[key]).trim()
    const vb = cellToString(following[key]).trim()
    if (!vb) {
      continue
    }
    if (va !== vb) {
      return false
    }
  }
  return true
}

function carFieldsDiffer(a, b) {
  for (const key of CAR_FIELD_KEYS) {
    if (cellToString(a[key]).trim() !== cellToString(b[key]).trim()) {
      return true
    }
  }
  return false
}

function canMergeVehicleSplitRow(prev, following) {
  if (!recordHasCarDetails(following)) {
    return false
  }
  if (!sameIdentityForMerge(prev, following)) {
    return false
  }
  if (!nonCarFieldsCompatible(prev, following)) {
    return false
  }
  return carFieldsDiffer(prev, following)
}

/**
 * Merge consecutive unstructured rows that are the same person split only for multiple vehicles.
 * Distinct customers from separate memo cells are not merged unless same identity + vehicle-split pattern.
 * @param {Record<string, string>[]} basicRows
 */
export function mergeUnstructuredVehicleSplitRows(basicRows) {
  const merged = []
  const cars = []
  for (const row of basicRows) {
    const prev = merged[merged.length - 1]
    if (prev && canMergeVehicleSplitRow(prev, row)) {
      const importKey = cellToString(prev.importKey).trim()
      const basicIdx = merged.length - 1
      const car = carRowFromRecord(row, importKey, basicIdx)
      if (car) {
        cars.push(car)
      }
      continue
    }
    const base = { ...row }
    merged.push(base)
    const basicIdx = merged.length - 1
    const importKey = cellToString(base.importKey).trim()
    const primaryCar = carRowFromRecord(base, importKey, basicIdx)
    if (primaryCar) {
      cars.push(primaryCar)
      clearCarFields(base)
    }
  }
  return { basicRows: merged, cars }
}

/**
 * @param {{ sheetName: string, matrix: unknown[][] }[]} sheetDescriptors workbook order
 */
export async function extractUnstructuredSheets(sheetDescriptors, callOpenAi, options = {}) {
  const allCells = collectNonEmptyCellsFromSheets(
    sheetDescriptors.map((s) => ({ name: s.sheetName, matrix: s.matrix })),
  )
  const maxRows = options.maxRows ?? UNSTRUCTURED_MAX_SOURCE_ROWS
  const nonEmptyRowCount = sheetDescriptors.reduce((acc, s) => {
    const rows = s.matrix.filter((row) => Array.isArray(row) && row.some((c) => !isEmptyPlaceholder(c)))
    return acc + rows.length
  }, 0)
  if (nonEmptyRowCount > maxRows) {
    throw Object.assign(new Error('UNSTRUCTURED_ROW_LIMIT'), {
      code: 'UNSTRUCTURED_ROW_LIMIT',
      status: 400,
      message: `비정형 시트는 최대 ${maxRows.toLocaleString('ko-KR')}행까지 AI 변환할 수 있습니다.`,
    })
  }

  const chunkOptions = {
    maxCells: options.maxCells ?? UNSTRUCTURED_MAX_CELLS_PER_BATCH,
    maxChars: options.maxChars ?? UNSTRUCTURED_MAX_CHARS_PER_BATCH,
  }
  const batches = chunkUnstructuredCellItems(allCells, chunkOptions)
  const timeBudgetMs = options.timeBudgetMs ?? resolveUnstructuredTimeBudgetMs(options.env ?? process.env)
  const concurrency = resolveConcurrency(batches.length, options)

  const started = Date.now()
  const timing = { startedAt: started, timeBudgetMs }
  let completedBatches = 0
  let accumulatedConvertedRows = 0
  const onProgress = options.onProgress
  const batchResults = await mapBatchesWithConcurrency(batches, concurrency, async (batch, batchIndex) => {
    throwIfTimeBudgetExceeded(started, timeBudgetMs)
    const result = await extractUnstructuredBatchWithRetry(batch, callOpenAi, 0, {
      ...timing,
      batchIndex,
    })
    completedBatches += 1
    accumulatedConvertedRows += result.rows?.length ?? 0
    if (typeof onProgress === 'function') {
      onProgress({
        stage: 'unstructured',
        totalBatches: batches.length,
        completedBatches,
        convertedRows: accumulatedConvertedRows,
      })
    }
    return result
  })

  const basicRows = []
  const warnings = []
  /** @type {Set<string>} */
  const allCoveredSourceKeys = new Set()
  for (const result of batchResults) {
    basicRows.push(...result.rows)
    warnings.push(...result.warnings)
    if (result.coveredSourceKeys?.size) {
      for (const k of result.coveredSourceKeys) {
        allCoveredSourceKeys.add(k)
      }
    } else if (result.convertedSourceCells) {
      // legacy mock responses without sourceCellRef — approximate per-batch success
    }
  }
  const sourceCellCount = allCells.length
  const hasSourceRefs = allCoveredSourceKeys.size > 0
  const convertedSourceCells = hasSourceRefs
    ? allCoveredSourceKeys.size
    : batchResults.reduce((acc, r) => acc + (r.convertedSourceCells ?? (r.rows.length > 0 ? 1 : 0)), 0)
  return {
    basicRows,
    warnings,
    convertedRows: basicRows.length,
    skippedRows: Math.max(0, sourceCellCount - convertedSourceCells),
    sourceCellCount,
  }
}

/**
 * @param {unknown[][]} matrix
 */
export async function extractUnstructuredSheet(matrix, callOpenAi, options = {}) {
  return extractUnstructuredSheets([{ sheetName: options.sheetName ?? '', matrix }], callOpenAi, options)
}

/**
 * @param {{ sheetName: string, matrix: unknown[][] }[]} sheetDescriptors
 */
export function countUnstructuredAiBatches(sheetDescriptors, options = {}) {
  const allCells = collectNonEmptyCellsFromSheets(
    sheetDescriptors.map((s) => ({ name: s.sheetName, matrix: s.matrix })),
  )
  const chunkOptions = {
    maxCells: options.maxCells ?? UNSTRUCTURED_MAX_CELLS_PER_BATCH,
    maxChars: options.maxChars ?? UNSTRUCTURED_MAX_CHARS_PER_BATCH,
  }
  return chunkUnstructuredCellItems(allCells, chunkOptions).length
}

export { UNSTRUCTURED_DEVELOPER_INSTRUCTIONS }
