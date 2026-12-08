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

test('contacts SQL uses phone_number not phone1', async () => {
  let contactsSql = ''
  const pool = {
    query: async (sql) => {
      if (sql.includes('insurance_companies')) {
        return { rows: [{ fax_number: null, company_name: '테스트생명' }] }
      }
      if (sql.includes('insurance_general_request')) return { rows: [] }
      if (sql.includes('insurance_contacts')) {
        contactsSql = sql
        return { rows: [] }
      }
      return { rows: [] }
    },
  }
  await buildClaimFaxPrepPayload(pool, 1, 'u1', {
    insuranceCompanyId: 3,
    insuranceCompanyName: '테스트생명',
    faxStatus: 'not_ready',
  })
  assert.match(contactsSql, /phone_number/)
  assert.doesNotMatch(contactsSql, /phone1/)
})

test('rejected contacts query still returns guidance when no admin fax', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('insurance_companies')) {
        return { rows: [{ fax_number: null, company_name: '테스트생명' }] }
      }
      if (sql.includes('insurance_general_request')) return { rows: [] }
      if (sql.includes('insurance_contacts')) {
        const err = new Error('db')
        err.code = '42703'
        throw err
      }
      return { rows: [] }
    },
  }
  const payload = await buildClaimFaxPrepPayload(pool, 1, 'u1', {
    insuranceCompanyId: 3,
    insuranceCompanyName: '테스트생명',
    faxStatus: 'not_ready',
  })
  assert.equal(payload.adminFaxNumber, null)
  assert.equal(payload.guidance, '보험회사 고객센터에 전화하여 보험금 청구용 팩스번호를 안내받아 주세요.')
  assert.deepEqual(payload.contactPhones, [])
})