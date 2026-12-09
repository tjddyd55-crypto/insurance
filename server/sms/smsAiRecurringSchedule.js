/**
 * AI 정기 자동문자 — Asia/Seoul 기준 다음 발송 시각 계산 (순수 함수).
 * 요일: 월=1 … 일=7 (smsScheduledNextRun.js 와 동일).
 */

const KST = 'Asia/Seoul'

function parseSendTime(sendTime) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(sendTime ?? '').trim())
  if (!match) {
    return null
  }
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || hour > 23 || minute > 59) {
    return null
  }
  return { hour, minute }
}

function parseYmd(ymd) {
  const s = String(ymd ?? '').trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return null
  }
  const [y, m, d] = s.split('-').map(Number)
  if (!y || !m || !d) {
    return null
  }
  return { y, m, d }
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** 29~31일이 없는 달은 말일로 보정 */
export function clampDomToMonth(year, month, dom) {
  const day = Number(dom)
  if (!Number.isInteger(day) || day < 1) {
    return null
  }
  const last = daysInMonth(year, month)
  return Math.min(day, last)
}

function seoulWeekdayFromYmd(ymd) {
  const p = parseYmd(ymd)
  if (!p) {
    return null
  }
  const iso = `${String(p.y).padStart(4, '0')}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: KST, weekday: 'short' }).format(
    new Date(`${iso}T12:00:00+09:00`),
  )
  const map = { Sun: 7, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  return map[wd] ?? null
}

function addDaysYmd(ymd, delta) {
  const p = parseYmd(ymd)
  if (!p) {
    return null
  }
  const base = new Date(`${String(p.y).padStart(4, '0')}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}T12:00:00+09:00`)
  base.setUTCDate(base.getUTCDate() + delta)
  const y = base.getUTCFullYear()
  const m = base.getUTCMonth() + 1
  const d = base.getUTCDate()
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function buildSeoulScheduledIso(ymd, sendTime) {
  const p = parseYmd(ymd)
  const time = parseSendTime(sendTime)
  if (!p || !time) {
    return null
  }
  const hh = String(time.hour).padStart(2, '0')
  const mm = String(time.minute).padStart(2, '0')
  const iso = `${String(p.y).padStart(4, '0')}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}T${hh}:${mm}:00+09:00`
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : iso
}

function isBeforeEndDate(ymd, endDate) {
  if (!endDate) {
    return true
  }
  const end = parseYmd(endDate)
  const cur = parseYmd(ymd)
  if (!end || !cur) {
    return true
  }
  if (cur.y < end.y) return true
  if (cur.y > end.y) return false
  if (cur.m < end.m) return true
  if (cur.m > end.m) return false
  return cur.d <= end.d
}

function isOnOrAfterStart(ymd, startDate) {
  const start = parseYmd(startDate)
  const cur = parseYmd(ymd)
  if (!start || !cur) {
    return false
  }
  if (cur.y > start.y) return true
  if (cur.y < start.y) return false
  if (cur.m > start.m) return true
  if (cur.m < start.m) return false
  return cur.d >= start.d
}

/**
 * @param {{
 *   scheduleType: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'every_n_days' | 'every_n_weeks';
 *   sendTime: string;
 *   weekdays?: number[];
 *   monthDay?: number;
 *   intervalN?: number;
 *   anchorStartDate?: string;
 *   startDate: string;
 *   endDate?: string | null;
 * }} schedule
 * @param {string} afterYmd — 이 날짜 strictly 이후부터 탐색 (YYYY-MM-DD)
 * @param {number} [maxScanDays=800]
 * @returns {string | null} ISO scheduled at
 */
function matchesScheduleOnYmd(schedule, candidateYmd) {
  const type = String(schedule.scheduleType ?? '').toLowerCase()
  if (type === 'daily') {
    return true
  }
  if (type === 'weekly') {
    const wd = seoulWeekdayFromYmd(candidateYmd)
    const weekdays = Array.isArray(schedule.weekdays) ? schedule.weekdays : []
    return wd != null && weekdays.includes(wd)
  }
  if (type === 'biweekly') {
    const wd = seoulWeekdayFromYmd(candidateYmd)
    const weekdays = Array.isArray(schedule.weekdays) ? schedule.weekdays : []
    const anchor = schedule.anchorStartDate ?? schedule.startDate
    if (wd == null || !weekdays.includes(wd) || !anchor) {
      return false
    }
    const diffDays = daysBetweenYmd(anchor, candidateYmd)
    const anchorWeekday = seoulWeekdayFromYmd(anchor)
    return diffDays != null && diffDays >= 0 && anchorWeekday != null && Math.floor((diffDays + anchorWeekday - 1) / 7) % 2 === 0
  }
  if (type === 'monthly') {
    const p = parseYmd(candidateYmd)
    if (!p) {
      return false
    }
    const dom = clampDomToMonth(p.y, p.m, Number(schedule.monthDay ?? 1))
    return dom === p.d
  }
  if (type === 'every_n_days') {
    const n = Number(schedule.intervalN ?? 1)
    const anchor = schedule.anchorStartDate ?? schedule.startDate
    const diff = daysBetweenYmd(anchor, candidateYmd)
    return diff != null && diff >= 0 && n > 0 && diff % n === 0
  }
  if (type === 'every_n_weeks') {
    const n = Number(schedule.intervalN ?? 1)
    const anchor = schedule.anchorStartDate ?? schedule.startDate
    const diff = daysBetweenYmd(anchor, candidateYmd)
    return diff != null && diff >= 0 && n > 0 && diff % (n * 7) === 0
  }
  return false
}

/**
 * @param {*} schedule
 * @param {string} afterYmd exclusive lower bound date (다음 슬롯은 afterYmd 이후)
 */
export function computeNextAiRecurringScheduledAt(schedule, afterYmd, maxScanDays = 800) {
  if (!parseSendTime(schedule.sendTime) || !schedule.startDate) {
    return null
  }
  const afterIso = buildSeoulScheduledIso(afterYmd, schedule.sendTime)
  const afterMs = afterIso ? Date.parse(afterIso) : 0

  for (let i = 1; i <= maxScanDays; i += 1) {
    const candidateYmd = addDaysYmd(afterYmd, i)
    if (!candidateYmd) {
      break
    }
    if (!isOnOrAfterStart(candidateYmd, schedule.startDate)) {
      continue
    }
    if (!isBeforeEndDate(candidateYmd, schedule.endDate)) {
      return null
    }
    if (!matchesScheduleOnYmd(schedule, candidateYmd)) {
      continue
    }
    const iso = buildSeoulScheduledIso(candidateYmd, schedule.sendTime)
    if (iso && Date.parse(iso) > afterMs) {
      return iso
    }
  }
  return null
}

function daysBetweenYmd(fromYmd, toYmd) {
  const a = parseYmd(fromYmd)
  const b = parseYmd(toYmd)
  if (!a || !b) {
    return null
  }
  const da = Date.parse(`${fromYmd}T12:00:00+09:00`)
  const db = Date.parse(`${toYmd}T12:00:00+09:00`)
  if (Number.isNaN(da) || Number.isNaN(db)) {
    return null
  }
  return Math.round((db - da) / (24 * 60 * 60 * 1000))
}

/**
 * 현재 시각이 회차 due 인지 (스케줄러 1분 tick용). 누락 회차 소길 발송 없음 — 오직 오늘·현재 send_time 슬롯만.
 * @param {ReturnType<typeof computeNextAiRecurringScheduledAt> extends string ? object : object} schedule
 * @param {string} todayYmd KST 오늘
 * @param {string} sendTimeHHmm
 * @param {number} nowMs
 */
export function isAiRecurringDueNow(schedule, todayYmd, sendTimeHHmm, nowMs = Date.now()) {
  const slotIso = buildSeoulScheduledIso(todayYmd, sendTimeHHmm)
  if (!slotIso) {
    return { due: false, scheduledAt: null }
  }
  const slotMs = Date.parse(slotIso)
  if (Number.isNaN(slotMs)) {
    return { due: false, scheduledAt: null }
  }
  if (Math.abs(slotMs - nowMs) > 90_000) {
    return { due: false, scheduledAt: null }
  }
  if (!isOnOrAfterStart(todayYmd, schedule.startDate)) {
    return { due: false, scheduledAt: null }
  }
  if (!isBeforeEndDate(todayYmd, schedule.endDate)) {
    return { due: false, scheduledAt: null }
  }
  if (!matchesScheduleOnYmd(schedule, todayYmd)) {
    return { due: false, scheduledAt: null }
  }
  return { due: true, scheduledAt: slotIso }
}

export { parseSendTime, parseYmd, daysBetweenYmd, seoulWeekdayFromYmd, addDaysYmd }