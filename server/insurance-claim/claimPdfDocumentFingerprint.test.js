import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import {
  buildClaimPdfDocumentFingerprint,
  compareClaimPdfFingerprints,
} from './claimPdfDocumentFingerprint.js'
import { loadClaimFieldPresetById } from './claimFieldPresetService.js'

const QA_SPLIT = '/workspace/t907-qa/pdf/split'

const PRESET_SPLIT_CASES = [
  {
    presetId: 'hyundai-marine.claim_form.v1',
    pdf: `${QA_SPLIT}/hyundai_claim_form_p1.pdf`,
  },
  {
    presetId: 'hyundai-marine.consent_form.v1',
    pdf: `${QA_SPLIT}/hyundai_consent_p2-5.pdf`,
  },
  {
    presetId: 'meritz-fire.claim_form.v1',
    pdf: `${QA_SPLIT}/meritz_claim_form_p1.pdf`,
  },
  {
    presetId: 'meritz-fire.consent_form.v1',
    pdf: `${QA_SPLIT}/meritz_consent_p2-4.pdf`,
  },
]

test('buildClaimPdfDocumentFingerprint — Node Buffer 입력 시 텍스트 지문이 비어 있지 않음', async (t) => {
  const pdfPath = `${QA_SPLIT}/hyundai_claim_form_p1.pdf`
  if (!existsSync(pdfPath)) {
    t.skip('QA 분리 PDF 없음')
    return
  }
  const buffer = await readFile(pdfPath)
  const uploaded = await buildClaimPdfDocumentFingerprint(buffer)
  assert.ok(uploaded.pages.length >= 1)
  assert.ok(
    uploaded.pages.every((p) => typeof p.textContentHash === 'string' && p.textContentHash.length === 64),
    'textContentHash 가 계산되지 않음',
  )
})

for (const row of PRESET_SPLIT_CASES) {
  test(`프리셋 지문 일치 — ${row.presetId}`, async (t) => {
    if (!existsSync(row.pdf)) {
      t.skip('QA 분리 PDF 없음')
      return
    }
    const preset = await loadClaimFieldPresetById(row.presetId)
    const buffer = await readFile(row.pdf)
    const uploaded = await buildClaimPdfDocumentFingerprint(buffer)
    const compare = compareClaimPdfFingerprints(preset.sourcePdf, uploaded)
    assert.equal(compare.ok, true, compare.reasons?.join('; '))
  })
}

test('메리츠 청구 프리셋 vs 현대 청구 PDF — 지문 불일치', async (t) => {
  const hyundaiPath = `${QA_SPLIT}/hyundai_claim_form_p1.pdf`
  if (!existsSync(hyundaiPath)) {
    t.skip('QA 분리 PDF 없음')
    return
  }
  const preset = await loadClaimFieldPresetById('meritz-fire.claim_form.v1')
  const buffer = await readFile(hyundaiPath)
  const uploaded = await buildClaimPdfDocumentFingerprint(buffer)
  const compare = compareClaimPdfFingerprints(preset.sourcePdf, uploaded)
  assert.equal(compare.ok, false)
  assert.ok(
    compare.reasons.some((r) => r.includes('텍스트 지문 불일치')),
    compare.reasons?.join('; '),
  )
})

test('compareClaimPdfFingerprints — 업로드 해시 공백이면 계산 실패', () => {
  const presetSource = {
    splitPageCount: 1,
    pages: [{ index: 0, widthPt: 595, heightPt: 842, textContentHash: 'abc123' }],
  }
  const uploaded = {
    pageCount: 1,
    pages: [{ index: 0, widthPt: 595, heightPt: 842, textContentHash: '' }],
  }
  const compare = compareClaimPdfFingerprints(presetSource, uploaded)
  assert.equal(compare.ok, false)
  assert.ok(compare.reasons.some((r) => r.includes('텍스트 지문 계산 실패')))
})