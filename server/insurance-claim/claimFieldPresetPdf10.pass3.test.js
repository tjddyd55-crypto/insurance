import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadClaimFieldPresetById, resolvePresetManifestForCompany } from './claimFieldPresetService.js'

test('hyundai-marine.claim_form.v1 — manifest·로드·필드 36개', async () => {
  assert.equal(resolvePresetManifestForCompany('현대해상', 'claim_form')?.presetId, 'hyundai-marine.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('현대라이프', 'claim_form')?.presetId, 'hyundai-marine.claim_form.v1')
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 36)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('hyundai-marine.consent_form.v1 — manifest·로드·필드 28개', async () => {
  assert.equal(resolvePresetManifestForCompany('현대해상', 'consent_form')?.presetId, 'hyundai-marine.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('현대라이프', 'consent_form')?.presetId, 'hyundai-marine.consent_form.v1')
  const preset = await loadClaimFieldPresetById('hyundai-marine.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 28)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('meritz-fire.claim_form.v1 — manifest·로드·필드 44개', async () => {
  assert.equal(resolvePresetManifestForCompany('메리츠화재', 'claim_form')?.presetId, 'meritz-fire.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('메리츠생명', 'claim_form')?.presetId, 'meritz-fire.claim_form.v1')
  const preset = await loadClaimFieldPresetById('meritz-fire.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 44)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('meritz-fire.consent_form.v1 — manifest·로드·필드 26개', async () => {
  assert.equal(resolvePresetManifestForCompany('메리츠화재', 'consent_form')?.presetId, 'meritz-fire.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('메리츠생명', 'consent_form')?.presetId, 'meritz-fire.consent_form.v1')
  const preset = await loadClaimFieldPresetById('meritz-fire.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 26)
  // 메리츠 동의서 1·2쪽에는 서명란이 인쇄돼 있지 않음(서명은 3쪽 서명표 한 곳) — p1/p2 서명 필드는 placement 없음이 정상
  const noSignSpot = /^consent_p[12]_signature_/
  for (const f of preset.fields) {
    if (noSignSpot.test(f.fieldKey)) assert.equal(f.placements?.length ?? 0, 0, f.fieldKey)
    else assert.ok(f.placements?.length > 0, f.fieldKey)
  }
})

test('nh-fire.claim_form.v1 — manifest·로드·필드 43개', async () => {
  assert.equal(resolvePresetManifestForCompany('NH농협손해보험', 'claim_form')?.presetId, 'nh-fire.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('NH농협생명', 'claim_form')?.presetId, 'nh-fire.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('농협생명', 'claim_form')?.presetId, 'nh-fire.claim_form.v1')
  const preset = await loadClaimFieldPresetById('nh-fire.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 43)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('nh-fire.consent_form.v1 — manifest·로드·필드 25개', async () => {
  assert.equal(resolvePresetManifestForCompany('NH농협손해보험', 'consent_form')?.presetId, 'nh-fire.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('NH농협생명', 'consent_form')?.presetId, 'nh-fire.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('농협생명', 'consent_form')?.presetId, 'nh-fire.consent_form.v1')
  const preset = await loadClaimFieldPresetById('nh-fire.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 25)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})
