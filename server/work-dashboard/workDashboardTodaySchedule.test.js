import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getKstDateString } from '../../shared/dateTimeKst.js'
import { buildWorkDashboardSummary } from './workDashboardSummaryService.js'

const today = getKstDateString(new Date())
const scope = { userId: 'user-test', gaId: 10, role: 'USER', displayName: '테스트' }
const req = { user: { id: 'user-test', gaId: 10, role: 'USER', customerAccess: 'own' } }

/**
 * loadReminderSourceRows 의 SQL 형태에 맞춘 가짜 pool.
 * 상령일·자동차 만기·고객 알림일 행만 오늘(KST) 기준으로 반환한다.
 */
function createReminderSchedulePool() {
  const ageQueryCount = { n: 0 }
  const pool = {
    async query(sql, _params) {
      const text = String(sql)
      if (text.includes('sangnyeong_occ.event_date')) {
        ageQueryCount.n += 1
        return {
          rows: [
            {
              customer_id: 101,
              customer_name: '상령고객',
              phone: '010-1000-0001',
              event_date: today,
              created_at: '2026-01-01T00:00:00.000Z',
              assignee_name: '담당',
            },
          ],
        }
      }
      if (text.includes('INNER JOIN customer_cars cc') && text.includes('renewal_date')) {
        return {
          rows: [
            {
              customer_id: 102,
              customer_name: '자동차고객',
              phone: '010-2000-0002',
              car_id: 7,
              car_number: '11가1111',
              event_date: today,
              created_at: '2026-01-01T00:00:00.000Z',
              assignee_name: '담당',
            },
          ],
        }
      }
      if (text.includes('NOT EXISTS') && text.includes('customer_cars cc')) {
        return { rows: [] }
      }
      if (text.includes('customer_special_dates')) {
        const monthDay = today.slice(5)
        return {
          rows: [
            {
              special_date_id: 5,
              title: '기념알림',
              memo: '',
              date_value: `1990-${monthDay}`,
              created_at: '2026-01-01T00:00:00.000Z',
              customer_id: 103,
              customer_name: '알림고객',
              phone: '010-3000-0003',
              assignee_name: '담당',
            },
          ],
        }
      }
      if (/SELECT\s+COUNT\(/i.test(text)) {
        return { rows: [{ c: 0 }] }
      }
      return { rows: [] }
    },
  }
  return { pool, ageQueryCount }
}

describe('work dashboard today schedule', () => {
  it('오늘의 일정에서 상령일만 제외하고 자동차 만기·알림일은 포함한다', async () => {
    const { pool } = createReminderSchedulePool()
    const summary = await buildWorkDashboardSummary(pool, scope, req)

    const list = summary.sections.todayScheduleList
    assert.equal(list?.status, 'ok')
    const items = list?.data?.items ?? []
    assert.equal(items.some((item) => String(item.title).includes('상령일')), false)
    assert.equal(items.some((item) => String(item.title).includes('자동차 만기')), true)
    assert.equal(items.some((item) => String(item.title).includes('기념알림')), true)

    const cards = summary.sections.scheduleToday
    assert.equal(cards?.status, 'ok')
    assert.equal(cards?.data?.todayCount, 2)
    assert.equal(cards?.data?.todayCount, items.length)
  })
})