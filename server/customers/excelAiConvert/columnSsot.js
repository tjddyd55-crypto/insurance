/** Mirrors src/features/customers/config/customerExcelUploadColumnSsot.ts + full profile sheets */

export const CUSTOMER_EXCEL_SHEET_BASIC = '고객기본정보'
export const CUSTOMER_EXCEL_SHEET_CARS = '자동차'
export const CUSTOMER_EXCEL_SHEET_SPECIAL_DATES = '알림일'
export const CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS = '추가정보'
export const CUSTOMER_EXCEL_SHEET_FIRE = '화재보험'
export const CUSTOMER_EXCEL_SHEET_GUIDE = '입력안내'

/** @type {readonly string[]} */
export const CUSTOMER_EXCEL_STANDARD_KEYS = Object.freeze([
  'importKey',
  'name',
  'phone',
  'ssn',
  'birthDate',
  'gender',
  'address',
  'addressDetail',
  'job',
  'height',
  'weight',
  'memo',
  'carrier',
  'smsOptOut',
  'inflowSource',
  'referrerName',
  'treatmentHistoryNote',
  'medicationHistoryNote',
  'medical',
  'insuranceHistory',
  'accountNumber',
  'businessRepresentativeName',
  'businessNumber',
  'businessAddress',
  'businessAddressDetail',
  'businessMemo',
  'isDriver',
  'carType',
  'insuranceCompany',
  'carNumber',
  'carModel',
  'carYear',
  'renewalDate',
])

const KEY_LABELS = Object.freeze({
  importKey: '고객번호',
  name: '이름',
  phone: '휴대폰',
  ssn: '주민등록번호',
  birthDate: '생년월일',
  gender: '성별',
  address: '주소',
  addressDetail: '상세주소',
  job: '직업',
  height: '키',
  weight: '몸무게',
  memo: '메모',
  carrier: '통신사',
  smsOptOut: '문자수신거부',
  inflowSource: '유입경로',
  referrerName: '소개자',
  treatmentHistoryNote: '수술치료병력',
  medicationHistoryNote: '약복용병력',
  medical: '병력사항(레거시)',
  insuranceHistory: '보험가입내역',
  accountNumber: '계좌번호',
  businessRepresentativeName: '대표자명',
  businessNumber: '사업자번호',
  businessAddress: '사업장주소',
  businessAddressDetail: '사업장상세주소',
  businessMemo: '사업자메모',
  isDriver: '운전여부',
  carType: '자동차종류',
  insuranceCompany: '보험회사',
  carNumber: '차번호',
  carModel: '자동차모델명',
  carYear: '년식',
  renewalDate: '갱신일',
})

export const CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO = CUSTOMER_EXCEL_STANDARD_KEYS.filter(
  (k) => !['insuranceCompany', 'carType', 'carNumber', 'carModel', 'carYear', 'renewalDate'].includes(k),
).map((k) => KEY_LABELS[k])

export const CUSTOMER_EXCEL_SAMPLE_HEADERS = CUSTOMER_EXCEL_STANDARD_KEYS.filter(
  (k) => !['insuranceCompany', 'carType', 'carNumber', 'carModel', 'carYear', 'renewalDate'].includes(k),
)

export const CUSTOMER_EXCEL_CAR_SHEET_COLUMNS = [
  { key: 'importKey', labelKo: '고객번호' },
  { key: 'carNumber', labelKo: '차량번호' },
  { key: 'carModel', labelKo: '차종(차명)' },
  { key: 'carYear', labelKo: '연식' },
  { key: 'renewalDate', labelKo: '갱신일' },
  { key: 'carType', labelKo: '자동차종류' },
  { key: 'memo', labelKo: '차량메모' },
  { key: 'isPrimary', labelKo: '대표차량(Y/N)' },
  { key: 'insuranceCompany', labelKo: '보험회사' },
]

export const MAPPING_TARGETS = new Set([...CUSTOMER_EXCEL_STANDARD_KEYS, 'memo', 'ignore'])

export function labelForStandardKey(key) {
  return KEY_LABELS[key] ?? key
}

export function coerceMappingTarget(raw) {
  const t = String(raw ?? '').trim()
  if (!t) {
    return 'ignore'
  }
  if (MAPPING_TARGETS.has(t)) {
    return t
  }
  return 'memo'
}
