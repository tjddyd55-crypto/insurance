import { cellToString, isEmptyPlaceholder } from './normalizeValues.js'
import { CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO, CUSTOMER_EXCEL_SHEET_BASIC, CUSTOMER_EXCEL_SHEET_GUIDE } from './columnSsot.js'
import { buildDeterministicColumnMap, mapHeaderToStandardKey } from './headerAliases.js'

const SKIP_SHEET_NAMES = new Set([CUSTOMER_EXCEL_SHEET_GUIDE])

const ONE_FC_BASIC_SHEET_NAMES = new Set([CUSTOMER_EXCEL_SHEET_BASIC, '고객데이터'])

function rowLooksLikeLabels(row) {
  if (!Array.isArray(row) || row.length === 0) {
    return false
  }
  const nonEmpty = row.filter((c) => !isEmptyPlaceholder(c))
  if (nonEmpty.length < 2) {
    return false
  }
  let labelish = 0
  for (const cell of nonEmpty) {
    const s = cellToString(cell).trim()
    if (s.length > 0 && s.length <= 40 && !/^\d+(\.\d+)?$/.test(s)) {
      labelish += 1
    }
  }
  return labelish / nonEmpty.length >= 0.5
}

/**
 * @param {unknown[][]} matrix
 * @param {string} [sheetName]
 */
export function isStandardBasicSheet(matrix, sheetName) {
  if (!matrix?.length) {
    return false
  }
  const tabular = detectTabularSheet(matrix)
  const header = tabular?.headers ?? matrix[0].map((c) => cellToString(c).trim())
  const koSet = new Set(CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO)
  const matches = header.filter((h) => koSet.has(h)).length
  const threshold = Math.max(4, Math.ceil(CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO.length * 0.15))
  if (matches >= threshold) {
    return true
  }
  if (!sheetName || !ONE_FC_BASIC_SHEET_NAMES.has(sheetName)) {
    return false
  }
  const headerSet = new Set(header)
  const hasName = headerSet.has('이름')
  const hasPhoneOrSsn = headerSet.has('휴대폰') || headerSet.has('주민등록번호')
  return hasName && hasPhoneOrSsn && matches >= 3
}

/**
 * @returns {{ headerRowIndex: number, headers: string[], dataRows: unknown[][] } | null}
 */
export function detectTabularSheet(matrix) {
  if (!matrix?.length) {
    return null
  }
  for (let i = 0; i < Math.min(matrix.length, 5); i += 1) {
    const row = matrix[i]
    if (!rowLooksLikeLabels(row)) {
      continue
    }
    const next = matrix[i + 1]
    if (!next || !Array.isArray(next)) {
      continue
    }
    const hasData = next.some((c) => !isEmptyPlaceholder(c))
    if (!hasData) {
      continue
    }
    const headers = row.map((c) => cellToString(c).trim())
    const colMap = buildDeterministicColumnMap(headers)
    if (colMap.length >= 2 || headers.some((h) => mapHeaderToStandardKey(h))) {
      return {
        headerRowIndex: i,
        headers,
        dataRows: matrix.slice(i + 1),
      }
    }
  }
  return null
}

export function countNonEmptyDataRows(dataRows) {
  let count = 0
  for (const row of dataRows) {
    if (!Array.isArray(row)) {
      continue
    }
    if (row.some((c) => !isEmptyPlaceholder(c))) {
      count += 1
    }
  }
  return count
}

/**
 * @param {{ name: string, matrix: unknown[][] }[]} sheets
 */
export function pickCustomerSheets(sheets) {
  const candidates = sheets.filter((s) => !SKIP_SHEET_NAMES.has(s.name) && s.matrix?.length)
  const scored = candidates.map((s) => {
    const tabular = detectTabularSheet(s.matrix)
    const standard = isStandardBasicSheet(s.matrix, s.name)
    const rowCount = tabular ? countNonEmptyDataRows(tabular.dataRows) : countNonEmptyDataRows(s.matrix)
    const nameBonus = s.name === CUSTOMER_EXCEL_SHEET_BASIC || s.name.includes('고객') ? 50 : 0
    const score = rowCount + (tabular ? 100 : 0) + (standard ? 200 : 0) + nameBonus
    return { sheet: s, tabular, standard, rowCount, score }
  })
  scored.sort((a, b) => b.score - a.score)
  const primary = scored[0]
  if (!primary || primary.rowCount === 0) {
    return { primary: null, all: scored }
  }
  return { primary, all: scored }
}

export function totalRowCountAcrossSheets(sheets) {
  let total = 0
  for (const s of sheets) {
    const tab = detectTabularSheet(s.matrix)
  const rows = tab ? tab.dataRows : s.matrix.slice(1)
    total += countNonEmptyDataRows(rows)
  }
  return total
}