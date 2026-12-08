import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { readFile } from 'node:fs/promises'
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
  const template = await readFile('/workspace/t907-qa/pdf/split/hyundai_claim_form_p1.pdf')
  const plain = await stampPdf(template, fields, {}, {})
  const stamped = await stampPdf(template, fields, {}, payload.signaturePngByFieldKey)
  assert.ok(stamped.length > plain.length, 'stamped PDF should grow when signature image is embedded')
})