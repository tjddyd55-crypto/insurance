import { describe, expect, it } from 'vitest'
import { buildListCustomersSearchParams } from './customersApi'

function paramsToRecord(q: URLSearchParams): Record<string, string> {
  return Object.fromEntries(q.entries())
}

describe('buildListCustomersSearchParams — PRE-#546 호환 매핑', () => {
  it('기본 목록(limit만)', () => {
    expect(paramsToRecord(buildListCustomersSearchParams({ limit: 500 }))).toEqual({ limit: '500' })
  })

  it('계약 탭 CONTRACTED / UNCONTRACTED', () => {
    expect(paramsToRecord(buildListCustomersSearchParams({ limit: 500, contractStatus: 'CONTRACTED' }))).toEqual({
      contractStatus: 'CONTRACTED',
      limit: '500',
    })
    expect(
      paramsToRecord(
        buildListCustomersSearchParams({ limit: 500, contractStatus: 'UNCONTRACTED', offset: 0 }),
      ),
    ).toEqual({
      contractStatus: 'UNCONTRACTED',
      offset: '0',
      limit: '500',
    })
  })

  it('상담 필터·정렬·유입·후속', () => {
    const q = buildListCustomersSearchParams({
      limit: 500,
      contractStatus: 'CONTRACTED',
      consultationFilter: 'no_since',
      noConsultationSince: '2026-05-01',
      consultationKeyword: '갱신',
      sort: 'name_asc',
      inflowSource: '소개',
      followUpFilter: 'today',
      nextContactFrom: '2026-06-01',
      nextContactTo: '2026-06-30',
    })
    const rec = paramsToRecord(q)
    expect(rec.consultationFilter).toBe('no_since')
    expect(rec.consultationStatus).toBe('no_consultation_since')
    expect(rec.noConsultationSince).toBe('2026-05-01')
    expect(rec.consultationKeyword).toBe('갱신')
    expect(rec.sort).toBe('name_asc')
    expect(rec.inflowSource).toBe('소개')
    expect(rec.followUpFilter).toBe('today')
    expect(rec.nextContactFrom).toBe('2026-06-01')
    expect(rec.nextContactTo).toBe('2026-06-30')
  })

  it('신규 대시보드 필터만 추가 쿼리 키', () => {
    expect(
      paramsToRecord(
        buildListCustomersSearchParams({
          limit: 500,
          contractStatus: 'ALL',
          birthdayToday: true,
          appLinked: true,
        }),
      ),
    ).toEqual({
      contractStatus: 'ALL',
      limit: '500',
      birthdayToday: '1',
      appLinked: '1',
    })
  })

  it('빈 contractStatus는 쿼리에 넣지 않음', () => {
    expect(paramsToRecord(buildListCustomersSearchParams({ limit: 100 }))).not.toHaveProperty('contractStatus')
  })
})