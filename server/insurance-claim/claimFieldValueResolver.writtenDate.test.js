import assert from 'node:assert/strict'
import test from 'node:test'
import { resolvePlacementStampText } from '../pdf-engine/renderer/resolvePlacementStampText.js'
import { resolveInsuranceClaimFieldValues } from './claimFieldValueResolver.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'

const baseInput = {
  insuredSnapshot: { name: '테스트' },
  contractorSameAsInsured: true,
  claimData: { claimType: 'disease' },
}

function findField(fields, fieldKey) {
  const hit = fields.find((f) => f.fieldKey === fieldKey)
  assert.ok(hit, `field ${fieldKey} not found`)
  return hit
}

test('청구서 claim_written_date — 명시 값 없으면 KST 오늘(YYYY-MM-DD)', () => {
  const now = new Date('2026-12-27T15:30:00.000Z')
  const values = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'claim_written_date', fieldType: 'text' }],
    baseInput,
    { now },
  )
  assert.equal(values.claim_written_date, '2026-12-28')
})

test('동의서 consent_p3/p4_written_date — 빈 값이면 KST 오늘, contractor 동일', () => {
  const now = new Date('2026-12-27T15:30:00.000Z')
  const fields = [
    { fieldKey: 'consent_p3_written_date', fieldType: 'text' },
    { fieldKey: 'consent_p4_written_date', fieldType: 'text' },
  ]
  const insured = resolveInsuranceClaimFieldValues(fields, baseInput, {
    documentType: 'consent_form',
    consentTarget: 'insured',
    now,
  })
  assert.equal(insured.consent_p3_written_date, '2026-12-28')
  assert.equal(insured.consent_p4_written_date, '2026-12-28')

  const contractor = resolveInsuranceClaimFieldValues(fields, {
    ...baseInput,
    contractorSameAsInsured: false,
    contractorSnapshot: { name: '계약자' },
  }, {
    documentType: 'consent_form',
    consentTarget: 'contractor',
    now,
  })
  assert.equal(contractor.consent_p3_written_date, '2026-12-28')
  assert.equal(contractor.consent_p4_written_date, '2026-12-28')
})

test('KST 자정 경계 — seoulYmd 기준일', () => {
  const cases = [
    { iso: '2026-12-27T15:30:00.000Z', expected: '2026-12-28' },
    { iso: '2026-12-27T14:59:00.000Z', expected: '2026-12-27' },
    { iso: '2026-12-31T15:00:00.000Z', expected: '2027-01-01' },
  ]
  for (const { iso, expected } of cases) {
    const now = new Date(iso)
    const values = resolveInsuranceClaimFieldValues(
      [{ fieldKey: 'claim_written_date', fieldType: 'text' }],
      baseInput,
      { now },
    )
    assert.equal(values.claim_written_date, expected, `failed for ${iso}`)
  }
})

test('명시적 작성일/동의일은 자동 오늘 날짜로 덮어쓰지 않음', () => {
  const now = new Date('2026-12-27T15:30:00.000Z')
  const claimValues = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'claim_written_date', fieldType: 'text' }],
    { ...baseInput, claimData: { ...baseInput.claimData, writtenDate: '2020-05-10' } },
    { now },
  )
  assert.equal(claimValues.claim_written_date, '2020-05-10')

  const consentValues = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'consent_p4_written_date', fieldType: 'text' },
      { fieldKey: 'consent_p3_written_date', fieldType: 'text' },
    ],
    {
      ...baseInput,
      claimData: { consentP4WrittenDate: '2025-12-02', consentP3WrittenDate: '2025-11-01' },
    },
    { documentType: 'consent_form', consentTarget: 'insured', now },
  )
  assert.equal(consentValues.consent_p4_written_date, '2025-12-02')
  assert.equal(consentValues.consent_p3_written_date, '2025-11-01')
})

test('yearDigits 2/4 분리 칸 — resolvePlacementStampText 연계', async () => {
  const now = new Date('2026-12-27T15:30:00.000Z')
  const kbConsentFields = normalizePresetFields((await loadClaimFieldPresetById('kb-insurance.consent_form.v1')).fields)
  const kbClaimFields = normalizePresetFields((await loadClaimFieldPresetById('kb-insurance.claim_form.v1')).fields)
  const consentField = findField(kbConsentFields, 'consent_p3_written_date')
  const claimField = findField(kbClaimFields, 'claim_written_date')

  const resolved = resolveInsuranceClaimFieldValues(
    [consentField, claimField],
    baseInput,
    { now },
  )
  assert.equal(resolved.consent_p3_written_date, '2026-12-28')
  assert.equal(resolved.claim_written_date, '2026-12-28')

  const year2 = consentField.placements.find((p) => p.datePart === 'year')
  const month2 = consentField.placements.find((p) => p.datePart === 'month')
  const day2 = consentField.placements.find((p) => p.datePart === 'day')
  assert.equal(resolvePlacementStampText(resolved.consent_p3_written_date, consentField, year2), '26')
  assert.equal(resolvePlacementStampText(resolved.consent_p3_written_date, consentField, month2), '12')
  assert.equal(resolvePlacementStampText(resolved.consent_p3_written_date, consentField, day2), '28')

  const year4 = claimField.placements.find((p) => p.datePart === 'year')
  const month4 = claimField.placements.find((p) => p.datePart === 'month')
  const day4 = claimField.placements.find((p) => p.datePart === 'day')
  assert.equal(resolvePlacementStampText(resolved.claim_written_date, claimField, year4), '2026')
  assert.equal(resolvePlacementStampText(resolved.claim_written_date, claimField, month4), '12')
  assert.equal(resolvePlacementStampText(resolved.claim_written_date, claimField, day4), '28')
})

test('롯데손보식 단일 텍스트 작성일 — YYYY/MM/DD', async () => {
  const now = new Date('2026-12-27T15:30:00.000Z')
  const lotteFields = normalizePresetFields(
    (await loadClaimFieldPresetById('lotte-insurance.consent_form.v1')).fields,
  )
  const field = findField(lotteFields, 'consent_p5_written_date')
  const values = resolveInsuranceClaimFieldValues([field], baseInput, {
    documentType: 'consent_form',
    consentTarget: 'insured',
    now,
  })
  assert.equal(values.consent_p5_written_date, '2026/12/28')
})

test('사고일시 등 written_date 가 아닌 날짜 필드는 자동 기입하지 않음', () => {
  const now = new Date('2026-12-27T15:30:00.000Z')
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'claim_accident_date', fieldType: 'text' },
      { fieldKey: 'claim_accident_datetime', fieldType: 'text' },
      { fieldKey: 'claim_id_card_issued_date', fieldType: 'text' },
    ],
    baseInput,
    { now },
  )
  assert.equal(values.claim_accident_date, '')
  assert.equal(values.claim_accident_datetime, '')
  assert.equal(values.claim_id_card_issued_date, '')

  const withExplicit = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'claim_accident_date', fieldType: 'text' }],
    {
      ...baseInput,
      claimData: { claimType: 'injury', accidentDate: '2019-03-01' },
    },
    { now },
  )
  assert.equal(withExplicit.claim_accident_date, '2019-03-01')
})