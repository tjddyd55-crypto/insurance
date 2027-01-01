import { test } from 'node:test'
import assert from 'node:assert/strict'
import { updateCaseDraft } from './repository/insuranceClaimCaseRepo.js'
import { loadOwnedCustomerAppFile } from './claimAttachedSource.js'

test('ordinary and transferred draft updates bind all JSON values and preserve original file references', async () => {
  const files = [{ id: 'parent', customerFileId: 90, customerClaimRequestId: 9, rotation: 90 }, { id: 'camera' }]
  const current = { editable: true, commonData: {}, attachments: files }
  for (const transfer of [undefined, { target: 2, expected: 1, actor: 'agent' }]) {
    let checked = false
    const pool = { async query(sql, params) {
      assert.match(sql, /common_data = CAST\(\$3 AS jsonb\)/)
      assert.deepEqual(JSON.parse(params[3]), files)
      assert.equal(sql.includes('customer_id = $7'), !!transfer)
      if (transfer) {
        assert.deepEqual(params.slice(6), [2, 1, 'agent'])
        assert.match(sql, /k.customer_id = \$8/)
        assert.match(sql, /NOT EXISTS/)
      }
      checked = true
      return { rows: [] }
    } }
    await assert.rejects(updateCaseDraft(pool, 10, 19, { transfer }, { clause: 'true', params: [] }, current),
      { code: 'CLAIM_CASE_LOCKED' })
    assert.ok(checked)
  }
})

test('new import only queries insured while linked attachment permits original request within owner and GA', async () => {
  const pool = { async query(sql, params) {
    assert.match(sql, /c.ga_id = \$3/)
    assert.match(sql, /COALESCE\(c.owner_user_id, c.user_id\) = \$4/)
    assert.match(sql, /f.request_id = \$5/)
    assert.deepEqual(params.slice(0, 4), [90, 2, 10, 'agent'])
    return { rows: params[4] === 9 ? [{ customer_id: 1 }] : [] }
  } }
  assert.equal(await loadOwnedCustomerAppFile(pool, 10, 'agent', 2, 90), null)
  assert.equal((await loadOwnedCustomerAppFile(pool, 10, 'agent', 2, 90, 9)).customer_id, 1)
})
