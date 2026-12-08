import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadClaimFieldPresetById, resolvePresetManifestForCompany } from './claimFieldPresetService.js'

test('bnp-cardif-life.claim_form.v1 — manifest·로드·필드 29개', async () => {
  assert.equal(resolvePresetManifestForCompany('BNP파리바카디프생명', 'claim_form')?.presetId, 'bnp-cardif-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('BNP파리바카디프손해보험', 'claim_form')?.presetId, 'bnp-cardif-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('bnp-cardif-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 29)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('bnp-cardif-life.consent_form.v1 — manifest·로드·필드 14개', async () => {
  assert.equal(resolvePresetManifestForCompany('BNP파리바카디프생명', 'consent_form')?.presetId, 'bnp-cardif-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('BNP파리바카디프손해보험', 'consent_form')?.presetId, 'bnp-cardif-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('bnp-cardif-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 14)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('nh-life.claim_form.v1 — manifest·로드·필드 41개', async () => {
  assert.equal(resolvePresetManifestForCompany('NH농협생명', 'claim_form')?.presetId, 'nh-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('NH농협손해보험', 'claim_form')?.presetId, 'nh-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('농협손해보험', 'claim_form')?.presetId, 'nh-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('nh-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 41)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('nh-life.consent_form.v1 — manifest·로드·필드 21개', async () => {
  assert.equal(resolvePresetManifestForCompany('NH농협생명', 'consent_form')?.presetId, 'nh-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('NH농협손해보험', 'consent_form')?.presetId, 'nh-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('농협손해보험', 'consent_form')?.presetId, 'nh-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('nh-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 21)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('lina-life.claim_form.v1 — manifest·로드·필드 41개', async () => {
  assert.equal(resolvePresetManifestForCompany('라이나생명', 'claim_form')?.presetId, 'lina-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('라이나손해보험', 'claim_form')?.presetId, 'lina-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('lina-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 41)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('lina-life.consent_form.v1 — manifest·로드·필드 21개', async () => {
  assert.equal(resolvePresetManifestForCompany('라이나생명', 'consent_form')?.presetId, 'lina-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('라이나손해보험', 'consent_form')?.presetId, 'lina-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('lina-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 21)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('samsung-life.claim_form.v1 — manifest·로드·필드 40개', async () => {
  assert.equal(resolvePresetManifestForCompany('삼성생명', 'claim_form')?.presetId, 'samsung-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('삼성화재', 'claim_form')?.presetId, 'samsung-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('samsung-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 40)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('samsung-life.consent_form.v1 — manifest·로드·필드 27개', async () => {
  assert.equal(resolvePresetManifestForCompany('삼성생명', 'consent_form')?.presetId, 'samsung-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('삼성화재', 'consent_form')?.presetId, 'samsung-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('samsung-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 27)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('chubb-life.claim_form.v1 — manifest·로드·필드 34개', async () => {
  assert.equal(resolvePresetManifestForCompany('처브라이프', 'claim_form')?.presetId, 'chubb-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('라이나손해보험', 'claim_form')?.presetId, 'chubb-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('chubb-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 34)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('chubb-life.consent_form.v1 — manifest·로드·필드 26개', async () => {
  assert.equal(resolvePresetManifestForCompany('처브라이프', 'consent_form')?.presetId, 'chubb-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('라이나손해보험', 'consent_form')?.presetId, 'chubb-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('chubb-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 26)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('shinhan-life.claim_form.v1 — manifest·로드·필드 44개', async () => {
  assert.equal(resolvePresetManifestForCompany('신한라이프', 'claim_form')?.presetId, 'shinhan-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('신한카드', 'claim_form')?.presetId, 'shinhan-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('shinhan-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 44)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('shinhan-life.consent_form.v1 — manifest·로드·필드 25개', async () => {
  assert.equal(resolvePresetManifestForCompany('신한라이프', 'consent_form')?.presetId, 'shinhan-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('신한카드', 'consent_form')?.presetId, 'shinhan-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('shinhan-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 25)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('aia-life.claim_form.v1 — manifest·로드·필드 55개', async () => {
  assert.equal(resolvePresetManifestForCompany('AIA생명', 'claim_form')?.presetId, 'aia-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('AIG손해보험', 'claim_form')?.presetId, 'aia-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('aia-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 55)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('aia-life.consent_form.v1 — manifest·로드·필드 29개', async () => {
  assert.equal(resolvePresetManifestForCompany('AIA생명', 'consent_form')?.presetId, 'aia-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('AIG손해보험', 'consent_form')?.presetId, 'aia-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('aia-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 29)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})
