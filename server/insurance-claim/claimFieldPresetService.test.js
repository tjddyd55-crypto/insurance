import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildClaimFieldPresetApplyPlan,
  compareClaimFieldsWithPreset,
  compareClaimPresetDocumentContext,
  loadClaimFieldPresetById,
  normalizePresetFields,
  resolvePresetManifestForCompany,
} from './claimFieldPresetService.js'
import { buildClaimPdfDocumentFingerprint, compareClaimPdfFingerprints } from './claimPdfDocumentFingerprint.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const QA_SPLIT = '/workspace/t907-qa/pdf/split'

test('manifest — 현대해상 claim_form 프리셋 해석', () => {
  const row = resolvePresetManifestForCompany('현대해상', 'claim_form')
  assert.equal(row?.presetId, 'hyundai-marine.claim_form.v1')
})

test('manifest — 라이나손보 claim_form, 처브생명(생명보험)은 매칭하지 않음', () => {
  const lina = resolvePresetManifestForCompany('라이나손해보험', 'claim_form')
  assert.equal(lina?.presetId, 'lina-general.claim_form.v1')
  const chubbLife = resolvePresetManifestForCompany('처브라이프', 'claim_form')
  assert.notEqual(chubbLife?.presetId, 'lina-general.claim_form.v1')
  const linaLife = resolvePresetManifestForCompany('라이나생명', 'claim_form')
  // 생보 프리셋(lina-life) 추가 후: 라이나생명은 생보 프리셋으로, 손보(lina-general)로는 매칭되지 않아야 함
  assert.equal(linaLife?.presetId, 'lina-life.claim_form.v1')
})

test('manifest — DB손보·흥국화재 프리셋 해석, 같은 그룹 생명보험사는 매칭하지 않음', () => {
  assert.equal(resolvePresetManifestForCompany('DB손해보험', 'claim_form')?.presetId, 'db-insurance.claim_form.v1')
  assert.equal(resolvePresetManifestForCompany('DB손해보험', 'consent_form')?.presetId, 'db-insurance.consent_form.v1')
  assert.equal(resolvePresetManifestForCompany('흥국화재', 'claim_form')?.presetId, 'heungkuk-fire.claim_form.v1')
  assert.equal(resolvePresetManifestForCompany('흥국화재', 'consent_form')?.presetId, 'heungkuk-fire.consent_form.v1')
  // 생보 프리셋 추가 후: 같은 그룹 생명보험사는 손보가 아닌 생보 프리셋으로 매칭
  assert.equal(resolvePresetManifestForCompany('DB생명', 'claim_form')?.presetId, 'db-life.claim_form.v1')
  assert.equal(resolvePresetManifestForCompany('KDB생명', 'claim_form')?.presetId, 'kdb-life.claim_form.v1')
  assert.equal(resolvePresetManifestForCompany('흥국생명', 'claim_form')?.presetId, 'heungkuk-life.claim_form.v1')
})

test('프리셋 JSON 로드 및 필드 정규화', async () => {
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  assert.ok(preset)
  const fields = normalizePresetFields(preset.fields)
  assert.ok(fields.length >= 30)
})

test('merge_missing 는 기존 필드 키 보존', () => {
  const existing = [{ fieldKey: 'legacy_field', label: '레거시', fieldType: 'text', placements: [] }]
  const preset = [{ fieldKey: 'insured_name', label: '이름', fieldType: 'text', placements: [{ page: 0, x: 1, y: 2 }] }]
  const plan = buildClaimFieldPresetApplyPlan(existing, preset, 'merge_missing')
  assert.equal(plan.fields.length, 2)
  assert.deepEqual(plan.preservedKeys, ['legacy_field'])
  assert.deepEqual(plan.addedKeys, ['insured_name'])
})

test('compareClaimFieldsWithPreset — 누락/매칭 분리', () => {
  const diff = compareClaimFieldsWithPreset(
    [{ fieldKey: 'a' }],
    [{ fieldKey: 'a' }, { fieldKey: 'b' }],
  )
  assert.deepEqual(diff.matched, ['a'])
  assert.deepEqual(diff.missing, ['b'])
})

test('지문 일치 — 분리 PDF 바이트', async (t) => {
  const pdfPath = `${QA_SPLIT}/hyundai_claim_form_p1.pdf`
  if (!existsSync(pdfPath)) {
    t.skip('QA 분리 PDF 없음')
    return
  }
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  const buffer = await readFile(pdfPath)
  const uploaded = await buildClaimPdfDocumentFingerprint(buffer)
  const compare = compareClaimPdfFingerprints(preset.sourcePdf, uploaded)
  assert.equal(compare.ok, true, compare.reasons?.join('; '))
})

test('compareClaimPresetDocumentContext — 보험회사 일치', async () => {
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  const ok = compareClaimPresetDocumentContext(preset, {
    companyName: '현대해상',
    documentType: 'claim_form',
  })
  assert.equal(ok.ok, true)
})

test('compareClaimPresetDocumentContext — 보험회사 불일치', async () => {
  const preset = await loadClaimFieldPresetById('meritz-fire.claim_form.v1')
  const bad = compareClaimPresetDocumentContext(preset, {
    companyName: '현대해상',
    documentType: 'claim_form',
  })
  assert.equal(bad.ok, false)
  assert.ok(bad.reasons.some((r) => r.includes('보험회사 불일치')))
})

test('compareClaimPresetDocumentContext — 문서 유형 불일치', async () => {
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  const bad = compareClaimPresetDocumentContext(preset, {
    companyName: '현대해상',
    documentType: 'consent_form',
  })
  assert.equal(bad.ok, false)
  assert.ok(bad.reasons.some((r) => r.includes('문서 유형 불일치')))
})