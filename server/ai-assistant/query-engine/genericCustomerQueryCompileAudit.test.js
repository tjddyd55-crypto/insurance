import test from 'node:test'
import assert from 'node:assert/strict'
import { auditGenericCustomerQueryCompileCoverage } from './genericCustomerQueryCompileAudit.js'
import { buildGenericCustomerSemanticFilterSql } from './genericCustomerQueryEngine.js'

test('compile coverage accounts for every field and explicitly audits the medical restriction', () => {
  const audit = auditGenericCustomerQueryCompileCoverage()
  assert.deepEqual(audit.failures, [])
  assert.deepEqual(audit.policyBlocked, ['customer.medicalHistoryRecord'])
  assert.equal(audit.compiledFieldCount + 1, audit.genericCustomerFieldCount)
})

test('both vehicle presence operators use owner, GA and legacy fields', () => {
  for (const operator of ['IS_EMPTY', 'IS_NOT_EMPTY']) {
    const result = buildGenericCustomerSemanticFilterSql([{ field: 'customer.vehicleProfile', operator, value: null }], {
      userPlaceholder: '$2', gaPlaceholder: '$3', paramStart: 4,
    })
    const sql = result.whereFragments.join(' ')
    assert.match(sql, /gc_car_vp.user_id = \$2/)
    assert.match(sql, /gc_car_vp.ga_id = \$3/)
    assert.match(sql, /c.car_number/)
    assert.equal(sql.startsWith('NOT '), operator === 'IS_EMPTY')
  }
})
