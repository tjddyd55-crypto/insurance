import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { stampPdf } from '../pdf-engine/renderer/stampPdf.js'
import {
  buildInsuranceClaimStampPayload,
  loadInsuranceClaimSignaturePngs,
} from './buildInsuranceClaimStampPayload.js'
import {
  buildQaSignaturePngByFieldKey,
  buildVirtualClaimRequestForPresetTest,
} from './claimFieldPresetVirtualRequest.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'

test('QA 가상 서명 PNG 는 pdf-lib embed 에 성공한다', async () => {
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const byKey = buildQaSignaturePngByFieldKey(fields)
  const png = byKey.signature_insured
  assert.ok(png?.length > 200, 'signature PNG too small')
  const pdf = await PDFDocument.create()
  const img = await pdf.embedPng(png)
  assert.ok(img.width > 0 && img.height > 0)
})

test('loadInsuranceClaimSignaturePngs — insured·guardian 역할 매핑', async () => {
  const preset = await loadClaimFieldPresetById('meritz-fire.consent_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const fromStorage = await loadInsuranceClaimSignaturePngs(fields, request.signatureData, 'insured')
  assert.ok(fromStorage.consent_p3_signature_insured?.length > 0)
  assert.ok(fromStorage.consent_p3_signature_guardian_1?.length > 0)
})

test('stampPdf — 가상 서명 주입 시 PDF 에 이미지가 들어간다', async () => {
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  const fields = normalizePresetFields(preset.fields).filter((f) => f.fieldKey === 'signature_insured')
  const request = buildVirtualClaimRequestForPresetTest({}, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'claim_form', {
    qaInjectVirtualSignatures: true,
  })
  // 외부 로컬 파일 대신 A4 빈 템플릿을 생성해 어느 환경(CI 포함)에서도 동일하게 검증한다.
  const blank = await PDFDocument.create()
  blank.addPage([595.28, 841.89])
  const template = Buffer.from(await blank.save())
  const plain = await stampPdf(template, fields, {}, {})
  const stamped = await stampPdf(template, fields, {}, payload.signaturePngByFieldKey)
  assert.ok(stamped.length > plain.length, 'stamped PDF should grow when signature image is embedded')
})
test('case stamping applies the contractor signature only to the contractor consent copy', async () => {
  const { loadInsuranceClaimSignaturePngs } = await import('./buildInsuranceClaimStampPayload.js')
  const fields = [{ fieldType: 'signature', fieldKey: 'signature_insured' }]
  const signatures = {
    insuredSignature: { inlinePngBase64: Buffer.from('insured-fixture').toString('base64') },
    contractorSignature: { inlinePngBase64: Buffer.from('contractor-fixture').toString('base64') },
  }
  const scope = { caseCommon: { contractorMode: 'different', beneficiaryMode: 'contractor' } }
  const [insured, contractor] = await Promise.all([
    loadInsuranceClaimSignaturePngs(fields, signatures, 'insured', scope),
    loadInsuranceClaimSignaturePngs(fields, signatures, 'contractor', scope),
  ])
  assert.equal(insured.signature_insured.toString(), 'insured-fixture')
  assert.equal(contractor.signature_insured.toString(), 'contractor-fixture')
  const mapped = await loadInsuranceClaimSignaturePngs(
    [{ fieldType: 'signature', fieldKey: 'signature_beneficiary' }], signatures, null, scope)
  assert.equal(mapped.signature_beneficiary.toString(), 'contractor-fixture')
})
