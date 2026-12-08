/** Read-time next maturity date, without rewriting historical customer rows.
 * Identifiers are internal compiler constants; never pass user text here.
 * Preserve the shared JS birthday + 6 months overflow convention.
 */
export function buildCustomerNextAgeDateSql(alias = 'c', today = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date") {
  const birth = `${alias}.birth_date`
  const stored = `${alias}.next_age_date`
  return `(SELECT MIN(candidate)::date FROM (
    SELECT CASE WHEN ${birth} IS NOT NULL THEN
      (date_trunc('month', birthday) + interval '6 months'
        + (EXTRACT(DAY FROM birthday)::int - 1) * interval '1 day')::date
    ELSE anniversary END AS candidate
    FROM generate_series(EXTRACT(YEAR FROM ${today})::int - 1,
                         EXTRACT(YEAR FROM ${today})::int + 1) AS years(y)
    CROSS JOIN LATERAL (SELECT
      (make_date(y, EXTRACT(MONTH FROM ${birth})::int, 1)
        + (EXTRACT(DAY FROM ${birth})::int - 1))::date AS birthday,
      (make_date(y, EXTRACT(MONTH FROM ${stored})::int, 1)
        + (EXTRACT(DAY FROM ${stored})::int - 1))::date AS anniversary
    ) AS dates
  ) AS maturity_dates WHERE candidate >= ${today})`
}
