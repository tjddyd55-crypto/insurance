import assert from 'node:assert/strict'
import test from 'node:test'
import { updateCaseDraft } from './insuranceClaimCaseRepo.js'

const OPEN_SCOPE = { clause: '(TRUE)', params: [] }

test('updateCaseDraft rejects generated case with CLAIM_CASE_LOCKED', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('FROM insurance_claim_cases k')) {
        return {
          rows: [{
            id: 1,
            ga_id: 3,
            customer_id: 2,
            entry_type: 'new',
            status: 'generated',
            common_data: {},
            attachments: [],
            created_at: new Date(),
            updated_at: new Date(),
          }],
        }
      }
      if (sql.includes('insurance_claim_requests')) {
        return { rows: [] }
      }
      return { rows: [] }
    },
  }
  await assert.rejects(
    () => updateCaseDraft(pool, 3, 1, { commonData: { insured: { name: 'x' } } }, OPEN_SCOPE),
    { code: 'CLAIM_CASE_LOCKED' },
  )
})