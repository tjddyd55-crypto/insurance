import {
  CUSTOMER_EXCEL_CAR_SHEET_COLUMNS,
  CUSTOMER_EXCEL_SHEET_CARS,
  CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS,
  CUSTOMER_EXCEL_SHEET_FIRE,
  CUSTOMER_EXCEL_SHEET_SPECIAL_DATES,
} from './columnSsot.js'
import { cellToString, isEmptyPlaceholder } from './normalizeValues.js'

const SPECIAL_DATE_COLUMNS = [
  { key: 'importKey', labelKo: '고객번호' },
  { key: 'purposeTypeRaw', labelKo: '알림유형' },
  { key: 'title', labelKo: '알림이름' },
  { key: 'dateValue', labelKo: '날짜' },
  { key: 'memo', labelKo: '메모' },
]

const CUSTOM_FIELD_COLUMNS = [
  { key: 'importKey', labelKo: '고객번호' },
  { key: 'label', labelKo: '라벨' },
  { key: 'value', labelKo: '입력값' },
]

const FIRE_COLUMNS = [
  { key: 'importKey', labelKo: '고객번호' },
  { key: 'address', labelKo: '소재지주소' },
  { key: 'memo', labelKo: '메모' },
]

function buildSheetLabelToKeyMap(columns) {
  const map = {}
  for (const col of columns) {
    map[col.labelKo] = col.key
  }
  map['고객번호'] = 'importKey'
  return map
}

function normalizeHeader(value) {
  return cellToString(value).trim().replace(/\s+/g, '').toLowerCase()
}

function resolveHeaderKeys(row, allowedKeys, extraLabelMap) {
  if (!Array.isArray(row)) {
    return []
  }
  const allowed = new Set(allowedKeys)
  return row.map((cell) => {
    const raw = cellToString(cell).trim()
    if (!raw) {
      return ''
    }
    const normalized = normalizeHeader(raw)
    const keyMatch = allowedKeys.find((k) => normalizeHeader(k) === normalized)
    if (keyMatch) {
      return keyMatch
    }
    const byLabel = extraLabelMap[raw]
    if (byLabel && allowed.has(byLabel)) {
      return byLabel
    }
    return ''
  })
}

function parseKeyedSheet(matrix, allowedKeys, mapRow, labelMap) {
  if (!matrix?.length) {
    return []
  }
  const firstKeys = resolveHeaderKeys(matrix[0], allowedKeys, labelMap)
  const hasImport = firstKeys.includes('importKey')
  const secondKeys = resolveHeaderKeys(matrix[1], allowedKeys, labelMap)
  const useSecond = !hasImport && secondKeys.includes('importKey')
  const headerKeys = useSecond ? secondKeys : firstKeys
  const dataStart = useSecond ? 2 : 1
  const out = []
  for (const line of matrix.slice(dataStart)) {
    const rec = {}
    headerKeys.forEach((key, idx) => {
      if (!key) {
        return
      }
      rec[key] = cellToString(Array.isArray(line) ? line[idx] : '')
    })
    const mapped = mapRow(rec)
    if (mapped) {
      out.push(mapped)
    }
  }
  return out
}

function parseYesNoPrimary(raw) {
  const s = cellToString(raw).trim().toUpperCase()
  return ['Y', 'YES', 'TRUE', '예', '1'].includes(s)
}

/**
 * @param {{ name: string, matrix: unknown[][] }[]} sheets
 */
export function parseRelatedSheetsFromSheetList(sheets) {
  /** @type {Record<string, unknown[][]>} */
  const byName = {}
  for (const s of sheets) {
    byName[s.name] = s.matrix
  }
  const carLabels = buildSheetLabelToKeyMap(CUSTOMER_EXCEL_CAR_SHEET_COLUMNS)
  Object.assign(carLabels, { 보험사: 'insuranceCompany', 자동차보험사: 'insuranceCompany', 자동차보험회사: 'insuranceCompany' })
  const carKeys = CUSTOMER_EXCEL_CAR_SHEET_COLUMNS.map((c) => c.key)
  const cars = byName[CUSTOMER_EXCEL_SHEET_CARS]
    ? parseKeyedSheet(
        byName[CUSTOMER_EXCEL_SHEET_CARS],
        carKeys,
        (rec) => {
          const importKey = rec.importKey?.trim() ?? ''
          if (!importKey) {
            return null
          }
          const row = {
            importKey,
            carNumber: rec.carNumber?.trim() ?? '',
            carModel: rec.carModel?.trim() ?? '',
            carYear: rec.carYear?.trim() ?? '',
            renewalDate: rec.renewalDate?.trim() ?? '',
            carType: rec.carType?.trim() ?? '',
            insuranceCompany: rec.insuranceCompany?.trim() ?? '',
            memo: rec.memo?.trim() ?? '',
            isPrimary: rec.isPrimary?.trim() ?? '',
          }
          const hasAny =
            row.carNumber || row.carModel || row.carYear || row.renewalDate || row.carType || row.memo
          return hasAny ? row : null
        },
        carLabels,
      )
    : []

  const sdLabels = buildSheetLabelToKeyMap(SPECIAL_DATE_COLUMNS)
  const sdKeys = SPECIAL_DATE_COLUMNS.map((c) => c.key)
  const specialDates = byName[CUSTOMER_EXCEL_SHEET_SPECIAL_DATES]
    ? parseKeyedSheet(
        byName[CUSTOMER_EXCEL_SHEET_SPECIAL_DATES],
        sdKeys,
        (rec) => {
          const importKey = rec.importKey?.trim() ?? ''
          if (!importKey) {
            return null
          }
          const title = rec.title?.trim() ?? ''
          const dateValue = rec.dateValue?.trim() ?? ''
          if (!title && !dateValue) {
            return null
          }
          return {
            importKey,
            purposeTypeRaw: rec.purposeTypeRaw?.trim() ?? '',
            title,
            dateValue,
            memo: rec.memo?.trim() ?? '',
          }
        },
        sdLabels,
      )
    : []

  const cfLabels = buildSheetLabelToKeyMap(CUSTOM_FIELD_COLUMNS)
  const cfKeys = CUSTOM_FIELD_COLUMNS.map((c) => c.key)
  const customFields = byName[CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS]
    ? parseKeyedSheet(
        byName[CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS],
        cfKeys,
        (rec) => {
          const importKey = rec.importKey?.trim() ?? ''
          const label = rec.label?.trim() ?? ''
          if (!importKey || !label) {
            return null
          }
          return { importKey, label, value: rec.value?.trim() ?? '' }
        },
        cfLabels,
      )
    : []

  const fireLabels = buildSheetLabelToKeyMap(FIRE_COLUMNS)
  const fireKeys = FIRE_COLUMNS.map((c) => c.key)
  const fireLocations = byName[CUSTOMER_EXCEL_SHEET_FIRE]
    ? parseKeyedSheet(
        byName[CUSTOMER_EXCEL_SHEET_FIRE],
        fireKeys,
        (rec) => {
          const importKey = rec.importKey?.trim() ?? ''
          const address = rec.address?.trim() ?? ''
          if (!importKey || !address) {
            return null
          }
          return { importKey, address, memo: rec.memo?.trim() ?? '' }
        },
        fireLabels,
      )
    : []

  return { cars, specialDates, customFields, fireLocations }
}

export function workbookHasOneFcRelatedSheets(sheets) {
  const names = new Set(sheets.map((s) => s.name))
  return (
    names.has(CUSTOMER_EXCEL_SHEET_CARS) ||
    names.has(CUSTOMER_EXCEL_SHEET_SPECIAL_DATES) ||
    names.has(CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS) ||
    names.has(CUSTOMER_EXCEL_SHEET_FIRE)
  )
}

/**
 * @param {Array<{ importKey: string }>} rows
 * @param {Record<string, string>} keyRemap
 */
export function remapImportKeysOnRelatedRows(rows, keyRemap) {
  for (const row of rows) {
    const next = keyRemap[row.importKey]
    if (next) {
      row.importKey = next
    }
  }
}

export function sheetHasDataRows(matrix) {
  if (!matrix?.length || matrix.length < 2) {
    return false
  }
  return matrix.slice(1).some((row) => Array.isArray(row) && row.some((c) => !isEmptyPlaceholder(c)))
}
