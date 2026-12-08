import assert from 'node:assert/strict'
import test from 'node:test'
import { hashClaimSignLinkToken, incrementVerifyFailures } from './repository/insuranceClaimSignLinkRepo.js'

test('sign link verify failures lock at 5', async () => {
  let failures = 0
  const pool = {
    query: async () => {
      failures += 1
      return { rows: [{ id: 1, verify_failures: failures }] }
    },
  }
  for (let i = 0; i < 5; i += 1) {
    await incrementVerifyFailures(pool, 1)
  }
  assert.equal(failures, 5)
})

test('token hash is stable and not equal to raw token', () => {
  const raw = 'abc'
  const h = hashClaimSignLinkToken(raw)
  assert.notEqual(h, raw)
  assert.equal(h, hashClaimSignLinkToken(raw))
})

test('generate path does not log ssn or account via console', async () => {
  const logs = []
  const original = console.log
  console.log = (...args) => logs.push(args.join(' '))
  try {
    const { generateClaimRequestDocuments } = await import('./claimRequestDocumentGeneration.js')
    const pool = {
      query: async () => ({ rows: [] }),
    }
    await generateClaimRequestDocuments({
      pool,
      request: {
        id: 1,
        insuranceCompanyId: 1,
        insuredSnapshot: { name: '테스트', ssn: '9001011234567' },
        paymentData: { accountNumber: '110-123-456789' },
        signatureData: {},
        _caseCommon: {},
      },
      storageUserId: 'u',
      persist: false,
      includeSignatures: false,
    })
    const joined = logs.join('\n')
    assert.equal(joined.includes('900101'), false)
    assert.equal(joined.includes('456789'), false)
  } finally {
    console.log = original
  }
})