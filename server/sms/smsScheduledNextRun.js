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
