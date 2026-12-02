/**
 * PDF 자동화 엔진 — 프론트 공용 타입.
 *
 * 서버측 `server/pdf-engine/schema/fieldSpec.js` 와 동일 형상.
 * 필드 타입을 추가할 때는 서버 스키마 + 여기 + DB CHECK 제약(initDb) 을 같이 수정한다.
 */

export const PDF_FIELD_TYPES = [
  'text',
  'textarea',
  'checkbox',
  'radio',
  'signature',
] as const
export type PdfFieldType = (typeof PDF_FIELD_TYPES)[number]

/** 관리자 좌표 에디터 드롭다운 표시용 — value 는 서버 fieldSpec 과 동일 */
export const PDF_FIELD_TYPE_LABELS: Record<PdfFieldType, string> = {
  text: '텍스트',
  textarea: '여러 줄 텍스트',
  checkbox: '체크박스',
  radio: '라디오',
  signature: '손사인',
}

/** 전자계약 PDF 필드 입력 주체(1단계). 서버 `fieldSpec.inputRole` 과 동일. */
export const PDF_INPUT_ROLES = ['customer', 'sender', 'disabled'] as const
export type PdfInputRole = (typeof PDF_INPUT_ROLES)[number]

export const PDF_INPUT_ROLE_LABELS: Record<PdfInputRole, string> = {
  customer: '고객 입력',
  sender: '설계사 발송 시 입력',
  disabled: '사용 안 함',
}

export const PDF_TEXT_OUTPUT_MODES = ['text', 'segments', 'digits'] as const
export type PdfTextOutputMode = (typeof PDF_TEXT_OUTPUT_MODES)[number]

export type PdfDigitAlign = 'left' | 'right'

export type PdfDatePart = 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second'

export interface PdfTextOutputConfig {
  mode: PdfTextOutputMode
  digitCount?: number | null
  digitAlign?: PdfDigitAlign
  gapAfterIndex?: number | null
  extraGapPt?: number | null
  segmentPreset?: string | null
  valueKind?: 'digits_only' | 'any'
  minLength?: number | null
  maxLength?: number | null
}

export interface PdfPlacement {
  /** 0-based 페이지 인덱스. */
  page: number
  /** PDF 포인트(원점 좌하단). */
  x: number
  y: number
  /** 텍스트 박스 너비. 있으면 줄바꿈/정렬 기준이 된다. */
  width: number | null
  /** 텍스트 박스 높이. textarea 에서 라인 초과 방지. */
  height: number | null
  /** 텍스트 크기(pt). null 이면 서버 기본값(11pt). */
  fontSize: number | null
  align: 'left' | 'center' | 'right'
  /**
   * radio/checkbox: 이 placement 가 대표하는 checked_value(레거시 optionValue 와 동일).
   */
  optionValue: string | null
  checkedValue?: string | null
  /** checkbox 전용 — 기본 check(✓). lines 는 레거시 라인 마크. */
  checkboxStyle?: 'check' | 'lines' | null
  /** digits 모드: 이 칸에 출력할 문자 인덱스(0부터). */
  charIndex?: number | null
  /** segments 모드: 원문 슬라이스 시작(포함). */
  sliceStart?: number | null
  /** segments 모드: 원문 슬라이스 끝(미포함). */
  sliceEnd?: number | null
  /** segments 모드: 날짜·시간 구성요소. */
  datePart?: PdfDatePart | null
  /**
   * corner(기본): x,y = 박스 좌하단. center: x,y = 박스 가로 중심 + 글자 baseline(digits 칸).
   */
  positionAnchor?: 'center' | null
}

export type PdfFieldDataSourceType = 'manual' | 'customer'

/** 템플릿에 저장되는 매핑 메타 — 실제 고객 값은 저장하지 않는다. */
export interface PdfFieldDataMapping {
  dataSourceType: PdfFieldDataSourceType
  customerFieldKey: string | null
  customerFieldLabel: string | null
  fallbackText: string | null
  transformType: string | null
  /** true 일 때만 저장 — B 고객 데이터가 들어갈 좌표 */
  useSecondaryCustomer?: boolean
}

export const DEFAULT_PDF_FIELD_DATA_MAPPING: PdfFieldDataMapping = {
  dataSourceType: 'manual',
  customerFieldKey: null,
  customerFieldLabel: null,
  fallbackText: null,
  transformType: null,
}

export interface PdfFieldSpec {
  fieldKey: string
  label: string
  fieldType: PdfFieldType
  required: boolean
  orderIndex: number
  /**
   * 신청서 입력 화면 표시 순서. null 이면 orderIndex → placement(page,y,x) fallback.
   * PDF 좌표 위치와 독립적이다.
   */
  inputOrder?: number | null
  /** 고객 공개 서명 단계 / 설계사 발송 전 입력 / 미사용 */
  inputRole: PdfInputRole
  /** 좌표 필드 ↔ 고객 데이터 매핑 (템플릿 저장용) */
  dataMapping: PdfFieldDataMapping
  /**
   * PUT /admin/pdf-templates/:id/fields 저장 시에만 전송.
   * true 이면 사용자가 입력 방식을 "직접 입력"으로 명시 해제한 것이다.
   * DB에는 저장되지 않는다.
   */
  dataMappingClearIntent?: boolean
  /**
   * checkbox/radio 타입의 선택지(사용자에게 보이는 세부 라벨).
   * 다른 타입은 null.
   * UI 에서 옵션을 추가/삭제/재정렬할 수 있다.
   */
  options: string[] | null
  placements: PdfPlacement[]
  /** text/textarea 전용 — 청구 PDF 출력 분할 모드. 미설정·text 는 전체 문자열. */
  textOutput?: PdfTextOutputConfig | null
}

export interface PdfSourceFileMetadata {
  fileName: string
  startPage: number
  endPage: number
  pageCount: number
}

export interface PdfTemplateSummary {
  id: number
  gaId: number | null
  gaName: string | null
  gaCode: string | null
  code: string
  title: string
  description: string
  pageCount: number
  sourcePdfMetadata?: PdfSourceFileMetadata[] | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface PdfTemplateDetail {
  template: PdfTemplateSummary
  fields: (PdfFieldSpec & { id: number })[]
}
