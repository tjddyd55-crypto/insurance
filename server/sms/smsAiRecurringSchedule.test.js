import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSeoulScheduledIso,
  clampDomToMonth,
  computeNextAiRecurringScheduledAt,
  isAiRecurringDueNow,
} from './smsAiRecurringSchedule.js'

test('monthly day 31 clamps on February', () => {
  assert.equal(clampDomToMonth(2026, 2, 31), 28)
  const iso = computeNextAiRecurringScheduledAt(
    {
      scheduleType: 'monthly',
      sendTime: '10:00',
      monthDay: 31,
      startDate: '2026-01-01',
      endDate: null,
    },
    '2026-01-30',
  )
  assert.equal(iso, buildSeoulScheduledIso('2026-01-31', '10:00'))
  const feb = computeNextAiRecurringScheduledAt(
    {
      scheduleType: 'monthly',
      sendTime: '10:00',
      monthDay: 31,
      startDate: '2026-01-01',
      endDate: null,
    },
    '2026-01-31',
  )
  assert.equal(feb, buildSeoulScheduledIso('2026-02-28', '10:00'))
})

test('weekly next occurrence respects weekdays', () => {
  const next = computeNextAiRecurringScheduledAt(
    {
      scheduleType: 'weekly',
      sendTime: '09:30',
      weekdays: [1, 3, 5],
      startDate: '2026-06-01',
    },
    '2026-06-01',
  )
  assert.ok(next)
  assert.equal(next, buildSeoulScheduledIso('2026-06-03', '09:30'))
})

test('every_n_days interval', () => {
  const next = computeNextAiRecurringScheduledAt(
    {
      scheduleType: 'every_n_days',
      sendTime: '08:00',
      intervalN: 3,
      anchorStartDate: '2026-06-01',
      startDate: '2026-06-01',
    },
    '2026-06-01',
  )
  assert.equal(next, buildSeoulScheduledIso('2026-06-04', '08:00'))
})

test('endDate stops future slots', () => {
  const next = computeNextAiRecurringScheduledAt(
    {
      scheduleType: 'daily',
      sendTime: '10:00',
      startDate: '2026-06-01',
      endDate: '2026-06-03',
    },
    '2026-06-03',
  )
  assert.equal(next, null)
})

test('isAiRecurringDueNow matches daily schedule within tick window', () => {
  const ymd = '2026-06-02'
  const slot = buildSeoulScheduledIso(ymd, '10:00')
  const due = isAiRecurringDueNow(
    {
      scheduleType: 'daily',
      sendTime: '10:00',
      startDate: '2026-01-01',
    },
    ymd,
    '10:00',
    Date.parse(slot) + 30_000,
  )
  assert.equal(due.due, true)
  assert.equal(due.scheduledAt, slot)
})

test('biweekly selected weekdays in alternating calendar weeks', () => {
  const config = { scheduleType: 'biweekly', sendTime: '09:00', weekdays: [1, 3, 5], startDate: '2026-12-14', anchorStartDate: '2026-12-14' }
  assert.equal(computeNextAiRecurringScheduledAt(config, '2026-12-14'), buildSeoulScheduledIso('2026-12-16', '09:00'))
  assert.equal(computeNextAiRecurringScheduledAt(config, '2026-12-18'), buildSeoulScheduledIso('2026-12-28', '09:00'))
  assert.equal(isAiRecurringDueNow(config, '2026-12-23', '09:00', Date.parse(buildSeoulScheduledIso('2026-12-23', '09:00'))).due, false)
})
test('every three weeks uses anchor not weekdays', () => {
  const config = { scheduleType: 'every_n_weeks', sendTime: '09:00', weekdays: [3], intervalN: 3, startDate: '2026-12-14' }
  assert.equal(computeNextAiRecurringScheduledAt(config, '2026-12-14'), buildSeoulScheduledIso('2027-01-04', '09:00'))
})
