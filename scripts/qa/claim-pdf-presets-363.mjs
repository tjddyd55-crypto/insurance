/**
 * Issue #363 — 4개 분리 PDF 가상 스탬프 + overlap QA + PNG v3 + 오버레이 + field-audit
 */
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { stampPdf } from '../../server/pdf-engine/renderer/stampPdf.js'
import { buildInsuranceClaimStampPayload } from '../../server/insurance-claim/buildInsuranceClaimStampPayload.js'
import { loadClaimFieldPresetById, normalizePresetFields } from '../../server/insurance-claim/claimFieldPresetService.js'
import { buildVirtualClaimRequestForPresetTest } from '../../server/insurance-claim/claimFieldPresetVirtualRequest.js'
import { placementCheckedValue } from '../../server/pdf-engine/renderer/checkboxStampLogic.js'
import { isCheckboxPlacementChecked } from '../../server/pdf-engine/renderer/checkboxStampLogic.js'

const execFileAsync = promisify(execFile)
const OUT = '/workspace/t907-qa/pdf/363'
const V4 = `${OUT}/v4`
const SPLIT = '/workspace/t907-qa/pdf/split'
const PYTHON = '/workspace/t907-qa/pdf/venv-tools/bin/python'
const OVERLAP_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'claim-pdf-overlap-qa-363.py')
const FIELD_AUDIT_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'claim-pdf-field-audit-363.py')
const OVERLAY_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'claim-pdf-overlay-363.py')

const DOCS = [
  {
    key: 'hyundai-marine.claim_form',
    presetId: 'hyundai-marine.claim_form.v1',
    pdf: `${SPLIT}/hyundai_claim_form_p1.pdf`,
    documentType: 'claim_form',
  },
  {
    key: 'hyundai-marine.consent_form',
    presetId: 'hyundai-marine.consent_form.v1',
    pdf: `${SPLIT}/hyundai_consent_p2-5.pdf`,
    documentType: 'consent_form',
  },
  {
    key: 'meritz-fire.claim_form',
    presetId: 'meritz-fire.claim_form.v1',
    pdf: `${SPLIT}/meritz_claim_form_p1.pdf`,
    documentType: 'claim_form',
  },
  {
    key: 'meritz-fire.consent_form',
    presetId: 'meritz-fire.consent_form.v1',
    pdf: `${SPLIT}/meritz_consent_p2-4.pdf`,
    documentType: 'consent_form',
  },
]

function buildPlacementSummary(fields, values) {
  const placementsByDoc = {}
  const consentChecksByDoc = {}
  const consentChoiceKeys = new Set(
    fields.filter((f) => f.dataMapping?.consentChoice === true).map((f) => f.fieldKey),
  )
  for (const field of fields) {
    const fk = field.fieldKey
    const pls = field.placements ?? []
    for (const p of pls) {
      const docKey = p._docKey
      if (!docKey) continue
    }
  }
  return { placementsByDoc, consentChecksByDoc }
}

async function renderPng(pdfPath, outDir, prefix, dpi = 150) {
  await mkdir(outDir, { recursive: true })
  try {
    await execFileAsync('pdftoppm', ['-png', '-r', String(dpi), pdfPath, path.join(outDir, prefix)])
  } catch {
    console.warn('pdftoppm unavailable — PNG 생략', prefix)
  }
}

async function runOne(doc, request, summary) {
  const preset = await loadClaimFieldPresetById(doc.presetId)
  const fields = normalizePresetFields(preset.fields)
  const template = await readFile(doc.pdf)
  const payload = await buildInsuranceClaimStampPayload(fields, request, doc.documentType, {
    consentTarget: doc.documentType === 'consent_form' ? 'insured' : null,
  })
  const stamped = await stampPdf(template, fields, payload.values, payload.signaturePngByFieldKey)
  const outPdf = path.join(OUT, `${doc.key}.stamped.pdf`)
  await writeFile(outPdf, stamped)
  await renderPng(outPdf, V4, doc.key, 150)

  const placementRows = []
  const consentRows = []
  for (const field of fields) {
    const fieldKey = field.fieldKey
    const pls = field.placements ?? []
    const rawVal = payload.values[fieldKey]
    if (field.fieldType === 'checkbox' && field.dataMapping?.consentChoice === true) {
      const checked = pls.filter((p) => isCheckboxPlacementChecked(p, rawVal))
      consentRows.push({ fieldKey, checkedCount: checked.length, values: rawVal ?? null })
    }
    for (const p of pls) {
      const include =
        field.fieldType === 'checkbox'
          ? isCheckboxPlacementChecked(p, rawVal)
          : rawVal != null && String(rawVal).trim() !== ''
      if (!include && field.fieldType !== 'text') continue
      if (field.fieldType === 'text' && (rawVal == null || String(rawVal).trim() === '')) continue
      placementRows.push({
        fieldKey,
        page: p.page ?? 0,
        x: p.x,
        y: p.y,
        width: p.width ?? 12,
        height: p.height ?? 12,
        positionAnchor: p.positionAnchor ?? null,
        kind: field.fieldType,
      })
    }
  }
  summary.placementsByDoc[doc.key] = placementRows
  summary.consentChecksByDoc[doc.key] = consentRows

  const placementCount = fields.reduce((n, f) => n + (f.placements?.length ?? 0), 0)
  return { key: doc.key, fields: fields.length, placements: placementCount, outPdf }
}

async function main() {
  await mkdir(OUT, { recursive: true })
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'mixed' })
  const summary = { placementsByDoc: {}, consentChecksByDoc: {} }
  const results = []
  for (const doc of DOCS) {
    results.push(await runOne(doc, request, summary))
  }
  const summaryPath = path.join(OUT, 'placement-summary.json')
  await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`)
  await writeFile(path.join(OUT, 'summary.json'), `${JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2)}\n`)
  try {
    await execFileAsync(PYTHON, [OVERLAP_SCRIPT])
    await execFileAsync(PYTHON, [FIELD_AUDIT_SCRIPT])
    await execFileAsync(PYTHON, [OVERLAY_SCRIPT])
  } catch (err) {
    console.warn('QA python script:', err.message)
  }
  const overlapRaw = await readFile(path.join(OUT, 'overlap-report.json'), 'utf8').catch(() => '{}')
  const overlap = JSON.parse(overlapRaw)
  console.log(
    JSON.stringify(
      {
        results,
        overlapCount: overlap.overlaps?.length ?? -1,
        outOfPage: overlap.outOfPage?.length ?? -1,
        duplicateConsent: overlap.duplicateConsentChecks?.length ?? -1,
      },
      null,
      2,
    ),
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})