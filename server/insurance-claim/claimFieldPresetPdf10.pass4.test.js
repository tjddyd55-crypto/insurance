import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadClaimFieldPresetById, resolvePresetManifestForCompany } from './claimFieldPresetService.js'

test('aig-korea.claim_form.v1 — manifest·로드·필드 48개', async () => {
  assert.equal(resolvePresetManifestForCompany('AIG손해보험', 'claim_form')?.presetId, 'aig-korea.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('AIA생명', 'claim_form')?.presetId, 'aig-korea.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('에이아이에이생명', 'claim_form')?.presetId, 'aig-korea.claim_form.v1')
  const preset = await loadClaimFieldPresetById('aig-korea.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 48)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('aig-korea.consent_form.v1 — manifest·로드·필드 34개', async () => {
  assert.equal(resolvePresetManifestForCompany('AIG손해보험', 'consent_form')?.presetId, 'aig-korea.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('AIA생명', 'consent_form')?.presetId, 'aig-korea.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('에이아이에이생명', 'consent_form')?.presetId, 'aig-korea.consent_form.v1')
  const preset = await loadClaimFieldPresetById('aig-korea.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 34)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('axa-general.claim_form.v1 — manifest·로드·필드 43개', async () => {
  assert.equal(resolvePresetManifestForCompany('AXA손해보험', 'claim_form')?.presetId, 'axa-general.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('AIA생명', 'claim_form')?.presetId, 'axa-general.claim_form.v1')
  const preset = await loadClaimFieldPresetById('axa-general.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 43)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('axa-general.consent_form.v1 — manifest·로드·필드 27개', async () => {
  assert.equal(resolvePresetManifestForCompany('AXA손해보험', 'consent_form')?.presetId, 'axa-general.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('AIA생명', 'consent_form')?.presetId, 'axa-general.consent_form.v1')
  const preset = await loadClaimFieldPresetById('axa-general.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 27)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('lotte-insurance.claim_form.v1 — manifest·로드·필드 44개', async () => {
  assert.equal(resolvePresetManifestForCompany('롯데손해보험', 'claim_form')?.presetId, 'lotte-insurance.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('롯데카드', 'claim_form')?.presetId, 'lotte-insurance.claim_form.v1')
  const preset = await loadClaimFieldPresetById('lotte-insurance.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 44)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('lotte-insurance.consent_form.v1 — manifest·로드·필드 32개', async () => {
  assert.equal(resolvePresetManifestForCompany('롯데손해보험', 'consent_form')?.presetId, 'lotte-insurance.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('롯데카드', 'consent_form')?.presetId, 'lotte-insurance.consent_form.v1')
  const preset = await loadClaimFieldPresetById('lotte-insurance.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 32)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})
