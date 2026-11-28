import { KOREAN_HOLIDAYS } from '../../../../shared/schedule/koreanHolidays.js'

export { KOREAN_HOLIDAYS }

export type ScheduleHolidayMode = 'kr' | 'none'

/** @param ymd YYYY-MM-DD */
export function koreanHolidayName(ymd: string, mode: ScheduleHolidayMode): string {
  if (mode !== 'kr') return ''
  return KOREAN_HOLIDAYS[ymd] ?? ''
}

/** 0=일 … 6=토 (달력 날짜 기준, 시간대 무관) */
export function weekdayOfYmd(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

export type ScheduleDayTone = '' | 'sun' | 'sat' | 'holiday'

/** 일요일·공휴일 빨강, 토요일 파랑. 토요일 공휴일은 공휴일(빨강) 우선. */
export function scheduleDayTone(ymd: string, mode: ScheduleHolidayMode): ScheduleDayTone {
  if (koreanHolidayName(ymd, mode)) return 'holiday'
  const day = weekdayOfYmd(ymd)
  if (day === 0) return 'sun'
  if (day === 6) return 'sat'
  return ''
}

const PREF_PREFIX = 'onefc.schedule.holidayMode.'

/**
 * 예전 공휴일 표시 설정. 일정 화면은 이 값을 읽지 않고 공휴일을 항상 표시한다.
 * 저장 함수는 남아 있는 브라우저 값과의 호환 테스트용이다.
 */
export function readScheduleHolidayMode(userId: string | undefined, storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): ScheduleHolidayMode {
  try {
    const raw = storage?.getItem(PREF_PREFIX + (userId || 'anon'))
    return raw === 'none' ? 'none' : 'kr'
  } catch {
    return 'kr'
  }
}

export function writeScheduleHolidayMode(userId: string | undefined, mode: ScheduleHolidayMode, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(PREF_PREFIX + (userId || 'anon'), mode)
  } catch {
    /* 저장 실패 시 이번 화면에서만 적용 */
  }
}
