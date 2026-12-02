/**
 * Issue #363 — 4개 분리 PDF 가상 스탬프 + PNG (출력: /workspace/t907-qa/pdf/363, 커밋 금지)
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

const execFileAsync = promisify(execFile)
const OUT = '/workspace/t907-qa/pdf/363'
const SPLIT = '/workspace/t907-qa/pdf/split'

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

async function renderPng(pdfPath, outDir, prefix) {
  try {
    await execFileAsync('pdftoppm', ['-png', '-r', '120', pdfPath, path.join(outDir, prefix)])
  } catch {
    console.warn('pdftoppm unavailable — PNG 생략', prefix)
  }
}

async function runOne(doc) {
  const preset = await loadClaimFieldPresetById(doc.presetId)
  const fields = normalizePresetFields(preset.fields)
  const template = await readFile(doc.pdf)
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: true })
  const payload = await buildInsuranceClaimStampPayload(fields, request, doc.documentType, {
    consentTarget: doc.documentType === 'consent_form' ? 'insured' : null,
  })
  const stamped = await stampPdf(template, fields, payload.values, payload.signaturePngByFieldKey)
  const outPdf = path.join(OUT, `${doc.key}.stamped.pdf`)
  await writeFile(outPdf, stamped)
  await renderPng(outPdf, OUT, doc.key)
  const placementCount = fields.reduce((n, f) => n + (f.placements?.length ?? 0), 0)
  return { key: doc.key, fields: fields.length, placements: placementCount, outPdf }
}

async function main() {
  await mkdir(OUT, { recursive: true })
  const results = []
  for (const doc of DOCS) {
    results.push(await runOne(doc))
  }
  const summaryPath = path.join(OUT, 'summary.json')
  await writeFile(summaryPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2)}\n`)
  console.log(JSON.stringify(results, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})