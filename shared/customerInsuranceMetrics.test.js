import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateInsuranceAgeFromBirthDate,
  calculateInsuranceAgeFromRrn,
  formatLocalYmd,
  getSangnyeongDday,
  kstTodayCalendarDate,
  parseBirthDateFromRrn,
  resolveCustomerInsuranceMetrics,
  resolveCustomerNextAgeDate,
} from './customerInsuranceMetrics.js'

const local = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

test('stored next_age_date in the past rolls forward on fallback path', () => {
  const row = { ssn: '', birth_date: null, insurance_age: 40, next_age_date: '2020-07-15' }
  const today = local('2026-03-01')
  const metrics = resolveCustomerInsuranceMetrics(row, today)
  assert.equal(metrics.maturityYmd, '2026-07-15')
})

test('D-day zero: today equals next maturity is upcoming (included in sangnyeong window)', () => {
  const birth = local('1986-01-15')
  const today = local('2026-07-15')
  const { maturityDate } = calculateInsuranceAgeFromBirthDate(birth, today)
  assert.equal(formatLocalYmd(maturityDate), '2026-07-15')
  assert.equal(getSangnyeongDday('2026-07-15', today), 0)
})

test('upcoming maturity after today', () => {
  const birth = local('1986-01-15')
  const today = local('2026-07-14')
  const { maturityDate } = calculateInsuranceAgeFromBirthDate(birth, today)
  assert.equal(formatLocalYmd(maturityDate), '2026-07-15')
  assert.equal(getSangnyeongDday(formatLocalYmd(maturityDate), today), 1)
})

test('July birthday: maturity in January next calendar year near year boundary', () => {
  const birth = local('1986-07-08')
  const today = local('2026-12-08')
  const { maturityDate } = calculateInsuranceAgeFromBirthDate(birth, today)
  assert.equal(formatLocalYmd(maturityDate), '2027-01-08')
})

test('month-end births use JS overflow (08-31, 07-31, 12-31)', () => {
  const cases = [
    ['1986-08-31', '2026-12-31', '2027-03-03'],
    ['1986-07-31', '2026-01-15', '2026-01-31'],
    ['1986-12-31', '2026-06-01', '2026-07-01'],
  ]
  for (const [birthYmd, todayYmd, expected] of cases) {
    const { maturityDate } = calculateInsuranceAgeFromBirthDate(local(birthYmd), local(todayYmd))
    assert.equal(formatLocalYmd(maturityDate), expected, `${birthYmd} on ${todayYmd}`)
  }
})

test('leap year 02-29 birth in leap and non-leap target years', () => {
  const birth = local('2000-02-29')
  assert.equal(
    formatLocalYmd(calculateInsuranceAgeFromBirthDate(birth, local('2027-02-28')).maturityDate),
    '2027-09-01',
  )
  assert.equal(
    formatLocalYmd(calculateInsuranceAgeFromBirthDate(birth, local('2028-02-29')).maturityDate),
    '2028-08-29',
  )
})

test('birth_date only when ssn missing', () => {
  const row = { ssn: '', birth_date: '1986-10-15', next_age_date: null }
  const today = local('2026-04-15')
  const metrics = resolveCustomerInsuranceMetrics(row, today)
  assert.equal(metrics.maturityYmd, '2026-04-15')
  assert.ok(metrics.insuranceAge != null)
})

test('invalid rrn date and invalid birth_date are null-safe', () => {
  assert.equal(parseBirthDateFromRrn('9902311'), null)
  const row = { ssn: '9902311', birth_date: 'not-a-date', next_age_date: null, insurance_age: null }
  const metrics = resolveCustomerInsuranceMetrics(row, local('2026-01-01'))
  assert.equal(metrics.maturityYmd, null)
  assert.equal(metrics.insuranceAge, null)
})

test('KST calendar rolls at UTC afternoon boundary', () => {
  const eveningUtc = new Date('2026-12-08T15:30:00.000Z')
  const afternoonUtc = new Date('2026-12-08T14:00:00.000Z')
  assert.equal(formatLocalYmd(kstTodayCalendarDate(eveningUtc)), '2026-12-09')
  assert.equal(formatLocalYmd(kstTodayCalendarDate(afternoonUtc)), '2026-12-08')
})

test('rrn priority over birth_date mismatch', () => {
  const row = { ssn: '0002293', birth_date: '1986-10-15', next_age_date: '2027-09-01' }
  const today = local('2028-02-29')
  assert.equal(resolveCustomerNextAgeDate(row, today), '2028-08-29')
})

test('calculateInsuranceAgeFromRrn matches birth_date path for valid rrn', () => {
  const rrn = '8601151'
  const today = local('2026-12-08')
  const fromRrn = calculateInsuranceAgeFromRrn(rrn, today)
  const fromBirth = calculateInsuranceAgeFromBirthDate(parseBirthDateFromRrn(rrn), today)
  assert.equal(fromRrn.insuranceAge, fromBirth.insuranceAge)
  assert.equal(formatLocalYmd(fromRrn.maturityDate), formatLocalYmd(fromBirth.maturityDate))
})