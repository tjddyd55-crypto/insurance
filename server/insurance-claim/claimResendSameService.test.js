import assert from 'node:assert/strict'
import test from 'node:test'
import { createResendSameCaseAndRequest } from './claimResendSameService.js'

test('createResendSameCaseAndRequest rejects non-generated source', async () => {
  const result = await createResendSameCaseAndRequest({
    pool: {},
    gaId: 1,
    scope: { clause: 'TRUE', params: [] },
    caseScope: { clause: 'TRUE', params: [] },
    sourceCase: { id: 1, customerId: 2, commonData: {}, attachments: [] },
    sourceRequest: { id: 9, status: 'draft', generatedDocumentMetadata: {} },
    userId: 'u',
    createdBy: 'u',
  })
  assert.equal(result.ok, false)
})