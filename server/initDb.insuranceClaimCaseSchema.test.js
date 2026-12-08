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
  assert.match(fnBody, /'downloaded'/)
  assert.match(fnBody, /'cancelled'/)
  assert.doesNotMatch(fnBody, /DROP TABLE insurance_claim_requests/)
})