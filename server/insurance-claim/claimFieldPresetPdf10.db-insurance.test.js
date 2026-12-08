import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compareClaimPresetDocumentContext,
  loadClaimFieldPresetById,
  normalizePresetFields,
  resolvePresetManifestForCompany,
} from './claimFieldPresetService.js'

const PAIR = [
  { presetId: 'db-insurance.claim_form.v1', documentType: 'claim_form', fieldMin: 35 },
  { presetId: 'db-insurance.consent_form.v1', documentType: 'consent_form', fieldMin: 18 },
]

for (const row of PAIR) {
  test(`pdf10 DB손보 manifest — ${row.presetId}`, () => {
    const manifest = resolvePresetManifestForCompany('DB손해보험', row.documentType)
    assert.equal(manifest?.presetId, row.presetId)
  })

  test(`pdf10 DB손보 프리셋 스키마 — ${row.presetId}`, async () => {
    const preset = await loadClaimFieldPresetById(row.presetId)
    assert.equal(preset.documentType, row.documentType)
    assert.equal(preset.version, 1)
    assert.ok(Array.isArray(preset.companyMatch) && preset.companyMatch.length >= 2)
    assert.equal(preset.sourcePdf?.originalPageCount, 7)
    assert.match(
      String(preset.sourcePdf?.originalSha256 ?? ''),
      /^[a-f0-9]{64}$/,
    )
    assert.ok(
      (preset.unresolvedNotes ?? []).some((n) => String(n).includes('텍스트 지문')),
      '이미지 기반 서식 unresolvedNotes 필요',
    )
    const fields = normalizePresetFields(preset.fields)
    assert.ok(fields.length >= row.fieldMin)
    for (const f of fields) {
      assert.ok(f.fieldKey)
      assert.ok(Array.isArray(f.placements))
      assert.ok(f.placements.length >= 1, `${f.fieldKey} placement 없음`)
    }
    const ok = compareClaimPresetDocumentContext(preset, {
      companyName: 'DB손보',
      documentType: row.documentType,
    })
    assert.equal(ok.ok, true, ok.reasons?.join('; '))
  })
}