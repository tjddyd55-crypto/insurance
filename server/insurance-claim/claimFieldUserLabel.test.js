import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeClaimFieldKeyForLabel, resolveClaimFieldUserLabel } from './claimFieldUserLabel.js'

test('resolveClaimFieldUserLabel: 한글 label 그대로', () => {
  assert.equal(resolveClaimFieldUserLabel('claim_accident_place', '사고 발생 장소'), '사고 발생 장소')
})

test('resolveClaimFieldUserLabel: field_key 패턴', () => {
  assert.equal(resolveClaimFieldUserLabel('claim_accident_place', 'claim_accident_place'), '사고장소')
  assert.equal(resolveClaimFieldUserLabel('consent_p2_insured_name', 'consent_p2_insured_name'), '피보험자 이름')
  assert.equal(resolveClaimFieldUserLabel('payment_account_number', ''), '계좌번호')
  assert.equal(resolveClaimFieldUserLabel('unknown_xyz', ''), '입력 항목')
})

test('normalizeClaimFieldKeyForLabel strips consent prefix and suffix index', () => {
  assert.equal(normalizeClaimFieldKeyForLabel('consent_p3_claim_description_2'), 'claim_description')
})