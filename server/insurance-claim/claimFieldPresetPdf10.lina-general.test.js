import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  loadClaimFieldPresetById,
  normalizePresetFields,
  resolvePresetManifestForCompany,
  compareClaimPresetDocumentContext,
} from './claimFieldPresetService.js'
import { buildClaimPdfDocumentFingerprint, compareClaimPdfFingerprints } from './claimPdfDocumentFingerprint.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SPLIT2 = '/workspace/t907-qa/pdf10/split2'

const ROWS = [
  {
    presetId: 'lina-general.claim_form.v1',
    company: '라이나손해보험',
    split: 'lina-general_claim_form.pdf',
    documentType: 'claim_form',
  },
  {
    presetId: 'lina-general.consent_form.v1',
    company: '에이스아메리칸화재해상보험',
    split: 'lina-general_consent_form.pdf',
    documentType: 'consent_form',
  },
]

for (const row of ROWS) {
  test(`pdf10 manifest — ${row.company} ${row.documentType}`, () => {
    const resolved = resolvePresetManifestForCompany(row.company, row.documentType)
    assert.equal(resolved?.presetId, row.presetId)
  })

  test(`pdf10 프리셋 로드 — ${row.presetId}`, async () => {
    const preset = await loadClaimFieldPresetById(row.presetId)
    assert.ok(preset)
    assert.equal(preset.companyKey, 'lina-general')
    const fields = normalizePresetFields(preset.fields)
    assert.ok(fields.length >= 20)
    const okCtx = compareClaimPresetDocumentContext(preset, {
      companyName: row.company,
      documentType: row.documentType,
    })
    assert.equal(okCtx.ok, true, okCtx.reasons?.join('; '))
    if (row.documentType === 'consent_form') {
      assert.ok(
        preset.unresolvedNotes?.some((n) => n.includes('텍스트 지문 없음')),
        '동의서 이미지 PDF 주석',
      )
    }
  })

  test(`pdf10 지문 — ${row.presetId}`, async (t) => {
    const pdfPath = path.join(SPLIT2, row.split)
    if (!existsSync(pdfPath)) {
      t.skip('split2 PDF 없음')
      return
    }
    const preset = await loadClaimFieldPresetById(row.presetId)
    const buffer = await readFile(pdfPath)
    const uploaded = await buildClaimPdfDocumentFingerprint(buffer)
    const compare = compareClaimPdfFingerprints(preset.sourcePdf, uploaded)
    assert.equal(compare.ok, true, compare.reasons?.join('; '))
  })
}