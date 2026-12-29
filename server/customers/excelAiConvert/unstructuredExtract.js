import { CUSTOMER_EXCEL_STANDARD_KEYS } from './columnSsot.js'
import { CUSTOMER_EXCEL_GPT_RULES_SNIPPET } from './gptGuideRulesSnippet.js'
import { cellToString, isEmptyPlaceholder, normalizeFieldByKey, normalizePhoneValue } from './normalizeValues.js'
import { recordHasCarDetails } from './tabularTransform.js'

export const UNSTRUCTURED_BATCH_SIZE = 20
export const UNSTRUCTURED_MAX_SOURCE_ROWS = 400
export const UNSTRUCTURED_TIME_BUDGET_MS = 90_000
export const UNSTRUCTURED_BATCH_CONCURRENCY = 4

const CAR_FIELD_KEYS = new Set(['carNumber', 'carModel', 'carYear', 'renewalDate', 'carType'])

function digitsOnly(value) {
  return cellToString(value).replace(/\D/g, '')
}

function batchCellDigitStrings(batch) {
  const cells = []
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

/**
 * @param {unknown[][]} batch
 * @param {(args: object) => Promise<{ outputText: string }>} callOpenAi
 */
export async function extractUnstructuredBatch(batch, callOpenAi) {
  const payload = JSON.stringify({
    rules: CUSTOMER_EXCEL_GPT_RULES_SNIPPET,
    rows: batch.slice(0, UNSTRUCTURED_BATCH_SIZE),
    allowedKeys: [...CUSTOMER_EXCEL_STANDARD_KEYS, 'memo'],
  })
  const { outputText } = await callOpenAi({
    developerInstructions:
      'Extract customer records from messy spreadsheet rows into standard keys. Never invent data not present in source. Return JSON object { rows: [...], warnings?: string[] } only. Put unmapped extra fields into memo.',
    userInput: payload,
  })
  let parsed
  try {
    parsed = JSON.parse(outputText)
  } catch {
    return { rows: [], warnings: ['AI 응답을 해석하지 못했습니다.'] }
  }
  const rawRows = Array.isArray(parsed?.rows) ? parsed.rows : []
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
    const extraMemo = cellToString(r?.memo).trim()
    if (extraMemo) {
      record.memo = record.memo.trim() ? `${record.memo.trim()} / ${extraMemo}` : extraMemo
    }
    if (record.name || record.phone || record.ssn) {
      normalized.push(record)
    }
  }
  const { rows, warnings } = antiHallucinationFilter(batch, normalized)
  return { rows, warnings: [...warnings, ...(Array.isArray(parsed?.warnings) ? parsed.warnings : [])] }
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

function carRowFromRecord(record, importKey = '', sourceBasicRowIndex = undefined) {
  if (!recordHasCarDetails(record)) {
    return null
  }
  /** @type {{ importKey: string, carNumber: string, carModel: string, carYear: string, renewalDate: string, carType: string, memo: string, isPrimary: string, sourceBasicRowIndex?: number }} */
  const car = {
    importKey,
    carNumber: record.carNumber ?? '',
    carModel: record.carModel ?? '',
    carYear: record.carYear ?? '',
    renewalDate: record.renewalDate ?? '',
    carType: record.carType ?? '',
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
 * @param {unknown[][]} matrix
 */
export async function extractUnstructuredSheet(matrix, callOpenAi, options = {}) {
  const dataRows = matrix.filter((row) => Array.isArray(row) && row.some((c) => !isEmptyPlaceholder(c)))
  const maxRows = options.maxRows ?? UNSTRUCTURED_MAX_SOURCE_ROWS
  const timeBudgetMs = options.timeBudgetMs ?? UNSTRUCTURED_TIME_BUDGET_MS
  const concurrency = options.concurrency ?? UNSTRUCTURED_BATCH_CONCURRENCY

  if (dataRows.length > maxRows) {
    throw Object.assign(new Error('UNSTRUCTURED_ROW_LIMIT'), {
      code: 'UNSTRUCTURED_ROW_LIMIT',
      status: 400,
      message: `비정형 시트는 최대 ${maxRows.toLocaleString('ko-KR')}행까지 AI 변환할 수 있습니다. 파일을 나누어 업로드해 주세요.`,
    })
  }

  const batches = []
  for (let i = 0; i < dataRows.length; i += UNSTRUCTURED_BATCH_SIZE) {
    batches.push(dataRows.slice(i, i + UNSTRUCTURED_BATCH_SIZE))
  }

  const started = Date.now()
  const batchResults = await mapBatchesWithConcurrency(batches, concurrency, async (batch) => {
    if (Date.now() - started > timeBudgetMs) {
      throw Object.assign(new Error('UNSTRUCTURED_TIME_LIMIT'), {
        code: 'UNSTRUCTURED_TIME_LIMIT',
        status: 400,
        message:
          '비정형 시트 AI 변환 시간이 한도를 초과했습니다. 행 수를 줄이거나 파일을 나누어 업로드해 주세요.',
      })
    }
    return extractUnstructuredBatch(batch, callOpenAi)
  })

  const basicRows = []
  const warnings = []
  for (const result of batchResults) {
    basicRows.push(...result.rows)
    warnings.push(...result.warnings)
  }
  return { basicRows, warnings, convertedRows: basicRows.length, skippedRows: Math.max(0, dataRows.length - basicRows.length) }
}