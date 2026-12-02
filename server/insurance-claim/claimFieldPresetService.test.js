import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildClaimFieldPresetApplyPlan,
  compareClaimFieldsWithPreset,
  loadClaimFieldPresetById,
  normalizePresetFields,
  resolvePresetManifestForCompany,
} from './claimFieldPresetService.js'
import { buildClaimPdfDocumentFingerprint, compareClaimPdfFingerprints } from './claimPdfDocumentFingerprint.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

test('manifest — 현대해상 claim_form 프리셋 해석', () => {
  const row = resolvePresetManifestForCompany('현대해상', 'claim_form')
  assert.equal(row?.presetId, 'hyundai-marine.claim_form.v1')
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

test('지문 일치 — 분리 PDF 바이트', async () => {
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  const pdfPath = '/workspace/t907-qa/pdf/split/hyundai_claim_form_p1.pdf'
  const buffer = await readFile(pdfPath)
  const uploaded = await buildClaimPdfDocumentFingerprint(buffer)
  const compare = compareClaimPdfFingerprints(preset.sourcePdf, uploaded)
  assert.equal(compare.ok, true, compare.reasons?.join('; '))
})