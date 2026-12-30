import { cellToString, isEmptyPlaceholder } from './normalizeValues.js'
import { detectTabularSheet, headersHaveCustomerIdentity } from './sheetAnalysis.js'
import {
  CUSTOMER_EXCEL_SHEET_BASIC,
  CUSTOMER_EXCEL_SHEET_CARS,
  CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS,
  CUSTOMER_EXCEL_SHEET_FIRE,
  CUSTOMER_EXCEL_SHEET_GUIDE,
  CUSTOMER_EXCEL_SHEET_SPECIAL_DATES,
} from './columnSsot.js'

const SKIP_SHEET_NAMES = new Set([CUSTOMER_EXCEL_SHEET_GUIDE])

const ONE_FC_BASIC_SHEET_NAMES = new Set([CUSTOMER_EXCEL_SHEET_BASIC, '고객데이터'])
const ONE_FC_RELATED_SHEET_NAMES = new Set([
  CUSTOMER_EXCEL_SHEET_CARS,
  CUSTOMER_EXCEL_SHEET_SPECIAL_DATES,
  CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS,
  CUSTOMER_EXCEL_SHEET_FIRE,
  CUSTOMER_EXCEL_SHEET_GUIDE,
])

const CUSTOMER_MEMO_NAME_LINE = /(?:^|\n)\s*[-–]?\s*이름\s*[:：]/i
const CUSTOMER_MEMO_SUPPORT_MARKERS =
  /주민(?:등록)?\s*번호|휴대(?:폰|전화)|핸드폰|생년월일|직업\s*[:：]|주소\s*[:：]/i
const CUSTOMER_MEMO_CONTACT_LINE = /(?:^|\n)\s*[-–]?\s*연락처\s*[:：]/i
const GUIDANCE_MARKERS =
  /경정\s*청구|손해\s*사정|필요\s*서류|접수\s*(?:방법|안내)|문의\s*(?:전화|처)|안내\s*사항|담당\s*부서|팩스\s*번호/i
const VENDOR_CARD_MARKERS = /(?:^|\n)\s*\d+\.\s*업체명|업체명\s*[:：]|대표자\s*[:：]/i

/**
 * 업체 연락처 카드(경정청구 시트 등) — 고객 메모가 아님.
 * @param {string} text
 */
export function cellLooksLikeVendorContactCard(text) {
  const t = cellToString(text).trim()
  if (t.length < 8) {
    return false
  }
  if (!VENDOR_CARD_MARKERS.test(t)) {
    return false
  }
  const hasCompany = /업체명\s*[:：]/.test(t) || /(?:^|\n)\s*\d+\.\s*업체명/.test(t)
  const hasRep = /대표자\s*[:：]/.test(t)
  return hasCompany && (hasRep || /(?:^|\n)\s*\d+\.\s*대표자/.test(t))
}

/**
 * @param {string} text
 */
export function cellLooksLikeCustomerMemo(text) {
  const t = cellToString(text).trim()
  if (t.length < 6) {
    return false
  }
  if (cellLooksLikeVendorContactCard(t)) {
    return false
  }
  if (CUSTOMER_MEMO_NAME_LINE.test(t)) {
    return true
  }
  if (CUSTOMER_MEMO_CONTACT_LINE.test(t)) {
    return true
  }
  return CUSTOMER_MEMO_SUPPORT_MARKERS.test(t)
}

function nonEmptyCellTexts(matrix) {
  /** @type {string[]} */
  const texts = []
  if (!matrix?.length) {
    return texts
  }
  for (const row of matrix) {
    if (!Array.isArray(row)) {
      continue
    }
    for (const cell of row) {
      if (isEmptyPlaceholder(cell)) {
        continue
      }
      const t = cellToString(cell).trim()
      if (t) {
        texts.push(t)
      }
    }
  }
  return texts
}

/**
 * @param {unknown[][]} matrix
 */
export function sheetHasNonEmptyCells(matrix) {
  return nonEmptyCellTexts(matrix).length > 0
}

/**
 * Sheet content is guidance / non-customer (e.g. 경정청구 안내).
 * @param {unknown[][]} matrix
 * @param {string} [sheetName]
 */
export function sheetLooksLikeNonCustomerContent(matrix, sheetName = '') {
  const texts = nonEmptyCellTexts(matrix)
  if (texts.length === 0) {
    return false
  }
  const tabular = detectTabularSheet(matrix)
  if (tabular && headersHaveCustomerIdentity(tabular.headers)) {
    return false
  }
  const memoLike = texts.filter((t) => cellLooksLikeCustomerMemo(t)).length
  const vendorLike = texts.filter((t) => cellLooksLikeVendorContactCard(t)).length
  const guidanceLike = texts.filter(
    (t) => GUIDANCE_MARKERS.test(t) && !cellLooksLikeCustomerMemo(t) && !cellLooksLikeVendorContactCard(t),
  ).length
  const name = String(sheetName || '')
  const nameSuggestsGuidance = /경정|청구|손해사정|업무\s*안내/.test(name)
  if (nameSuggestsGuidance && memoLike === 0) {
    return true
  }
  if (nameSuggestsGuidance && vendorLike >= Math.max(1, Math.ceil(texts.length * 0.2))) {
    return true
  }
  if (nameSuggestsGuidance && guidanceLike >= 1 && memoLike <= vendorLike + guidanceLike) {
    return true
  }
  if (guidanceLike >= 1 && guidanceLike >= memoLike) {
    return true
  }
  if (vendorLike >= Math.max(2, Math.ceil(texts.length * 0.4)) && vendorLike > memoLike) {
    return true
  }
  return false
}

/**
 * @param {unknown[][]} matrix
 */
export function sheetLooksLikeCustomerMemoGrid(matrix) {
  const texts = nonEmptyCellTexts(matrix)
  if (texts.length === 0) {
    return false
  }
  const memoLike = texts.filter((t) => cellLooksLikeCustomerMemo(t)).length
  if (memoLike === 0) {
    return false
  }
  return memoLike >= Math.max(1, Math.ceil(texts.length * 0.25))
}

/**
 * @param {unknown[][]} matrix
 * @param {string} [sheetName]
 */
export function sheetEligibleForUnstructuredMemoMerge(matrix, sheetName = '') {
  if (!sheetHasNonEmptyCells(matrix)) {
    return false
  }
  if (sheetLooksLikeNonCustomerContent(matrix, sheetName)) {
    return false
  }
  const tabular = detectTabularSheet(matrix)
  if (tabular && headersHaveCustomerIdentity(tabular.headers)) {
    return false
  }
  return sheetLooksLikeCustomerMemoGrid(matrix)
}

/**
 * Primary unstructured sheet plus other memo-grid sheets to merge (workbook order).
 * @param {{ name: string, matrix: unknown[][] }[]} sheets
 * @param {string} primarySheetName
 */
export function listCompanionUnstructuredMemoSheets(sheets, primarySheetName) {
  /** @type {{ name: string, matrix: unknown[][] }[]} */
  const ordered = []
  const primary = sheets.find((s) => s.name === primarySheetName)
  if (primary) {
    ordered.push(primary)
  }
  for (const s of sheets) {
    if (s.name === primarySheetName) {
      continue
    }
    if (SKIP_SHEET_NAMES.has(s.name)) {
      continue
    }
    if (ONE_FC_RELATED_SHEET_NAMES.has(s.name) || ONE_FC_BASIC_SHEET_NAMES.has(s.name)) {
      continue
    }
    if (!sheetEligibleForUnstructuredMemoMerge(s.matrix, s.name)) {
      continue
    }
    ordered.push(s)
  }
  return ordered
}