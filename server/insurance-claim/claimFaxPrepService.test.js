import assert from 'node:assert/strict'
import test from 'node:test'
import { buildClaimFaxPrepPayload } from './claimFaxPrepService.js'

test('buildClaimFaxPrepPayload never sets fax_status sent', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('insurance_companies')) {
        return { rows: [{ fax_number: ' 0212345678 ' }] }
      }
      if (sql.includes('insurance_general_request')) return { rows: [] }
      if (sql.includes('insurance_contacts')) return { rows: [] }
      return { rows: [] }
    },
  }
  const payload = await buildClaimFaxPrepPayload(pool, 1, 'u1', {
    insuranceCompanyId: 3,
    insuranceCompanyName: '테스트생명',
    faxStatus: 'not_ready',
  })
  assert.equal(payload.adminFaxNumber, '0212345678')
  assert.notEqual(payload.faxStatus, 'sent')
  assert.equal(payload.source, 'admin')
})