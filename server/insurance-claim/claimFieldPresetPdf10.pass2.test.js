import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadClaimFieldPresetById, resolvePresetManifestForCompany } from './claimFieldPresetService.js'

test('kb-insurance.claim_form.v1 — manifest·로드·필드 50개', async () => {
  assert.equal(resolvePresetManifestForCompany('KB손해보험', 'claim_form')?.presetId, 'kb-insurance.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('KB라이프', 'claim_form')?.presetId, 'kb-insurance.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('KB생명', 'claim_form')?.presetId, 'kb-insurance.claim_form.v1')
  const preset = await loadClaimFieldPresetById('kb-insurance.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 50)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('kb-insurance.consent_form.v1 — manifest·로드·필드 32개', async () => {
  assert.equal(resolvePresetManifestForCompany('KB손해보험', 'consent_form')?.presetId, 'kb-insurance.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('KB라이프', 'consent_form')?.presetId, 'kb-insurance.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('KB생명', 'consent_form')?.presetId, 'kb-insurance.consent_form.v1')
  const preset = await loadClaimFieldPresetById('kb-insurance.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 32)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('hanwha-general.claim_form.v1 — manifest·로드·필드 41개', async () => {
  assert.equal(resolvePresetManifestForCompany('한화손해보험', 'claim_form')?.presetId, 'hanwha-general.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('한화생명', 'claim_form')?.presetId, 'hanwha-general.claim_form.v1')
  const preset = await loadClaimFieldPresetById('hanwha-general.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 41)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('hanwha-general.consent_form.v1 — manifest·로드·필드 23개', async () => {
  assert.equal(resolvePresetManifestForCompany('한화손해보험', 'consent_form')?.presetId, 'hanwha-general.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('한화생명', 'consent_form')?.presetId, 'hanwha-general.consent_form.v1')
  const preset = await loadClaimFieldPresetById('hanwha-general.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 23)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('hana-insurance.claim_form.v1 — manifest·로드·필드 35개', async () => {
  assert.equal(resolvePresetManifestForCompany('하나손해보험', 'claim_form')?.presetId, 'hana-insurance.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('하나생명', 'claim_form')?.presetId, 'hana-insurance.claim_form.v1')
  const preset = await loadClaimFieldPresetById('hana-insurance.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 35)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('hana-insurance.consent_form.v1 — manifest·로드·필드 23개', async () => {
  assert.equal(resolvePresetManifestForCompany('하나손해보험', 'consent_form')?.presetId, 'hana-insurance.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('하나생명', 'consent_form')?.presetId, 'hana-insurance.consent_form.v1')
  const preset = await loadClaimFieldPresetById('hana-insurance.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 23)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})
