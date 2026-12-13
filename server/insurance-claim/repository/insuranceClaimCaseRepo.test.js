import assert from 'node:assert/strict'
import test from 'node:test'
import { updateCaseDraft } from './insuranceClaimCaseRepo.js'

const OPEN_SCOPE = { clause: '(TRUE)', params: [] }

function generatedCasePool({ faxStatus = 'not_ready' } = {}) {
  let row = { id: 1, ga_id: 3, customer_id: 2, status: 'generated', common_data: {}, attachments: [] }
  const updates = []
  const pool = { query: async (sql, params) => {
    if (sql.startsWith('UPDATE')) {
      updates.push({ sql, params })
      row = { ...row, common_data: JSON.parse(params[2]), attachments: JSON.parse(params[3]) }
      return { rows: [row] }
    }
    if (sql.includes('FROM insurance_claim_cases k')) return { rows: [row] }
    return { rows: [{ id: 17, status: 'generated', fax_status: faxStatus }] }
  } }
  return { pool, updates }
}

test('PDF generation alone leaves the same case editable', async () => {
  const { pool, updates } = generatedCasePool()
  const updated = await updateCaseDraft(pool, 3, 1, { commonData: { insured: { name: 'QA' } } }, OPEN_SCOPE)
  assert.equal(updated.id, 1)
  assert.equal(updated.status, 'generated')
  assert.equal(updated.editable, true)
  assert.equal(updated.commonData.insured.name, 'QA')
  assert.match(updates[0].sql, /locked.fax_status = 'sent'/)
})

test('a submitted request protects the existing case and its attachments', async () => {
  const { pool, updates } = generatedCasePool({ faxStatus: 'sent' })
  await assert.rejects(() => updateCaseDraft(pool, 3, 1, { attachments: [] }, OPEN_SCOPE), {
    code: 'CLAIM_CASE_LOCKED',
  })
  assert.equal(updates.length, 0)
})
