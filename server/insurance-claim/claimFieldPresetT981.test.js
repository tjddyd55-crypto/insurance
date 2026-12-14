import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadClaimFieldPresetById, resolvePresetManifestForCompany } from './claimFieldPresetService.js'

test('abl-life.claim_form.v1 — manifest·로드·필드 37개', async () => {
  assert.equal(resolvePresetManifestForCompany('ABL생명', 'claim_form')?.presetId, 'abl-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('abl-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 37)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('abl-life.consent_form.v1 — manifest·로드·필드 38개', async () => {
  assert.equal(resolvePresetManifestForCompany('ABL생명', 'consent_form')?.presetId, 'abl-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('abl-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 38)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('samsung-fire.claim_form.v1 — manifest·로드·필드 39개', async () => {
  assert.equal(resolvePresetManifestForCompany('삼성화재', 'claim_form')?.presetId, 'samsung-fire.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('삼성생명', 'claim_form')?.presetId, 'samsung-fire.claim_form.v1')
  const preset = await loadClaimFieldPresetById('samsung-fire.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 39)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('samsung-fire.consent_form.v1 — manifest·로드·필드 24개', async () => {
  assert.equal(resolvePresetManifestForCompany('삼성화재', 'consent_form')?.presetId, 'samsung-fire.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('삼성생명', 'consent_form')?.presetId, 'samsung-fire.consent_form.v1')
  const preset = await loadClaimFieldPresetById('samsung-fire.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 24)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('yebyeol-general.claim_form.v1 — manifest·로드·필드 38개', async () => {
  assert.equal(
    resolvePresetManifestForCompany('예별손해보험(구 MG손해보험)', 'claim_form')?.presetId,
    'yebyeol-general.claim_form.v1',
  )
  const preset = await loadClaimFieldPresetById('yebyeol-general.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 38)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('yebyeol-general.consent_form.v1 — manifest·로드·필드 26개', async () => {
  assert.equal(
    resolvePresetManifestForCompany('예별손해보험(구 MG손해보험)', 'consent_form')?.presetId,
    'yebyeol-general.consent_form.v1',
  )
  const preset = await loadClaimFieldPresetById('yebyeol-general.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 26)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('fubon-hyundai-life.claim_form.v1 — manifest·로드·필드 34개', async () => {
  assert.equal(resolvePresetManifestForCompany('푸본현대생명', 'claim_form')?.presetId, 'fubon-hyundai-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('fubon-hyundai-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 34)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('fubon-hyundai-life.consent_form.v1 — manifest·로드·필드 50개', async () => {
  assert.equal(
    resolvePresetManifestForCompany('푸본현대생명', 'consent_form')?.presetId,
    'fubon-hyundai-life.consent_form.v1',
  )
  const preset = await loadClaimFieldPresetById('fubon-hyundai-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 50)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('t981 회사명 해석 — 별칭·오매칭 방지', () => {
  assert.equal(
    resolvePresetManifestForCompany('예별손해보험(구 MG손해보험)', 'claim_form')?.presetId,
    'yebyeol-general.claim_form.v1',
  )
  assert.equal(resolvePresetManifestForCompany('푸본현대생명', 'claim_form')?.presetId, 'fubon-hyundai-life.claim_form.v1')
  assert.equal(resolvePresetManifestForCompany('ABL생명', 'claim_form')?.presetId, 'abl-life.claim_form.v1')
  assert.equal(resolvePresetManifestForCompany('삼성화재', 'claim_form')?.presetId, 'samsung-fire.claim_form.v1')
  assert.equal(resolvePresetManifestForCompany('미래에셋', 'claim_form')?.presetId, 'mirae-asset-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('삼성생명', 'claim_form')?.presetId, 'samsung-fire.claim_form.v1')
  assert.equal(resolvePresetManifestForCompany('삼성생명', 'claim_form')?.presetId, 'samsung-life.claim_form.v1')
})