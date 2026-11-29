import type { AnalysisResult, AnalyzedRow } from '../api/educationScheduleApi'

const DEV_HOSTS = new Set(['localhost', '127.0.0.1', 'insurance-dev.up.railway.app'])
const MAX_QA_ROWS = 80

export function isEducationAiQaHost(hostname: string) {
  return DEV_HOSTS.has(hostname)
}

export function readEducationAiQaMode(search: string, hostname: string): string | null {
  if (!isEducationAiQaHost(hostname)) return null
  const value = new URLSearchParams(search).get('eduAiQa')?.trim()
  return value || null
}

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function parseYearMonth(anchorMonth: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(anchorMonth)
  if (!match) return { year: 2026, month: 12, yearMonth: '2026-12' }
  return { year: Number(match[1]), month: Number(match[2]), yearMonth: `${match[1]}-${match[2]}` }
}

export function buildEducationAiQaAnalysis(mode: string, anchorMonth: string): AnalysisResult {
  const { year, month, yearMonth } = parseYearMonth(anchorMonth)
  const count = Math.min(MAX_QA_ROWS, Math.max(1, Number(mode) || 0))
  const lastDay = new Date(year, month, 0).getDate()
  const rows: AnalyzedRow[] = []
  for (let index = 0; index < count; index += 1) {
    const day = (index % lastDay) + 1
    const long = index === count - 1 || index === 6
    const noInstructor = index === 2 || index % 7 === 2
    const duplicate = index === 4
    rows.push({
      index,
      date: `${yearMonth}-${pad(day)}`,
      day,
      title: long
        ? `QA긴제목 t851u ${index + 1} 교보생명 설계사 기본과정 집합교육 영진지점 추가설명`
        : `QA교육 t851u ${index + 1}번`,
      instructor: noInstructor ? '' : long ? 'QA긴강사명 김호지점장 겸 교육담당 수석매니저' : `QA강사${index + 1}`,
      reviewReasons: index === 3 ? ['날짜와 이미지의 요일 열이 일치하지 않습니다.'] : [],
      duplicate,
    })
  }
  const excluded = month === 12
    ? [{ date: `${year}-12-25`, text: '성탄절', reason: 'holiday' as const }]
    : []
  return {
    year,
    month,
    yearMonth,
    needsYearMonthConfirm: false,
    rows,
    excluded,
  }
}
