import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { buildInsuranceClaimStampPayload } from './buildInsuranceClaimStampPayload.js'
import { buildVirtualClaimRequestForPresetTest } from './claimFieldPresetVirtualRequest.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'
import { resolveInsuranceClaimFieldValues } from './claimFieldValueResolver.js'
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
      assertNonEmptyResolved(field, resolved[key])
    }
  })
}

test('체크박스 단일 선택 — yes만 저장 시 yes placement 하나만 체크', async () => {
  const preset = await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const medical = fields.find((f) => f.fieldKey === 'claim_medical_aid')
  assert.ok(medical)
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'claim_form')
  const raw = payload.values.claim_medical_aid
  const checked = medical.placements.filter((p) => isCheckboxPlacementChecked(raw, p))
  assert.equal(checked.length, 1)
  assert.equal(placementCheckedValue(checked[0]), 'yes')
})

test('동의 선택 agree/disagree — 폼 저장 키로 resolve', async () => {
  const preset = await loadClaimFieldPresetById('hyundai-marine.consent_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const agreeRequest = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const disagreeRequest = buildVirtualClaimRequestForPresetTest({ consentAgree: 'none' }, fields)

  const agreePayload = await buildInsuranceClaimStampPayload(fields, agreeRequest, 'consent_form', {
    consentTarget: 'insured',
  })
  const disagreePayload = await buildInsuranceClaimStampPayload(fields, disagreeRequest, 'consent_form', {
    consentTarget: 'insured',
  })

  const choice = fields.find((f) => f.dataMapping?.consentChoice === true)
  assert.ok(choice)
  const agreeChecked = choice.placements.filter((p) =>
    isCheckboxPlacementChecked(agreePayload.values[choice.fieldKey], p),
  )
  assert.equal(agreeChecked.length, 1)
  assert.equal(placementCheckedValue(agreeChecked[0]), 'agree')

  const disagreeChecked = choice.placements.filter((p) =>
    isCheckboxPlacementChecked(disagreePayload.values[choice.fieldKey], p),
  )
  assert.equal(disagreeChecked.length, 0)
})