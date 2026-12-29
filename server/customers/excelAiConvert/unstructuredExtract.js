import { CUSTOMER_EXCEL_STANDARD_KEYS } from './columnSsot.js'
import { CUSTOMER_EXCEL_GPT_RULES_SNIPPET } from './gptGuideRulesSnippet.js'
import { cellToString, isEmptyPlaceholder, normalizeFieldByKey } from './normalizeValues.js'

const BATCH_SIZE = 20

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
    rows: batch.slice(0, BATCH_SIZE),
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
 * @param {unknown[][]} matrix
 */
export async function extractUnstructuredSheet(matrix, callOpenAi) {
  const dataRows = matrix.filter((row) => Array.isArray(row) && row.some((c) => !isEmptyPlaceholder(c)))
  const basicRows = []
  const warnings = []
  for (let i = 0; i < dataRows.length; i += BATCH_SIZE) {
    const batch = dataRows.slice(i, i + BATCH_SIZE)
    const result = await extractUnstructuredBatch(batch, callOpenAi)
    basicRows.push(...result.rows)
    warnings.push(...result.warnings)
  }
  return { basicRows, warnings, convertedRows: basicRows.length, skippedRows: Math.max(0, dataRows.length - basicRows.length) }
}