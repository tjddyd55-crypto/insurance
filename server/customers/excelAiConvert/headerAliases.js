import { CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO, CUSTOMER_EXCEL_SAMPLE_HEADERS } from './columnSsot.js'

/** Deterministic header → standard key (normalized header text) */

function normHeader(s) {
  return String(s ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase()
}

/** @type {Record<string, string>} */
const ALIAS_TABLE = {
  고객번호: 'importKey',
  고객no: 'importKey',
  고객명: 'name',
  성명: 'name',
  이름: 'name',
  name: 'name',
  핸드폰: 'phone',
  휴대전화: 'phone',
  휴대폰: 'phone',
  휴대폰번호: 'phone',
  연락처: 'phone',
  전화번호: 'phone',
  mobile: 'phone',
  주민번호: 'ssn',
  주민등록번호: 'ssn',
  rrn: 'ssn',
  생일: 'birthDate',
  생년월일: 'birthDate',
  birthday: 'birthDate',
  성별: 'gender',
  gender: 'gender',
  주소: 'address',
  기본주소: 'address',
  상세주소: 'addressDetail',
  직종: 'job',
  직업: 'job',
  신장: 'height',
  키: 'height',
  체중: 'weight',
  몸무게: 'weight',
  비고: 'memo',
  메모: 'memo',
  remark: 'memo',
  이동통신사: 'carrier',
  통신사: 'carrier',
  문자수신거부: 'smsOptOut',
  소개경로: 'inflowSource',
  유입경로: 'inflowSource',
  소개자: 'referrerName',
  대표자: 'businessRepresentativeName',
  대표자명: 'businessRepresentativeName',
  사업자등록번호: 'businessNumber',
  사업자번호: 'businessNumber',
  사업장주소: 'businessAddress',
  사업장상세주소: 'businessAddressDetail',
  계좌번호: 'accountNumber',
  보험가입내역: 'insuranceHistory',
  운전여부: 'isDriver',
  차량번호: 'carNumber',
  차번호: 'carNumber',
  자동차모델명: 'carModel',
  차종: 'carModel',
  차명: 'carModel',
  연식: 'carYear',
  년식: 'carYear',
  갱신일: 'renewalDate',
  자동차종류: 'carType',
  자동차보험사: 'insuranceCompany',
  자동차보험회사: 'insuranceCompany',
  차량보험사: 'insuranceCompany',
  차량보험회사: 'insuranceCompany',
}

/**
 * @param {string} header
 * @returns {string | null}
 */
export function mapHeaderToStandardKey(header) {
  const n = normHeader(header)
  if (!n) {
    return null
  }
  if (ALIAS_TABLE[n]) {
    return ALIAS_TABLE[n]
  }
  const compact = n.replace(/[^a-z0-9가-힣]/g, '')
  if (ALIAS_TABLE[compact]) {
    return ALIAS_TABLE[compact]
  }
  return null
}

/**
 * @param {string[]} headers
 * @returns {Array<{ index: number, source: string, target: string }>}
 */
export function buildDeterministicColumnMap(headers) {
  const hasVehicle = headers.some((h) => ['carNumber', 'carModel', 'carType'].includes(mapHeaderToStandardKey(h)))
  const hasExplicitInsurer = headers.some((h) => mapHeaderToStandardKey(h) === 'insuranceCompany')
  const out = []
  const usedTargets = new Set()
  headers.forEach((h, index) => {
    const source = String(h ?? '').trim()
    if (!source) {
      return
    }
    const target = hasVehicle && !hasExplicitInsurer && ['보험사', '보험회사'].includes(normHeader(source))
      ? 'insuranceCompany'
      : mapHeaderToStandardKey(source)
    if (!target || usedTargets.has(target)) {
      return
    }
    usedTargets.add(target)
    out.push({ index, source, target })
  })
  return out
}

/**
 * @param {Array<{ index: number, source: string, target: string }>} columnMap
 */
export function hasMinimalCustomerIdentity(columnMap) {
  const targets = new Set(columnMap.map((c) => c.target))
  const hasName = targets.has('name')
  const hasPhoneOrSsn = targets.has('phone') || targets.has('ssn')
  return hasName && hasPhoneOrSsn
}

/**
 * ONE FC 표준 한글 헤더 시트용 identity mapping
 * @param {string[]} headers
 */
export function buildStandardFormatColumnMap(headers) {
  const labelToKey = {}
  for (let i = 0; i < CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO.length; i += 1) {
    labelToKey[CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO[i]] = CUSTOMER_EXCEL_SAMPLE_HEADERS[i]
  }
  labelToKey['휴대폰번호'] = 'phone'
  labelToKey['주민번호'] = 'ssn'
  const out = []
  headers.forEach((h, index) => {
    const source = String(h ?? '').trim()
    if (!source) {
      return
    }
    const target = labelToKey[source] ?? mapHeaderToStandardKey(source)
    if (target) {
      out.push({ index, source, target })
    }
  })
  return out
}
