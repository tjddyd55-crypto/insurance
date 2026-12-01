import { getKstDateString } from '../../shared/dateTimeKst.js'
import { resolveBirthdayAnniversaryPeriodRange } from '../../shared/customerBirthdayAnniversary.js'

function monthOnlyPeriod(token, todayYmd) {
  const t = String(token ?? '').trim().toUpperCase()
  const today = todayYmd ?? getKstDateString()
  const m = Number(today.slice(5, 7))
  if (t === 'THIS_MONTH') {
    return m
  }
  if (t === 'NEXT_MONTH') {
    return m === 12 ? 1 : m + 1
  }
  return null
}

/**
 * @param {{ operator: string, value: unknown }} filter
 * @param {{ birthDateColumn?: string, todayYmd?: string, paramStart: number }} opts
 */
export function buildCustomerBirthdayAnniversarySql(filter, opts) {
  const op = String(filter.operator ?? '').toUpperCase()
  if (op !== 'PERIOD') {
    throw Object.assign(new Error('birthday anniversary supports PERIOD only'), {
      code: 'BIRTHDAY_ANNIVERSARY_OPERATOR',
    })
  }
  const token = String(filter.value ?? '').trim().toUpperCase()
  const todayYmd = opts.todayYmd ?? getKstDateString()
  const col = opts.birthDateColumn ?? 'c.birth_date'
  const params = []
  let nextIdx = opts.paramStart

  const ph = () => {
    const p = `$${nextIdx}`
    nextIdx += 1
    return p
  }

  const targetMonth = monthOnlyPeriod(token, todayYmd)
  if (targetMonth != null) {
    const monthPh = ph()
    params.push(targetMonth)
    return {
      fragment: `${col} IS NOT NULL AND EXTRACT(MONTH FROM ${col})::int = ${monthPh}::int`,
      params,
      nextIdx,
    }
  }

  const range = resolveBirthdayAnniversaryPeriodRange(token, todayYmd)
  if (!range) {
    throw Object.assign(new Error(`unknown birthday anniversary period: ${token}`), {
      code: 'BIRTHDAY_ANNIVERSARY_PERIOD',
    })
  }

  const fromPh = ph()
  const toPh = ph()
  params.push(range.from, range.to)

  const fromYear = Number(range.from.slice(0, 4))
  const toYear = Number(range.to.slice(0, 4))
  const yearParts = []
  for (let year = fromYear; year <= toYear; year += 1) {
    const yearPh = ph()
    params.push(year)
    yearParts.push(`(
      ${col} IS NOT NULL
      AND (
        CASE
          WHEN EXTRACT(MONTH FROM ${col})::int = 2 AND EXTRACT(DAY FROM ${col})::int = 29 THEN
            CASE
              WHEN (${yearPh}::int % 4 = 0 AND (${yearPh}::int % 100 <> 0 OR ${yearPh}::int % 400 = 0))
              THEN make_date(${yearPh}::int, 2, 29)
              ELSE NULL
            END
          ELSE make_date(${yearPh}::int, EXTRACT(MONTH FROM ${col})::int, EXTRACT(DAY FROM ${col})::int)
        END
      ) BETWEEN ${fromPh}::date AND ${toPh}::date
    )`)
  }

  return {
    fragment: `(${yearParts.join(' OR ')})`,
    params,
    nextIdx,
  }
}