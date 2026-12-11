import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertScheduledNextRunInFuture,
  computeScheduledNextRunAt,
} from './smsScheduledNextRun.js'

test('computeScheduledNextRunAt: once future seoul time', () => {
  const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000)
  const y = futureDate.getUTCFullYear()
  const m = String(futureDate.getUTCMonth() + 1).padStart(2, '0')
  const d = String(futureDate.getUTCDate()).padStart(2, '0')
  const iso = computeScheduledNextRunAt({
    scheduleType: 'once',
    sendDate: `${y}-${m}-${d}`,
    sendTime: '09:00',
    enabled: true,
  })
  assert.ok(iso)
  assert.ok(Date.parse(iso) > Date.now())
})

test('computeScheduledNextRunAt: once past returns null', () => {
  const iso = computeScheduledNextRunAt({
    scheduleType: 'once',
    sendDate: '2020-01-01',
    sendTime: '09:00',
    enabled: true,
  })
  assert.equal(iso, null)
})

test('assertScheduledNextRunInFuture rejects past', () => {
  assert.throws(() => assertScheduledNextRunInFuture(null), /sms_schedule_past/)
  assert.throws(() => assertScheduledNextRunInFuture('2020-01-01T00:00:00.000Z'), /sms_schedule_past/)
})

test('computeScheduledNextRunAt: daily returns future', () => {
  const iso = computeScheduledNextRunAt({
    scheduleType: 'daily',
    sendTime: '23:59',
    enabled: true,
  })
  assert.ok(iso)
  assert.ok(Date.parse(iso) > Date.now())
})

test('monthly uses the last calendar day in Seoul and does not rerun after the scheduled minute', () => {
  const input = { scheduleType: 'monthly', monthDay: 31, sendTime: '09:00' }
  assert.equal(computeScheduledNextRunAt(input, new Date('2028-02-28T14:59:00Z')), '2028-02-29T00:00:00.000Z')
  assert.equal(computeScheduledNextRunAt(input, new Date('2028-02-29T00:00:00Z')), '2028-03-31T00:00:00.000Z')
  assert.equal(computeScheduledNextRunAt(input, new Date('2027-02-27T15:00:00Z')), '2027-02-28T00:00:00.000Z')
})

test('once rejects a date that JavaScript would normalize into a different month', () => {
  const now = new Date('2027-01-01T00:00:00Z')
  assert.equal(computeScheduledNextRunAt({ scheduleType: 'once', sendDate: '2027-02-29', sendTime: '09:00' }, now), null)
})

test('recurring reservations start and end on the selected Seoul dates', () => {
  const schedule = { scheduleType: 'daily', sendTime: '00:00', startDate: '2028-02-29', endDate: '2028-02-29' }
  const runAt = '2028-02-28T15:00:00.000Z'
  assert.equal(computeScheduledNextRunAt(schedule, new Date('2028-02-21T10:00:00Z')), runAt)
  assert.equal(computeScheduledNextRunAt(schedule, new Date(runAt)), null)
  assert.equal(computeScheduledNextRunAt({ ...schedule, startDate: '2028-02-30' }, new Date('2028-02-21T10:00:00Z')), null)
  assert.equal(computeScheduledNextRunAt({ ...schedule, scheduleType: 'weekly', weekdays: [3] }, new Date('2028-02-21T10:00:00Z')), null)
})
