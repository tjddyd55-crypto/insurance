import * as XLSX from 'xlsx'

import {
  CUSTOMER_EXCEL_CAR_SHEET_COLUMNS,
  CUSTOMER_EXCEL_SAMPLE_HEADERS,
  CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO,
  CUSTOMER_EXCEL_SHEET_BASIC,
  CUSTOMER_EXCEL_SHEET_CARS,
  CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS,
  CUSTOMER_EXCEL_SHEET_FIRE,
  CUSTOMER_EXCEL_SHEET_GUIDE,
  CUSTOMER_EXCEL_SHEET_SPECIAL_DATES,
} from './columnSsot.js'
import { cellToString } from './normalizeValues.js'
import { recordHasCarDetails } from './tabularTransform.js'

const TEXT_COL_KEYS = new Set(['importKey', 'phone', 'ssn', 'businessNumber', 'accountNumber'])

function basicColumnWidths() {
  return CUSTOMER_EXCEL_SAMPLE_HEADERS.map((key) => {
    if (['memo', 'treatmentHistoryNote', 'medicationHistoryNote'].includes(key)) {
      return 28
    }
    if (['address', 'businessAddress'].includes(key)) {
      return 22
    }
    const label = CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO[CUSTOMER_EXCEL_SAMPLE_HEADERS.indexOf(key)] ?? key
    return Math.min(24, Math.max(12, label.length + 4))
  })
}

function applyWorksheetPresentation(ws, headerKeys, rowCount, colWidths) {
  ws['!cols'] = colWidths.map((w) => ({ wch: w }))
  const textCols = headerKeys
    .map((k, idx) => (TEXT_COL_KEYS.has(k) ? idx : -1))
    .filter((i) => i >= 0)
  for (let r = 1; r < rowCount; r += 1) {
    for (const c of textCols) {
      const addr = XLSX.utils.encode_cell({ r, c })
      const cell = ws[addr]
      if (!cell || cell.v == null || cell.v === '') {
        continue
      }
      cell.t = 's'
      cell.v = String(cell.v)
      cell.z = '@'
    }
  }
  const lastCol = Math.max(0, headerKeys.length - 1)
  ws['!autofilter'] = {
    ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } }),
  }
  ws['!views'] = [{ state: 'frozen', ySplit: 1, activeCell: 'A2', showGridLines: true }]
}

function buildGuideSheetAoA() {
  return [
    ['항목', '안내'],
    ['빈칸', '입력하지 않아도 됩니다.'],
    ['고객번호', '다중 시트 연결용 (C001 등)'],
    ['날짜', 'YYYY-MM-DD 권장'],
    ['휴대폰·주민·사업자번호', '텍스트 서식 권장'],
  ]
}

/**
 * @returns {{ warnings: string[], keyRemap: Record<string, string> }}
 */
export function assignImportKeys(basicRows, cars) {
  const warnings = []
  /** @type {Record<string, string>} */
  const keyRemap = {}
  const usedKeys = new Set()
  let seq = 1

  const originals = basicRows.map((row) => cellToString(row.importKey).trim())
  /** @type {Record<string, number>} */
  const keyOccurrences = {}
  for (const raw of originals) {
    if (!raw) {
      continue
    }
    keyOccurrences[raw] = (keyOccurrences[raw] ?? 0) + 1
  }

  const nextGeneratedKey = () => {
    for (;;) {
      const candidate = `C${String(seq).padStart(3, '0')}`
      seq += 1
      if (!usedKeys.has(candidate)) {
        usedKeys.add(candidate)
        return candidate
      }
    }
  }

  const seenDuplicateKey = new Set()
  for (let i = 0; i < basicRows.length; i += 1) {
    const raw = originals[i]
    if (!raw) {
      continue
    }
    if (keyOccurrences[raw] > 1) {
      if (seenDuplicateKey.has(raw)) {
        warnings.push(
          `중복된 고객번호(${raw})가 있어 두 번째 이후 행에 새 번호를 부여했습니다. 연관 시트의 ${raw} 행은 첫 번째 고객에 유지됩니다.`,
        )
        basicRows[i].importKey = nextGeneratedKey()
        continue
      }
      seenDuplicateKey.add(raw)
      usedKeys.add(raw)
      continue
    }
    if (usedKeys.has(raw)) {
      warnings.push(`중복된 고객번호(${raw})가 있어 새 번호를 부여했습니다.`)
      basicRows[i].importKey = nextGeneratedKey()
      continue
    }
    usedKeys.add(raw)
  }

  const blankCount = originals.filter((k) => !k).length
  for (let i = 0; i < basicRows.length; i += 1) {
    if (cellToString(basicRows[i].importKey).trim()) {
      continue
    }
    basicRows[i].importKey = nextGeneratedKey()
    if (blankCount === 1) {
      keyRemap[''] = basicRows[i].importKey
    }
  }

  for (let i = 0; i < basicRows.length; i += 1) {
    const before = originals[i]
    const after = cellToString(basicRows[i].importKey).trim()
    if (!before || before === after) {
      continue
    }
    if (keyOccurrences[before] > 1) {
      continue
    }
    keyRemap[before] = after
  }

  const keyByRowIndex = basicRows.map((r) => r.importKey)
  for (const car of cars) {
    if (cellToString(car.importKey).trim()) {
      delete car.sourceBasicRowIndex
      continue
    }
    const idx = car.sourceBasicRowIndex
    if (Number.isInteger(idx) && idx >= 0 && idx < keyByRowIndex.length) {
      car.importKey = keyByRowIndex[idx]
    } else if (keyByRowIndex.length === 1) {
      car.importKey = keyByRowIndex[0]
    }
    delete car.sourceBasicRowIndex
  }

  for (let i = 0; i < basicRows.length; i += 1) {
    const row = basicRows[i]
    if (!recordHasCarDetails(row)) {
      continue
    }
    const importKey = row.importKey
    const plate = row.carNumber?.trim() ?? ''
    const alreadyOnSheet = cars.some(
      (c) =>
        c.importKey === importKey &&
        (plate ? c.carNumber === plate : c.carModel === row.carModel && c.carYear === row.carYear),
    )
    if (!alreadyOnSheet) {
      cars.push({
        importKey,
        carNumber: row.carNumber ?? '',
        carModel: row.carModel ?? '',
        carYear: row.carYear ?? '',
        renewalDate: row.renewalDate ?? '',
        carType: row.carType ?? '',
        insuranceCompany: row.insuranceCompany ?? '',
        memo: '',
        isPrimary: '',
      })
    }
    row.carNumber = ''
    row.carModel = ''
    row.carYear = ''
    row.renewalDate = ''
    row.carType = ''
    row.insuranceCompany = ''
  }

  for (const car of cars) {
    const remapped = keyRemap[car.importKey]
    if (remapped && remapped !== car.importKey) {
      car.importKey = remapped
    }
  }

  return { warnings, keyRemap }
}

const SPECIAL_DATE_HEADER = ['고객번호', '알림유형', '알림이름', '날짜', '메모']
const CUSTOM_FIELD_HEADER = ['고객번호', '라벨', '입력값']
const FIRE_HEADER = ['고객번호', '소재지주소', '메모']

function appendKeyedSheet(wb, name, headerLabels, headerKeys, rows) {
  const aoa =
    rows.length > 0
      ? [
          headerLabels,
          ...rows.map((row) => headerKeys.map((key) => cellToString(row[key] ?? '').trim())),
        ]
      : [headerLabels]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = Array.from({ length: headerLabels.length }, () => ({ wch: 16 }))
  ws['!views'] = [{ state: 'frozen', ySplit: 1, activeCell: 'A2', showGridLines: true }]
  XLSX.utils.book_append_sheet(wb, ws, name)
}

/**
 * @param {Record<string, string>[]} basicRows
 * @param {Array<Record<string, string>>} cars
 * @param {{ specialDates?: object[], customFields?: object[], fireLocations?: object[] }} [related]
 * @returns {{ buffer: Buffer, warnings: string[], keyRemap: Record<string, string> }}
 */
export function buildStandardWorkbookBuffer(basicRows, cars = [], related = {}, options = {}) {
  const warnings = []
  const keyRemap = {}
  if (!options.skipAssignKeys) {
    const assigned = assignImportKeys(basicRows, cars)
    warnings.push(...assigned.warnings)
    Object.assign(keyRemap, assigned.keyRemap)
  }

  const headerRow = [...CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO]
  const dataAoA = [
    headerRow,
    ...basicRows.map((row) =>
      CUSTOMER_EXCEL_SAMPLE_HEADERS.map((key) => cellToString(row[key] ?? '').trim()),
    ),
  ]

  const basicWs = XLSX.utils.aoa_to_sheet(dataAoA)
  applyWorksheetPresentation(basicWs, CUSTOMER_EXCEL_SAMPLE_HEADERS, dataAoA.length, basicColumnWidths())

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, basicWs, CUSTOMER_EXCEL_SHEET_BASIC)

  const carHeader = CUSTOMER_EXCEL_CAR_SHEET_COLUMNS.map((c) => c.labelKo)
  const carAoA =
    cars.length > 0
      ? [
          carHeader,
          ...cars.map((c) =>
            CUSTOMER_EXCEL_CAR_SHEET_COLUMNS.map((col) => cellToString(c[col.key] ?? '').trim()),
          ),
        ]
      : [carHeader]
  const carWs = XLSX.utils.aoa_to_sheet(carAoA)
  carWs['!cols'] = Array.from({ length: carHeader.length }, () => ({ wch: 16 }))
  carWs['!views'] = [{ state: 'frozen', ySplit: 1, activeCell: 'A2', showGridLines: true }]
  XLSX.utils.book_append_sheet(wb, carWs, CUSTOMER_EXCEL_SHEET_CARS)

  const specialDates = related.specialDates ?? []
  const customFields = related.customFields ?? []
  const fireLocations = related.fireLocations ?? []
  appendKeyedSheet(
    wb,
    CUSTOMER_EXCEL_SHEET_SPECIAL_DATES,
    SPECIAL_DATE_HEADER,
    ['importKey', 'purposeTypeRaw', 'title', 'dateValue', 'memo'],
    specialDates,
  )
  appendKeyedSheet(wb, CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS, CUSTOM_FIELD_HEADER, ['importKey', 'label', 'value'], customFields)
  appendKeyedSheet(wb, CUSTOMER_EXCEL_SHEET_FIRE, FIRE_HEADER, ['importKey', 'address', 'memo'], fireLocations)

  const guideWs = XLSX.utils.aoa_to_sheet(buildGuideSheetAoA())
  guideWs['!cols'] = [{ wch: 22 }, { wch: 64 }]
  XLSX.utils.book_append_sheet(wb, guideWs, CUSTOMER_EXCEL_SHEET_GUIDE)

  return { buffer: XLSX.write(wb, { bookType: 'xlsx', type: 'buffer', cellStyles: true }), warnings, keyRemap }
}
