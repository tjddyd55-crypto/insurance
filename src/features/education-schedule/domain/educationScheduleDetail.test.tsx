import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { EducationSchedule, EducationScope } from '../api/educationScheduleApi'
import { EducationScheduleEditDialog } from '../components/EducationScheduleDialogs'
import {
  educationScheduleDetailRows,
  educationScheduleScopeLabel,
  formatEducationScheduleDate,
} from './educationScheduleDetail'

const item: EducationSchedule = {
  id: 'one',
  date: '2026-12-01',
  title: '정례조회',
  instructor: '',
  publicScope: 'GROUP_COMMON',
  scopeId: 1,
  canEdit: false,
  canDelete: false,
}

const scopes: EducationScope[] = [
  { key: 'GROUP_COMMON:1', type: 'GROUP_COMMON', id: 1, label: '원진에셋 (그룹 공통)' },
  { key: 'BRANCH:10', type: 'BRANCH', id: 10, label: '원진에셋 · 본사' },
]

const schedule = (overrides: Partial<EducationSchedule> = {}): EducationSchedule => ({ ...item, ...overrides })

describe('교육일정 상세 표시', () => {
  it('날짜에 서울 기준 요일을 붙인다', () => {
    expect(formatEducationScheduleDate('2026-12-01')).toBe('2026-12-01 (화)')
    expect(formatEducationScheduleDate('2026-12-05')).toBe('2026-12-05 (토)')
    expect(formatEducationScheduleDate('잘못된날짜')).toBe('잘못된날짜')
  })

  it('범위 라벨을 찾고 빈 값은 숨긴다', () => {
    expect(educationScheduleScopeLabel(item, scopes)).toBe('원진에셋 (그룹 공통)')
    expect(educationScheduleScopeLabel(schedule({ publicScope: 'BRANCH', scopeId: 99 }), [])).toBe('지점')
    expect(educationScheduleDetailRows(schedule({ instructor: '  ' }), scopes)).toEqual([
      { label: '교육기관/제목', value: '정례조회' },
      { label: '교육일자', value: '2026-12-01 (화)' },
      { label: '범위', value: '원진에셋 (그룹 공통)' },
    ])
    expect(educationScheduleDetailRows({
      ...schedule({ instructor: '김호지점장' }),
      place: '본사 대강당',
      time: '10:00',
      memo: '명찰 지참',
    }, scopes)).toEqual([
      { label: '교육기관/제목', value: '정례조회' },
      { label: '강사/담당', value: '김호지점장' },
      { label: '교육일자', value: '2026-12-01 (화)' },
      { label: '장소', value: '본사 대강당' },
      { label: '시간', value: '10:00' },
      { label: '메모', value: '명찰 지참' },
      { label: '범위', value: '원진에셋 (그룹 공통)' },
    ])
  })

  it('조회 전용 상세는 헤더·필드·닫기만 렌더하고 빈 강사는 숨긴다', () => {
    const html = renderToStaticMarkup(
      <EducationScheduleEditDialog
        date={item.date}
        item={schedule()}
        scopes={scopes}
        onClose={vi.fn()}
        onSave={vi.fn()}
        onDelete={vi.fn()}
      />,
    )
    expect(html).toContain('form-dialog__header')
    expect(html).toContain('form-dialog__title')
    expect(html).toContain('교육일정 상세')
    expect(html).toContain('form-dialog__close')
    expect(html).toContain('aria-label="닫기"')
    expect(html).toContain('education-dialog--schedule')
    expect(html).toContain('교육기관/제목')
    expect(html).toContain('정례조회')
    expect(html).toContain('2026-12-01 (화)')
    expect(html).toContain('원진에셋 (그룹 공통)')
    expect(html).not.toContain('강사/담당')
    expect(html).not.toContain('>장소<')
    expect(html).not.toContain('>시간<')
    expect(html).not.toContain('>메모<')
    expect(html).toContain('닫기')
    expect(html).not.toContain('>삭제<')
    expect(html).not.toContain('>저장<')
    expect(html).not.toContain('education-schedule-edit')
  })

  it('수정 권한이 있으면 기존 수정 폼과 삭제 버튼을 유지한다', () => {
    const html = renderToStaticMarkup(
      <EducationScheduleEditDialog
        date={item.date}
        item={schedule({ canEdit: true, canDelete: true, instructor: '김호지점장' })}
        scopes={scopes}
        onClose={vi.fn()}
        onSave={vi.fn()}
        onDelete={vi.fn()}
      />,
    )
    expect(html).toContain('교육일정 수정')
    expect(html).toContain('education-schedule-edit')
    expect(html).toContain('저장')
    expect(html).toContain('삭제')
    expect(html).toContain('취소')
    expect(html).not.toContain('education-details')
    expect(html).toContain('name="education-emphasis"')
    expect(html).toContain('강조 (주요 교육)')
    expect(html).toContain('중요 (핵심 교육)')
  })
})
