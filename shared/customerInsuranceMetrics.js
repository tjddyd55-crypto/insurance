import { getKstDateString } from './dateTimeKst.js'

/**
 * 보험나이·상령일 계산 — src/features/customers/utils/insuranceAge.ts 와 동일 알고리즘.
 * 서버 SMS 대상 검색·스냅샷에서 재사용한다.
 */

/** KST 달력 날짜를 로컬 Date(자정)로 — 보험나이·상령일 SSOT 기준일 */
export function kstTodayCalendarDate(instant = new Date()) {
  const [year, month, day] = getKstDateString(instant).split('-').map(Number)
  return new Date(year, month - 1, day)
}

function currentInsuranceDate() {
  return kstTodayCalendarDate()
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export function formatLocalYmd(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function calculateInsuranceAgeFromBirthDate(birthDate, today = currentInsuranceDate()) {
  const birth = startOfDay(birthDate)
  const todayNorm = startOfDay(today)

  // Keep the established birthday + six calendar months rule (including
  // JavaScript's month-end overflow), but anchor it to the latest birthday.
  let birthdayYear = todayNorm.getFullYear()
  if (todayNorm < new Date(birthdayYear, birth.getMonth(), birth.getDate())) {
    birthdayYear -= 1
  }
  const age = birthdayYear - birth.getFullYear()
  const thresholdForYear = (year) => {
    const birthday = new Date(year, birth.getMonth(), birth.getDate())
    return new Date(year, birthday.getMonth() + 6, birthday.getDate())
  }
  const threshold = thresholdForYear(birthdayYear)
  const insuranceAge = todayNorm >= threshold ? age + 1 : age
  let nextBirthdayYear = birthdayYear
  let maturityDate = threshold
  while (maturityDate < todayNorm) {
    nextBirthdayYear += 1
    maturityDate = thresholdForYear(nextBirthdayYear)
  }

  return { insuranceAge, maturityDate }
}

export function parseBirthDateFromRrn(rrn) {
  const clean = String(rrn ?? '').replace(/[^0-9]/g, '')
  if (clean.length < 7) {
    return null
  }

  const birth = clean.substring(0, 6)
  const genderCode = clean[6]

  let yearPrefix = null
  if (['1', '2', '5', '6'].includes(genderCode)) {
    yearPrefix = '19'
  }
  if (['3', '4', '7', '8'].includes(genderCode)) {
    yearPrefix = '20'
  }
  if (!yearPrefix) {
    return null
  }

  const year = Number(yearPrefix + birth.substring(0, 2))
  const month = Number(birth.substring(2, 4))
  const day = Number(birth.substring(4, 6))
  const birthDate = new Date(year, month - 1, day)
  if (
    Number.isNaN(birthDate.getTime()) ||
    birthDate.getFullYear() !== year ||
    birthDate.getMonth() !== month - 1 ||
    birthDate.getDate() !== day
  ) {
    return null
  }

  return birthDate
}

export function calculateInsuranceAgeFromRrn(rrn, today = currentInsuranceDate()) {
  const birthDate = parseBirthDateFromRrn(rrn)
  if (!birthDate) {
    return null
  }
  const { insuranceAge, maturityDate } = calculateInsuranceAgeFromBirthDate(birthDate, today)
  return { insuranceAge, maturityDate, birthDate }
}

export function getSangnyeongDday(maturityYmd, today = currentInsuranceDate()) {
  if (!maturityYmd || typeof maturityYmd !== 'string') {
    return null
  }
  const datePart = maturityYmd.trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return null
  }
  const [y, m, d] = datePart.split('-').map(Number)
  const target = new Date(y, m - 1, d)
  const todayNorm = startOfDay(today)
  target.setHours(0, 0, 0, 0)
  return Math.ceil((target.getTime() - todayNorm.getTime()) / (1000 * 60 * 60 * 24))
}

/** @returns {string | null} 다음 상령일 YYYY-MM-DD (KST 기준일, SSOT) */
export function resolveCustomerNextAgeDate(row, today = currentInsuranceDate()) {
  return resolveCustomerInsuranceMetrics(row, today).maturityYmd
}

export function resolveCustomerInsuranceMetrics(row, today = currentInsuranceDate()) {
  let computed = calculateInsuranceAgeFromRrn(row?.ssn ?? '', today)
  if (!computed && row?.birth_date) {
    const raw = row.birth_date
    const birthDate = raw instanceof Date ? raw : new Date(String(raw).slice(0, 10) + 'T00:00:00')
    if (!Number.isNaN(birthDate.getTime())) {
      computed = { ...calculateInsuranceAgeFromBirthDate(birthDate, today), birthDate }
    }
  }
  if (computed) {
    return {
      insuranceAge: computed.insuranceAge,
      maturityYmd: formatLocalYmd(computed.maturityDate),
      birthDateYmd: formatLocalYmd(computed.birthDate),
    }
  }

  const insRaw = row?.insurance_age
  const insuranceAge =
    insRaw != null && Number.isFinite(Number(insRaw)) ? Number(insRaw) : null
  let maturityYmd = null
  const nextRaw = row?.next_age_date
  if (nextRaw) {
    const d = nextRaw instanceof Date ? nextRaw : new Date(nextRaw)
    if (!Number.isNaN(d.getTime())) {
      const todayNorm = startOfDay(today)
      let year = todayNorm.getFullYear()
      let next = new Date(year, d.getMonth(), d.getDate())
      while (next < todayNorm) next = new Date(++year, d.getMonth(), d.getDate())
      maturityYmd = formatLocalYmd(next)
    }
  }

  let birthDateYmd = null
  if (row?.birth_date) {
    const d = row.birth_date instanceof Date ? row.birth_date : new Date(row.birth_date)
    if (!Number.isNaN(d.getTime())) {
      birthDateYmd = formatLocalYmd(d)
    }
  }

  return { insuranceAge, maturityYmd, birthDateYmd }
}

export { normalizeCustomerGender, inferGenderFromResidentNumberDigits } from './customerGenderNormalize.js'

export function formatGenderLabel(gender) {
  if (gender === 'male') {
    return '남자'
  }
  if (gender === 'female') {
    return '여자'
  }
  return '-'
}
