import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { buildInsuranceClaimStampPayload } from './buildInsuranceClaimStampPayload.js'
import { buildVirtualClaimRequestForPresetTest } from './claimFieldPresetVirtualRequest.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'
import {
  resolveInsuranceClaimFieldValues,
  shouldSuppressMedicalAidOnClaimForm,
  shouldSuppressOtherInsuranceOnClaimForm,
} from './claimFieldValueResolver.js'
import {
  isCheckboxPlacementChecked,
  placementCheckedValue,
} from '../pdf-engine/renderer/checkboxStampLogic.js'
import { resolvePlacementStampText } from '../pdf-engine/renderer/resolvePlacementStampText.js'

const PRESET_IDS = [
  'hyundai-marine.claim_form.v1',
  'hyundai-marine.consent_form.v1',
  'meritz-fire.claim_form.v1',
  'meritz-fire.consent_form.v1',
]

/** claimType !== traffic 이면 resolver 가 공란으로 두는 교통 전용 체크박스 */
const PLANNER_SMS_VIRTUAL_UNCHECKED_KEYS = new Set([
  'claim_planner_sms',
  'claim_planner_sms_yes',
  'claim_planner_sms_no',
])

const TRAFFIC_ONLY_CLAIM_CHECKBOX_KEYS = new Set([
  'claim_vehicle_seat',
  'claim_vehicle_seat_other',
  'claim_vehicle_number',
  'claim_motorcycle',
  'claim_motorcycle_owner',
  'claim_auto_insurance',
  'claim_auto_insurance_yes',
  'claim_auto_insurance_no',
  'claim_auto_insurer',
  'claim_auto_manager',
  'claim_auto_phone',
  'claim_traffic_accident',
  'claim_vehicle_driver',
  'claim_vehicle_passenger',
])

/** 가상 미리보기에서 추가접수·이전 사고접수번호·일부청구 텍스트는 의도적으로 공란 */
function isQaVirtualPreviewIntentionallyEmptyTextField(field) {
  if (String(field.fieldType ?? 'text') !== 'text') return false
  const haystack = `${field.fieldKey ?? ''} ${field.label ?? ''}`
  if (/intake_additional|추가접수/.test(haystack)) return true
  if (/claim_partial|일부청구/.test(haystack)) return true
  return false
}

function assertNonEmptyResolved(field, fullValue) {
  const textOutput = field.textOutput ?? { mode: 'text' }
  const mode = textOutput.mode ?? 'text'
  const placements = field.placements ?? []
  if (placements.length === 0) {
    assert.ok(String(fullValue ?? '').trim() !== '', `empty value for ${field.fieldKey}`)
    return
  }
  if (mode === 'text' && placements.length === 1) {
    assert.ok(String(fullValue ?? '').trim() !== '', `empty value for ${field.fieldKey}`)
    return
  }
  let anyStamped = false
  for (const placement of placements) {
    const slice = resolvePlacementStampText(fullValue, field, placement)
    if (String(slice).trim() !== '') {
      anyStamped = true
    }
  }
  assert.ok(anyStamped, `no stamped segment for ${field.fieldKey}`)
}

for (const presetId of PRESET_IDS) {
  test(`프리셋 라운드트립 — ${presetId}`, async () => {
    const preset = await loadClaimFieldPresetById(presetId)
    const fields = normalizePresetFields(preset.fields)
    const documentType = preset.documentType === 'consent_form' ? 'consent_form' : 'claim_form'
    const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
    // 질병이면 사고일시·장소를 찍지 않으므로, 사고 필드까지 검증하려면 상해로 고정한다.
    request.claimData = { ...request.claimData, claimType: 'injury' }
    const claimType = String(request.claimData?.claimType ?? '').trim()

    const resolved = resolveInsuranceClaimFieldValues(fields, request, {
      documentType,
      consentTarget: documentType === 'consent_form' ? 'insured' : null,
    })
    const payload = await buildInsuranceClaimStampPayload(fields, request, documentType, {
      consentTarget: documentType === 'consent_form' ? 'insured' : null,
      qaInjectVirtualSignatures: true,
    })

    for (const field of fields) {
      const fieldType = String(field.fieldType ?? 'text')
      const key = field.fieldKey
      if (documentType === 'consent_form' && fieldType !== 'checkbox' && fieldType !== 'signature') {
        const personKey = field.dataMapping?.customerFieldKey
        if (field.dataMapping?.dataSourceType !== 'customer' || personKey !== 'name') {
          continue
        }
      }
      if (fieldType === 'signature') {
        assert.ok(
          payload.signaturePngByFieldKey[key]?.length > 0,
          `missing QA signature for ${key}`,
        )
        const png = payload.signaturePngByFieldKey[key]
        const pdf = await PDFDocument.create()
        await assert.doesNotReject(() => pdf.embedPng(png), `invalid signature PNG for ${key}`)
        continue
      }
      if (fieldType === 'checkbox') {
        const raw = payload.values[key]
        const placements = field.placements ?? []
        const checked = placements.filter((p) => isCheckboxPlacementChecked(raw, p))
        if (field.dataMapping?.consentChoice === true) {
          assert.equal(checked.length, 1, `${key} consent must check exactly one placement`)
          continue
        }
        if (/^claim_type_(disease|traffic)$/.test(String(key))) {
          continue
        }
        if (claimType !== 'traffic' && TRAFFIC_ONLY_CLAIM_CHECKBOX_KEYS.has(String(key))) {
          continue
        }
        if (
          documentType === 'claim_form' &&
          shouldSuppressOtherInsuranceOnClaimForm(key, field, fields)
        ) {
          continue
        }
        if (documentType === 'claim_form' && shouldSuppressMedicalAidOnClaimForm(key, field, fields)) {
          continue
        }
        if (
          documentType === 'claim_form' &&
          PLANNER_SMS_VIRTUAL_UNCHECKED_KEYS.has(String(key)) &&
          !String(raw ?? '').trim()
        ) {
          continue
        }
        if (placements.length > 0) {
          assert.ok(checked.length >= 1, `${key} checkbox must have at least one checked placement`)
        }
        continue
      }
      if (field.dataMapping?.dataSourceType === 'customer') {
        assert.ok(String(resolved[key] ?? '').trim() !== '', `empty customer-mapped ${key}`)
        continue
      }
      if (/guardian|법정대리인/.test(`${key} ${field.label ?? ''}`) && field.required !== true) {
        if (!String(resolved[key] ?? '').trim()) continue
      }
      if (claimType !== 'traffic' && TRAFFIC_ONLY_CLAIM_CHECKBOX_KEYS.has(String(key))) {
        continue
      }
      if (
        documentType === 'claim_form' &&
        shouldSuppressOtherInsuranceOnClaimForm(key, field, fields)
      ) {
        continue
      }
      if (documentType === 'claim_form' && shouldSuppressMedicalAidOnClaimForm(key, field, fields)) {
        continue
      }
      if (isQaVirtualPreviewIntentionallyEmptyTextField(field)) {
        assert.equal(
          String(resolved[key] ?? '').trim(),
          '',
          `non-empty value for ${key} (QA virtual preview keeps additional intake / partial claim text empty)`,
        )
        continue
      }
      assertNonEmptyResolved(field, resolved[key])
    }
  })
}

test('청구서 — 의료급여 수급권자 체크는 PDF 출력 공란(체크 0개)', async () => {
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const medical = fields.find((f) => f.fieldKey === 'claim_medical_aid')
  assert.ok(medical)
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'claim_form')
  const raw = payload.values.claim_medical_aid
  assert.equal(String(raw ?? '').trim(), '')
  const checked = medical.placements.filter((p) => isCheckboxPlacementChecked(raw, p))
  assert.equal(checked.length, 0)
})

test('동의서 프리셋 — 선택형 필드는 agree만 체크·disagree placement 0', async () => {
  const consentPresetIds = ['hyundai-marine.consent_form.v1', 'meritz-fire.consent_form.v1']
  for (const presetId of consentPresetIds) {
    const preset = await loadClaimFieldPresetById(presetId)
    const fields = normalizePresetFields(preset.fields)
    const request = buildVirtualClaimRequestForPresetTest({}, fields)
    const payload = await buildInsuranceClaimStampPayload(fields, request, 'consent_form', {
      consentTarget: 'insured',
    })

    for (const field of fields) {
      if (field.fieldType !== 'checkbox') continue
      const isChoice =
        field.dataMapping?.consentChoice === true ||
        (field.placements ?? []).some((p) => placementCheckedValue(p) === 'agree') &&
          (field.placements ?? []).some((p) => placementCheckedValue(p) === 'disagree')
      if (!isChoice) continue

      const raw = payload.values[field.fieldKey]
      const placements = field.placements ?? []
      const checked = placements.filter((p) => isCheckboxPlacementChecked(raw, p))
      const disagreeChecked = placements.filter(
        (p) => placementCheckedValue(p) === 'disagree' && isCheckboxPlacementChecked(raw, p),
      )
      assert.equal(disagreeChecked.length, 0, `${presetId} ${field.fieldKey} must not check disagree`)
      assert.equal(checked.length, 1, `${presetId} ${field.fieldKey} must check exactly one (agree)`)
      assert.equal(placementCheckedValue(checked[0]), 'agree')
    }
  }
})