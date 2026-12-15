/** Read-time next maturity date, without rewriting historical customer rows.
 * Identifiers are internal compiler constants; never pass user text here.
 * Preserve shared JS birthday + 6 months overflow, resident-number priority,
 * and Korean calendar dates, including D-day zero for automation.
 */

/**
 * @param {string} alias
 * @param {string} yearLoSql SQL expression (integer year)
 * @param {string} yearHiSql SQL expression (integer year)
 */
function buildMaturityCandidatesInnerSql(alias, yearLoSql, yearHiSql) {
  const stored = `${alias}.next_age_date`
  return `SELECT CASE WHEN source.birth IS NOT NULL THEN
      (date_trunc('month', birthday) + interval '6 months'
        + (EXTRACT(DAY FROM birthday)::int - 1) * interval '1 day')::date
    ELSE anniversary END AS candidate
    FROM (SELECT regexp_replace(COALESCE(${alias}.ssn, ''), '[^0-9]', '', 'g') AS digits) raw
    CROSS JOIN LATERAL (SELECT CASE WHEN digits ~ '^[0-9]{6}[1-8]' THEN
      (make_date((CASE WHEN substring(digits, 7, 1) IN ('1','2','5','6') THEN 1900 ELSE 2000 END)
        + substring(digits, 1, 2)::int, 1, 1)
        + (substring(digits, 3, 2)::int - 1) * interval '1 month'
        + (substring(digits, 5, 2)::int - 1) * interval '1 day')::date
      END AS parsed_birth) parsed
    CROSS JOIN LATERAL (SELECT COALESCE(
      CASE WHEN to_char(parsed_birth, 'YYMMDD') = left(digits, 6) THEN parsed_birth END,
      ${alias}.birth_date) AS birth) source
    CROSS JOIN generate_series(${yearLoSql}, ${yearHiSql}) AS years(y)
    CROSS JOIN LATERAL (SELECT
      (make_date(y, EXTRACT(MONTH FROM source.birth)::int, 1)
        + (EXTRACT(DAY FROM source.birth)::int - 1))::date AS birthday,
      (make_date(y, EXTRACT(MONTH FROM ${stored})::int, 1)
        + (EXTRACT(DAY FROM ${stored})::int - 1))::date AS anniversary
    ) AS dates`
}

export function buildCustomerNextAgeDateSql(alias = 'c', today = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date") {
  const inner = buildMaturityCandidatesInnerSql(
    alias,
    `EXTRACT(YEAR FROM ${today})::int - 1`,
    `EXTRACT(YEAR FROM ${today})::int + 1`,
  )
  return `(SELECT MIN(candidate)::date FROM (${inner}) AS maturity_dates WHERE candidate IS NOT NULL AND candidate >= ${today})`
}

/**
 * 상령일이 [fromBound, toBound] 안에 떨어지는 고객·발생일 (달력·과거 구간 포함).
 * @param {string} alias
 * @param {string} fromBound SQL date placeholder, e.g. '$3::date'
 * @param {string} toBound SQL date placeholder, e.g. '$4::date'
 */
export function buildCustomerNextAgeDateOccurrencesInRangeLateralSql(
  alias = 'c',
  fromBound = '$3::date',
  toBound = '$4::date',
) {
  const inner = buildMaturityCandidatesInnerSql(
    alias,
    `EXTRACT(YEAR FROM ${fromBound})::int - 1`,
    `EXTRACT(YEAR FROM ${toBound})::int + 1`,
  )
  return `INNER JOIN LATERAL (
    SELECT candidate::date AS event_date
    FROM (${inner}) AS maturity_dates
    WHERE candidate IS NOT NULL
      AND candidate >= ${fromBound}
      AND candidate <= ${toBound}
  ) sangnyeong_occ ON true`
}