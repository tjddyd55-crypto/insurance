import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadClaimFieldPresetById, resolvePresetManifestForCompany } from './claimFieldPresetService.js'

test('hana-life.claim_form.v1 — manifest·로드·필드 58개', async () => {
  assert.equal(resolvePresetManifestForCompany('하나생명', 'claim_form')?.presetId, 'hana-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('하나손해보험', 'claim_form')?.presetId, 'hana-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('hana-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 58)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('hana-life.consent_form.v1 — manifest·로드·필드 35개', async () => {
  assert.equal(resolvePresetManifestForCompany('하나생명', 'consent_form')?.presetId, 'hana-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('하나손해보험', 'consent_form')?.presetId, 'hana-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('hana-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 35)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('hanwha-life.claim_form.v1 — manifest·로드·필드 36개', async () => {
  assert.equal(resolvePresetManifestForCompany('한화생명', 'claim_form')?.presetId, 'hanwha-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('한화손해보험', 'claim_form')?.presetId, 'hanwha-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('hanwha-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 36)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('hanwha-life.consent_form.v1 — manifest·로드·필드 30개', async () => {
  assert.equal(resolvePresetManifestForCompany('한화생명', 'consent_form')?.presetId, 'hanwha-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('한화손해보험', 'consent_form')?.presetId, 'hanwha-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('hanwha-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 30)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('heungkuk-life.claim_form.v1 — manifest·로드·필드 52개', async () => {
  assert.equal(resolvePresetManifestForCompany('흥국생명', 'claim_form')?.presetId, 'heungkuk-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('흥국화재', 'claim_form')?.presetId, 'heungkuk-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('heungkuk-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 52)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('heungkuk-life.consent_form.v1 — manifest·로드·필드 33개', async () => {
  assert.equal(resolvePresetManifestForCompany('흥국생명', 'consent_form')?.presetId, 'heungkuk-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('흥국화재', 'consent_form')?.presetId, 'heungkuk-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('heungkuk-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 33)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('mirae-asset-life.claim_form.v1 — manifest·로드·필드 36개', async () => {
  assert.equal(resolvePresetManifestForCompany('미래에셋생명', 'claim_form')?.presetId, 'mirae-asset-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('mirae-asset-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 36)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('mirae-asset-life.consent_form.v1 — manifest·로드·필드 25개', async () => {
  assert.equal(resolvePresetManifestForCompany('미래에셋생명', 'consent_form')?.presetId, 'mirae-asset-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('mirae-asset-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 25)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('tongyang-life.claim_form.v1 — manifest·로드·필드 37개', async () => {
  assert.equal(resolvePresetManifestForCompany('동양생명', 'claim_form')?.presetId, 'tongyang-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('tongyang-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 37)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('tongyang-life.consent_form.v1 — manifest·로드·필드 31개', async () => {
  assert.equal(resolvePresetManifestForCompany('동양생명', 'consent_form')?.presetId, 'tongyang-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('tongyang-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 31)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('metlife.claim_form.v1 — manifest·로드·필드 30개', async () => {
  assert.equal(resolvePresetManifestForCompany('메트라이프', 'claim_form')?.presetId, 'metlife.claim_form.v1')
  const preset = await loadClaimFieldPresetById('metlife.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 30)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('metlife.consent_form.v1 — manifest·로드·필드 31개', async () => {
  assert.equal(resolvePresetManifestForCompany('메트라이프', 'consent_form')?.presetId, 'metlife.consent_form.v1')
  const preset = await loadClaimFieldPresetById('metlife.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 31)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('db-life.claim_form.v1 — manifest·로드·필드 45개', async () => {
  assert.equal(resolvePresetManifestForCompany('DB생명', 'claim_form')?.presetId, 'db-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('DB손해보험', 'claim_form')?.presetId, 'db-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('db-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 45)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('db-life.consent_form.v1 — manifest·로드·필드 29개', async () => {
  assert.equal(resolvePresetManifestForCompany('DB생명', 'consent_form')?.presetId, 'db-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('DB손해보험', 'consent_form')?.presetId, 'db-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('db-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 29)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('im-life.claim_form.v1 — manifest·로드·필드 42개', async () => {
  assert.equal(resolvePresetManifestForCompany('iM라이프', 'claim_form')?.presetId, 'im-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('im-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 42)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('im-life.consent_form.v1 — manifest·로드·필드 31개', async () => {
  assert.equal(resolvePresetManifestForCompany('iM라이프', 'consent_form')?.presetId, 'im-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('im-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 31)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('kb-life.claim_form.v1 — manifest·로드·필드 66개', async () => {
  assert.equal(resolvePresetManifestForCompany('KB라이프', 'claim_form')?.presetId, 'kb-life.claim_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('KB손해보험', 'claim_form')?.presetId, 'kb-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('kb-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 66)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('kb-life.consent_form.v1 — manifest·로드·필드 31개', async () => {
  assert.equal(resolvePresetManifestForCompany('KB라이프', 'consent_form')?.presetId, 'kb-life.consent_form.v1')
  assert.notEqual(resolvePresetManifestForCompany('KB손해보험', 'consent_form')?.presetId, 'kb-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('kb-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 31)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('kdb-life.claim_form.v1 — manifest·로드·필드 39개', async () => {
  assert.equal(resolvePresetManifestForCompany('KDB생명', 'claim_form')?.presetId, 'kdb-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('kdb-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 39)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('kdb-life.consent_form.v1 — manifest·로드·필드 33개', async () => {
  assert.equal(resolvePresetManifestForCompany('KDB생명', 'consent_form')?.presetId, 'kdb-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('kdb-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 33)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('kyobo-life.claim_form.v1 — manifest·로드·필드 37개', async () => {
  assert.equal(resolvePresetManifestForCompany('교보생명', 'claim_form')?.presetId, 'kyobo-life.claim_form.v1')
  const preset = await loadClaimFieldPresetById('kyobo-life.claim_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 37)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})

test('kyobo-life.consent_form.v1 — manifest·로드·필드 31개', async () => {
  assert.equal(resolvePresetManifestForCompany('교보생명', 'consent_form')?.presetId, 'kyobo-life.consent_form.v1')
  const preset = await loadClaimFieldPresetById('kyobo-life.consent_form.v1')
  assert.ok(preset)
  assert.equal(preset.fields.length, 31)
  for (const f of preset.fields) assert.ok(f.placements?.length > 0, f.fieldKey)
})
