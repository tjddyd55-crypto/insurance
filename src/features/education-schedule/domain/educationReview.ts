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
