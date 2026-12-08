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
import { PDFDocument } from 'pdf-lib'
import { isCheckboxPlacementChecked } from '../../server/pdf-engine/renderer/checkboxStampLogic.js'
import { resolvePlacementStampText } from '../../server/pdf-engine/renderer/resolvePlacementStampText.js'

const execFileAsync = promisify(execFile)
const OUT = '/workspace/t907-qa/pdf/363'
const QA_VERSION = process.env.CLAIM_PDF_QA_VERSION ?? 'v7'
const VOUT = `${OUT}/${QA_VERSION}`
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

async function signaturePngEmbeddable(buf) {
  if (!buf?.length) return false
  try {
    const pdf = await PDFDocument.create()
    await pdf.embedPng(buf)
    return true
  } catch {
    return false
  }
}

async function isFieldStamped(field, rawVal, payload, templateBytes) {
  const fieldType = field.fieldType
  if (fieldType === 'signature') {
    const buf = payload.signaturePngByFieldKey[field.fieldKey]
    if (!(await signaturePngEmbeddable(buf))) return false
    const pls = field.placements ?? []
    return pls.length > 0
  }
  if (fieldType === 'checkbox') {
    const pls = field.placements ?? []
    if (pls.length === 0) {
      return rawVal != null && String(rawVal).trim() !== ''
    }
    return pls.some((p) => isCheckboxPlacementChecked(rawVal, p))
  }
  if (field.dataMapping?.dataSourceType === 'customer') {
    return rawVal != null && String(rawVal).trim() !== ''
  }
  const pls = field.placements ?? []
  if (pls.length === 0) {
    return rawVal != null && String(rawVal).trim() !== ''
  }
  return pls.some((p) => String(resolvePlacementStampText(rawVal ?? '', field, p)).trim() !== '')
}

async function runOne(doc, summary, stampedAudit) {
  const preset = await loadClaimFieldPresetById(doc.presetId)
  const fields = normalizePresetFields(preset.fields)
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const template = await readFile(doc.pdf)
  const payload = await buildInsuranceClaimStampPayload(fields, request, doc.documentType, {
    consentTarget: doc.documentType === 'consent_form' ? 'insured' : null,
    qaInjectVirtualSignatures: true,
  })
  const stamped = await stampPdf(template, fields, payload.values, payload.signaturePngByFieldKey)
  const outPdf = path.join(OUT, `${doc.key}.stamped.pdf`)
  await writeFile(outPdf, stamped)
  await renderPng(outPdf, VOUT, doc.key, 150)

  const placementRows = []
  const consentRows = []
  const fieldRows = []
  for (const field of fields) {
    const fieldKey = field.fieldKey
    const pls = field.placements ?? []
    const rawVal = payload.values[fieldKey]
    const stampedOk = await isFieldStamped(field, rawVal, payload, template)
    let reason = null
    if (!stampedOk && field.fieldType === 'checkbox' && field.dataMapping?.consentChoice === true) {
      reason = 'consent fail-closed when unset (expected in mixed mode only)'
    }
    if (
      !stampedOk &&
      doc.documentType === 'consent_form' &&
      field.fieldType === 'text' &&
      field.dataMapping?.customerFieldKey !== 'name' &&
      field.dataMapping?.dataSourceType !== 'customer'
    ) {
      reason = 'consent_form manual text blanking (by design; name only)'
    }
    if (
      !stampedOk &&
      doc.documentType === 'consent_form' &&
      field.fieldType === 'text' &&
      field.dataMapping?.customerFieldKey &&
      field.dataMapping.customerFieldKey !== 'name'
    ) {
      reason = 'consent_form customer field blanking (by design; name only)'
    }
    fieldRows.push({
      document: doc.key,
      fieldKey,
      fieldType: field.fieldType,
      stamped: stampedOk,
      ...(reason ? { reason } : {}),
    })
    if (field.fieldType === 'checkbox' && field.dataMapping?.consentChoice === true) {
      const checked = pls.filter((p) => isCheckboxPlacementChecked(rawVal, p))
      consentRows.push({ fieldKey, checkedCount: checked.length, values: rawVal ?? null })
    }
    for (const p of pls) {
      const include =
        field.fieldType === 'checkbox'
          ? isCheckboxPlacementChecked(rawVal, p)
          : field.fieldType === 'signature'
            ? stampedOk
            : String(resolvePlacementStampText(rawVal ?? '', field, p)).trim() !== ''
      if (!include) continue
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
  stampedAudit.push(...fieldRows)

  const placementCount = fields.reduce((n, f) => n + (f.placements?.length ?? 0), 0)
  const falseCount = fieldRows.filter((r) => !r.stamped).length
  return { key: doc.key, fields: fields.length, placements: placementCount, outPdf, falseCount }
}

function auditTopRegionLeak(placementRows, pageHeights) {
  const leaks = []
  for (const row of placementRows) {
    if (row.kind === 'checkbox' || row.kind === 'signature') continue
    const ph = pageHeights[row.page ?? 0] ?? 842
    const topFromBottom = ph - row.y - (row.height ?? 12)
    const headerPersonal = /^(contractor_|insured_|claim_policy_number)/.test(String(row.fieldKey ?? ''))
    if (topFromBottom < 90 && !headerPersonal) {
      leaks.push({ fieldKey: row.fieldKey, top: round2(topFromBottom), x: row.x, y: row.y })
    }
  }
  return leaks
}

function round2(n) {
  return Math.round(n * 100) / 100
}

async function main() {
  await mkdir(OUT, { recursive: true })
  await mkdir(VOUT, { recursive: true })
  const summary = { placementsByDoc: {}, consentChecksByDoc: {} }
  const stampedAudit = []
  const results = []
  for (const doc of DOCS) {
    results.push(await runOne(doc, summary, stampedAudit))
  }
  const pageHeights = { 'meritz-fire.claim_form': 842, 'hyundai-marine.claim_form': 841.68 }
  const topLeaks = []
  for (const [docKey, rows] of Object.entries(summary.placementsByDoc)) {
    const company = docKey.split('.')[0]
    const ph =
      docKey === 'hyundai-marine.claim_form'
        ? 841.68
        : docKey === 'meritz-fire.claim_form'
          ? 842
          : 842
    topLeaks.push(...auditTopRegionLeak(rows, { 0: ph }).map((r) => ({ document: docKey, ...r })))
  }
  await writeFile(
    path.join(VOUT, 'top-region-leaks.json'),
    `${JSON.stringify({ thresholdTop: 90, leaks: topLeaks }, null, 2)}\n`,
  )

  await writeFile(
    path.join(VOUT, 'stamped-fields.json'),
    `${JSON.stringify({ generatedAt: new Date().toISOString(), fields: stampedAudit }, null, 2)}\n`,
  )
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