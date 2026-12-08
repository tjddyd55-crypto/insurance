import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const INIT_DB_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'initDb.js')

const STATUS_CHECK_ADD_RE =
  /ADD CONSTRAINT insurance_claim_requests_status_check[\s\S]*?CHECK \(status IN \(([\s\S]*?)\)\)/g

const LEGACY_NARROW_STATUS_LIST =
  /CHECK \(status IN \('draft', 'generated', 'downloaded', 'fax_ready', 'fax_sent', 'failed', 'cancelled'\)\)/

test('initDb: insurance_claim_requests_status_check never uses legacy narrow status list', () => {
  const source = fs.readFileSync(INIT_DB_PATH, 'utf8')
  assert.doesNotMatch(
    source,
    LEGACY_NARROW_STATUS_LIST,
    'legacy status CHECK without signature_pending/ready must not exist',
  )
})

test('initDb: every insurance_claim_requests_status_check ADD includes signature_pending and ready', () => {
  const source = fs.readFileSync(INIT_DB_PATH, 'utf8')

  assert.match(
    source,
    /const INSURANCE_CLAIM_REQUEST_STATUSES = \[[\s\S]*?'signature_pending'[\s\S]*?'ready'/,
    'SSOT status array must include signature_pending and ready',
  )

  const fnStart = source.indexOf('export async function ensureInsuranceClaimCompanySchema')
  assert.ok(fnStart >= 0)
  const fnBody = source.slice(fnStart, fnStart + 15000)
  assert.match(
    fnBody,
    /INSURANCE_CLAIM_REQUEST_STATUSES\.map\([\s\S]*?insurance_claim_requests_status_check/,
    'status CHECK must be built from INSURANCE_CLAIM_REQUEST_STATUSES',
  )

  const literalAdds = [...source.matchAll(STATUS_CHECK_ADD_RE)]
  for (const [, listBody] of literalAdds) {
    if (!listBody.includes("'")) {
      continue
    }
    assert.match(listBody, /'signature_pending'/, 'literal status IN list must include signature_pending')
    assert.match(listBody, /'ready'/, 'literal status IN list must include ready')
  }
})