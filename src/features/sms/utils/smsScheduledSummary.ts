import { computeScheduledNextRunAt } from '@insurance-shared/smsScheduledNextRun.js'
import { SMS_SCHEDULE_WEEKDAY_OPTIONS } from '../config/smsScheduled.config'
import type { SmsScheduledFormState, SmsScheduledRule } from '../types/smsScheduled.types'

function weekdayLabel(value: number): string {
  return SMS_SCHEDULE_WEEKDAY_OPTIONS.find((d) => d.value === value)?.label ?? String(value)
}

export function formatScheduleTimeLabel(sendTime: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(sendTime.trim())
  if (!match) {
    return sendTime
  }
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return sendTime
  }
  const period = hour < 12 ? '오전' : '오후'
  const hour12 = hour % 12 === 0 ? 12 : hour % 12
  return minute === 0 ? `${period} ${hour12}:00` : `${period} ${hour12}:${String(minute).padStart(2, '0')}`
}

export function formatScheduleDateLabel(sendDate: string): string {
  if (!sendDate) {
    return ''
  }
  const date = new Date(`${sendDate}T00:00:00`)
  if (Number.isNaN(date.getTime())) {
    return sendDate
  }
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function formatScheduleWeekdaysLabel(weekdays: number[] | undefined): string {
  if (!weekdays?.length) {
    return ''
  }
  return weekdays
    .slice()
    .sort((a, b) => a - b)
    .map(weekdayLabel)
    .join('/')
}

export function buildScheduleSummary(
  input: Pick<
    SmsScheduledRule | SmsScheduledFormState,
    'scheduleType' | 'sendDate' | 'sendTime' | 'weekdays' | 'monthDay'
  >,
): string {
  const timeLabel = formatScheduleTimeLabel(input.sendTime)
  switch (input.scheduleType) {
    case 'once': {
      const dateLabel = formatScheduleDateLabel(input.sendDate ?? '')
      return dateLabel ? `${dateLabel} ${timeLabel} 발송` : `${timeLabel} 발송`
    }
    case 'daily':
      return `매일 ${timeLabel} 발송`
    case 'weekly': {
      const days = formatScheduleWeekdaysLabel(input.weekdays)
      return days ? `매주 ${days} ${timeLabel} 발송` : `매주 ${timeLabel} 발송`
    }
    case 'monthly':
      return `매월 ${input.monthDay ?? 1}일 ${timeLabel} 발송`
    default:
      return timeLabel
  }
}

export function buildScheduleListCardMeta(rule: SmsScheduledRule): string {
  const enabledLabel = rule.enabled && rule.status === 'active' ? '활성' : '비활성'
  return `${enabledLabel} · ${buildScheduleSummary(rule)}`
}

export function computeNextRunAtPreview(
  input: Pick<SmsScheduledFormState, 'scheduleType' | 'sendDate' | 'startDate' | 'endDate' | 'sendTime' | 'weekdays' | 'monthDay' | 'enabled'>,
): string | null {
  return computeScheduledNextRunAt(input)
}

export function formatNextRunAtLabel(iso: string | null | undefined): string {
  if (!iso) {
    return '다음 실행 예정 없음'
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return '다음 실행 예정 없음'
  }
  return date.toLocaleString('ko-KR', { hour12: false, timeZone: 'Asia/Seoul' })
}
