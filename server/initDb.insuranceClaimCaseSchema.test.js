import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const INIT_DB_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'initDb.js')

test('ensureInsuranceClaimCompanySchema includes case tables and request extensions', () => {
  const source = fs.readFileSync(INIT_DB_PATH, 'utf8')
  assert.match(source, /CREATE TABLE IF NOT EXISTS insurance_claim_cases/)
  assert.match(source, /insurance_claim_sign_links/)
  assert.match(source, /ADD COLUMN IF NOT EXISTS case_id/)
  assert.match(source, /company_overrides JSONB/)
  assert.match(source, /fax_status TEXT NOT NULL DEFAULT 'not_ready'/)
  assert.match(source, /signature_pending/)
  assert.match(source, /insurance_claim_cases_customer_app_request_uk/)
})

test('ensureInsuranceClaimCompanySchema block includes status superset for requests', () => {
  const source = fs.readFileSync(INIT_DB_PATH, 'utf8')
  const fnStart = source.indexOf('export async function ensureInsuranceClaimCompanySchema')
  assert.ok(fnStart >= 0)
  const fnBody = source.slice(fnStart, fnStart + 12000)
  // 상태 목록은 함수 바로 위 INSURANCE_CLAIM_REQUEST_STATUSES 상수로 관리되고 함수 안에서 CHECK 로 사용된다.
  const listStart = source.indexOf('const INSURANCE_CLAIM_REQUEST_STATUSES = [')
  assert.ok(listStart >= 0 && listStart < fnStart)
  const statusList = source.slice(listStart, source.indexOf(']', listStart) + 1)
  assert.match(statusList, /'downloaded'/)
  assert.match(statusList, /'cancelled'/)
  assert.match(source.slice(fnStart), /INSURANCE_CLAIM_REQUEST_STATUSES\.map/)
  assert.doesNotMatch(fnBody, /DROP TABLE insurance_claim_requests/)
})