import * as XLSX from 'xlsx'
import type { PreparedExcludedRow } from './customerExcelUpload'
import {
  CUSTOMER_EXCEL_CAR_SHEET_COLUMNS, CUSTOMER_EXCEL_SPECIAL_DATE_SHEET_COLUMNS,
  CUSTOMER_EXCEL_CUSTOM_FIELD_SHEET_COLUMNS, CUSTOMER_EXCEL_FIRE_SHEET_COLUMNS,
  CUSTOMER_EXCEL_SHEET_CARS, CUSTOMER_EXCEL_SHEET_SPECIAL_DATES, CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS,
  CUSTOMER_EXCEL_SHEET_FIRE, CUSTOMER_EXCEL_SHEET_BASIC,
} from '../config/customerExcelFullProfileSsot'
import { CUSTOMER_EXCEL_UPLOAD_HEADERS, buildHeaderLabelToKeyMap } from '../config/customerExcelUploadColumnSsot'

const definitions = [
  [CUSTOMER_EXCEL_SHEET_CARS, CUSTOMER_EXCEL_CAR_SHEET_COLUMNS],
  [CUSTOMER_EXCEL_SHEET_SPECIAL_DATES, CUSTOMER_EXCEL_SPECIAL_DATE_SHEET_COLUMNS],
  [CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS, CUSTOMER_EXCEL_CUSTOM_FIELD_SHEET_COLUMNS],
  [CUSTOMER_EXCEL_SHEET_FIRE, CUSTOMER_EXCEL_FIRE_SHEET_COLUMNS],
] as const

export type RelatedSource = {
  sheet: string
  row: number
  values: Record<string, string>
  parsed: boolean
}
export type HeldEntry = RelatedSource & { reason: string; owner: string; ownerRows: string }

export function collectHeldEntries(
  source: RelatedSource[], original: Record<string, string>[], ready: Set<string>,
  current: { importKey: string }[], exclusions: PreparedExcludedRow[],
) {
  const owners = new Map<string, number[]>()
  original.forEach((row, index) => {
    const indices = owners.get(row.importKey) ?? []
    indices.push(index)
    owners.set(row.importKey, indices)
  })
  const reasons = new Map(exclusions.map((row) => [row.excelRow, row.reason]))
  const held: HeldEntry[] = []
  for (const entry of source) {
    const indices = owners.get(entry.values.importKey) ?? []
    if (entry.parsed && indices.length && indices.every((i) => ready.has(current[i].importKey))) continue
    const why = new Set(indices.map((i) => reasons.get(i + 2)).filter(Boolean))
    if (!indices.length) why.add(entry.values.importKey ? '일치하는 고객번호 없음' : '고객번호 누락')
    if (!entry.parsed) why.add('연관 시트 입력값 확인')
    held.push({
      ...entry,
      reason: [...why].join(' / ') || '고객 등록 보류',
      owner: indices.map((i) => original[i].name || '이름 없음').join(' / ') || '연결 확인 필요',
      ownerRows: indices.map((i) => i + 2).join(', '),
    })
  }
  return held
}

export function buildExcludedWorkbook(rows: PreparedExcludedRow[], held: HeldEntry[] = []) {
  const book = XLSX.utils.book_new()
  function append(name: string, data: string[][]) {
    const sheet = XLSX.utils.aoa_to_sheet(data)
    sheet['!cols'] = data[0].map((label) => ({ wch: /사유|메모|주소|안내/.test(label) ? 48 : 20 }))
    if (data.length > 1) sheet['!autofilter'] = { ref: sheet['!ref']! }
    XLSX.utils.book_append_sheet(book, sheet, name)
  }
  const labels = new Map<string, string>()
  for (const [label, key] of Object.entries(buildHeaderLabelToKeyMap())) {
    if (!labels.has(key)) labels.set(key, label)
  }
  const keys = CUSTOMER_EXCEL_UPLOAD_HEADERS
  append(CUSTOMER_EXCEL_SHEET_BASIC, [
    ['원본 행', '제외 사유', ...keys.map((key) => labels.get(key) ?? key)],
    ...rows.map((row) => [String(row.excelRow), row.reason, ...keys.map((key) => row.values[key] ?? '')]),
  ])
  for (const [name, columns] of definitions) {
    const entries = held.filter((entry) => entry.sheet === name)
    if (!entries.length) continue
    append(name, [
      ['원본 행', '원본 고객명(참고)', '고객 원본 행', '제외 사유', ...columns.map((column) => column.labelKo)],
      ...entries.map((entry) => [String(entry.row), entry.owner, entry.ownerRows, entry.reason,
        ...columns.map((column) => entry.values[column.key] ?? '')]),
    ])
  }
  append('수정안내', [
    ['항목', '수정 안내'],
    ['고객번호', '고객기본정보와 각 시트의 고객번호를 맞추세요. 원본 고객명과 행 번호는 참고용입니다.'],
    ['자동차', '소유자를 확인한 뒤 올바른 고객번호를 입력하고 잘못 연결된 중복 차량 행은 삭제하세요.'],
    ['재등록', '수정한 파일을 AI 업로드 → 등록 전 검토로 확인하세요. 이미 등록된 고객은 고객 상세에서 수정하세요.'],
    ['개인정보', '수정 파일을 안전하게 보관하고 등록이 끝나면 삭제하세요.'],
  ])
  return book
}
