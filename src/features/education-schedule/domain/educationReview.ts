import { isValidDateString } from '../../../utils/dateInput'
import type { AnalyzedRow, ScheduleInput } from '../api/educationScheduleApi'

export type ReviewRow = ScheduleInput & {
  id: number
  day: number | null
  selected: boolean
  reviewReasons: string[]
  duplicateKey?: string
}

function inputKey(row: ScheduleInput) {
  return JSON.stringify([row.date, row.title.replace(/\s+/gu, ' ').trim(), row.instructor.replace(/\s+/gu, ' ').trim()])
}

export function isReviewDuplicate(row: ReviewRow) {
  return row.duplicateKey === inputKey(row)
}

export function buildReviewRows(rows: AnalyzedRow[]): ReviewRow[] {
  return rows.map((row) => ({
    id: row.index,
    date: row.date,
    day: row.day,
    title: row.title,
    instructor: row.instructor,
    selected: !row.duplicate && Boolean(row.date),
    reviewReasons: row.reviewReasons,
    duplicateKey: row.duplicate ? inputKey(row) : undefined,
  }))
}

export function canRegisterRow(row: ScheduleInput) {
  return isValidDateString(row.date) && row.title.trim().length > 0
}

export function toggleAllReviewRows(rows: ReviewRow[], selected: boolean) {
  return rows.map((row) => ({ ...row, selected: selected && canRegisterRow(row) && !isReviewDuplicate(row) }))
}

export function selectedReviewInputs(rows: ReviewRow[]): ScheduleInput[] {
  return rows.filter((row) => row.selected).map(({ date, title, instructor }) => ({ date, title, instructor }))
}

export type ReviewBadge = { key: 'duplicate' | 'date' | 'instructor' | 'required'; label: string; variant: 'danger' | 'neutral' }

export function reviewStatusBadges(row: ReviewRow): ReviewBadge[] {
  const badges: ReviewBadge[] = []
  const reasons = row.reviewReasons.join(' ')
  const hasTitle = row.title.trim().length > 0
  const hasDate = isValidDateString(row.date)
  if (isReviewDuplicate(row)) badges.push({ key: 'duplicate', label: '중복 일정', variant: 'danger' })
  if (!hasTitle) badges.push({ key: 'required', label: '필수값 누락', variant: 'danger' })
  if (!hasDate || /날짜|연월|요일/.test(reasons)) {
    badges.push({ key: 'date', label: '날짜 확인 필요', variant: 'neutral' })
  }
  if (/강사/.test(reasons)) badges.push({ key: 'instructor', label: '강사 확인 필요', variant: 'neutral' })
  return badges
}

export function formatExcludedHoliday(item: { date: string; text: string }) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.date)
  const label = match ? `${Number(match[2])}월 ${Number(match[3])}일` : item.date
  const name = item.text.replace(/\s+/gu, ' ').trim()
  return name ? `${label} ${name}` : label
}
