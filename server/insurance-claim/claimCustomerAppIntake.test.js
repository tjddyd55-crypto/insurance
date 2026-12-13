import assert from 'node:assert/strict'
import { test } from 'node:test'
import express from 'express'
import { registerInsuranceClaimCaseRoutes } from './registerInsuranceClaimCaseRoutes.js'

test('customer-app intake seeds the owned request attachments once and rejects unavailable sources', async () => {
  const sources = [
    { id: 11, request_id: 75, storage_key: 'test/11', file_name: 'receipt.jpg', content_type: 'image/jpeg', file_size: 10 },
    { id: 12, request_id: 75, storage_key: 'test/12', file_name: 'report.pdf', content_type: 'application/pdf', file_size: 20 },
  ]
  let record
  let inserts = 0
  const pool = { async query(sql, params) {
    if (sql.trimStart().startsWith('SELECT 1 FROM customers')) return { rows: [{}], rowCount: 1 }
    if (sql.includes('SELECT id, name, ssn')) {
      return { rows: [{ id: params[0], name: '합성 고객', ssn: '0000000000000', phone: '01000000000' }] }
    }
    if (sql.includes('SELECT r.id, r.title, r.memo, r.customer_id')) {
      return { rows: [75, 76].includes(params[0]) && params[1] === 42 && params[2] === 9 && params[3] === 'test-owner'
        ? [{ id: params[0], customer_id: 42, memo: '영수증 확인 요청' }] : [] }
    }
    if (sql.includes('SELECT f.id, f.request_id, f.storage_key')) {
      assert.deepEqual(params.slice(1), [42, 9, 'test-owner'])
      assert.match(sql, /r\.customer_id = f\.customer_id/)
      return { rows: params[0] === 75 ? sources : [{ ...sources[0], storage_key: null }] }
    }
    if (sql.includes('k.updated_at = k.created_at')) {
      assert.match(sql, /k\.attachments = '\[\]'::jsonb/)
      if (record.updated_at === record.created_at && !record.attachments.length) {
        record.attachments = JSON.parse(params.at(-1))
        record.updated_at = '2026-12-13T12:01:00Z'
      }
      return { rows: [] }
    }
    if (sql.includes('INSERT INTO insurance_claim_cases')) {
      inserts++
      record = {
        id: 201, ga_id: params[0], customer_id: params[1], created_by: params[2],
        entry_type: params[3], customer_claim_request_id: params[6], status: 'draft',
        common_data: JSON.parse(params[7]), attachments: JSON.parse(params[8]),
      }
      return { rows: [record] }
    }
    if (sql.includes('FROM insurance_claim_cases k')) {
      if (sql.includes("k.entry_type = 'customer_app'") && params[1] !== record?.customer_claim_request_id) return { rows: [] }
      return { rows: record ? [record] : [] }
    }
    if (sql.includes('FROM insurance_claim_requests r')) return { rows: [] }
    throw new Error('Unexpected query')
  } }
  const app = express()
  app.use(express.json())
  registerInsuranceClaimCaseRoutes(app, {
    pool,
    claimRequestMw: [(req, _res, next) => {
      req.insuranceClaimGaId = Number(req.get('X-Test-GA') || 9)
      req.user = { id: 'test-owner', role: 'USER', gaId: req.insuranceClaimGaId, customerAccess: 'own' }
      next()
    }],
    resolveClaimActorUserId: () => 'test-owner',
    handleDbError: (error, _req, res) => res.status(500).json({ message: error.message }),
  })
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener))
  })
  const submit = (customerId, customerClaimRequestId, gaId = 9) =>
    fetch(`http://127.0.0.1:${server.address().port}/insurance-claim/cases`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-GA': String(gaId) },
      body: JSON.stringify({ entryType: 'customer_app', customerId, customerClaimRequestId }),
    })

  try {
    const first = await submit(42, 75)
    const { case: created } = await first.json()
    assert.equal(first.status, 201)
    assert.equal(created.commonData.claimData.claimType, 'disease')
    assert.equal(created.commonData.claimData.claimDescription, '영수증 확인 요청')
    assert.deepEqual(created.attachments.map(file => file.customerFileId), [11, 12])
    assert.ok(created.attachments.every(file => file.customerClaimRequestId === 75 && !file.storageKey))
    record.attachments = record.attachments.slice(1)
    const reopen = await submit(42, 75)
    assert.equal(reopen.status, 200)
    assert.deepEqual((await reopen.json()).case.attachments.map(file => file.customerFileId), [12])
    assert.equal((await submit(44, 75)).status, 404)
    assert.equal((await submit(42, 75, 10)).status, 404)
    const broken = await submit(42, 76)
    assert.equal(broken.status, 422)
    assert.match((await broken.json()).message, /receipt\.jpg/)
    record.common_data.claimData = {}
    record.attachments = []
    record.created_at = record.updated_at = '2026-12-13T12:00:00Z'
    const legacy = await submit(42, 75)
    assert.deepEqual((await legacy.json()).case.attachments.map(file => file.customerFileId), [11, 12])
    record.attachments = []
    const intentionallyEmpty = await submit(42, 75)
    assert.deepEqual((await intentionallyEmpty.json()).case.attachments, [])
    assert.equal(inserts, 1)
    assert.equal(sources.length, 2)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})
