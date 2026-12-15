import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildCustomerNextAgeDateOccurrencesInRangeLateralSql,
  buildCustomerNextAgeDateSql,
} from './customerNextAgeDateSql.js'
import { buildGenericCustomerSemanticFilterSql } from '../ai-assistant/query-engine/genericCustomerQueryEngine.js'

test('buildCustomerNextAgeDateSql includes today parameter and maturity candidate core', () => {
  const sql = buildCustomerNextAgeDateSql('c', '$5::date')
  assert.match(sql, /MIN\(candidate\)/)
  assert.match(sql, /candidate >= \$5::date/)
  assert.match(sql, /interval '6 months'/)
  assert.match(sql, /regexp_replace\(COALESCE\(c\.ssn/)
})

test('buildCustomerNextAgeDateOccurrencesInRangeLateralSql spans from-1..to+1 years', () => {
  const lateral = buildCustomerNextAgeDateOccurrencesInRangeLateralSql('c', '$3::date', '$4::date')
  assert.match(lateral, /sangnyeong_occ/)
  assert.match(lateral, /candidate >= \$3::date/)
  assert.match(lateral, /candidate <= \$4::date/)
  assert.match(lateral, /EXTRACT\(YEAR FROM \$3::date\)::int - 1/)
  assert.match(lateral, /EXTRACT\(YEAR FROM \$4::date\)::int \+ 1/)
})

test('AI generic engine nextAgeDate filter uses SSOT SQL not raw column compare', () => {
  const built = buildGenericCustomerSemanticFilterSql(
    [{ field: 'customer.nextAgeDate', operator: 'BETWEEN', value: '2026-01-01', valueTo: '2026-01-31' }],
    { userPlaceholder: '$1', gaPlaceholder: '$2', paramStart: 3 },
  )
  const sql = built.whereFragments.join(' ')
  assert.match(sql, /MIN\(candidate\)/)
  assert.doesNotMatch(sql, /c\.next_age_date\s*(>=|<=|>|<)/)
  assert.match(sql, /Asia\/Seoul/)
})