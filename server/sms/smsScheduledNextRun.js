export { computeScheduledNextRunAt } from '../../shared/smsScheduledNextRun.js'

export function assertScheduledNextRunInFuture(nextRunAt) {
  if (!nextRunAt) {
    const err = new Error('sms_schedule_past')
    err.status = 400
    err.publicMessage = '예약 발송 시간은 현재 시각 이후여야 합니다.'
    throw err
  }
  if (Date.parse(nextRunAt) <= Date.now()) {
    const err = new Error('sms_schedule_past')
    err.status = 400
    err.publicMessage = '예약 발송 시간은 현재 시각 이후여야 합니다.'
    throw err
  }
}

export function toScheduledDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${value.getFullYear()}-${month}-${day}`
  }
  return value ? String(value).slice(0, 10) : null
}
