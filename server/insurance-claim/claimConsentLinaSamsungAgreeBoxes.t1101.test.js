/**
 * T1101 — 라이나·삼성 동의서 agree 필드 이중 체크박스(피보험자/수익자) 좌표·스탬프 회귀.
 * tplaudit PDF 중심 좌표(±1.5pt) 기준 — 외부 PDF 경로 의존 없음.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { isCheckboxPlacementChecked, placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'
import { buildInsuranceClaimStampPayload } from './buildInsuranceClaimStampPayload.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'
import { buildVirtualClaimRequestForPresetTest } from './claimFieldPresetVirtualRequest.js'

const TOL_PT = 1.5

const LINA_PRESET_ID = 'lina-life.consent_form.v1'
const SAMSUNG_PRESET_ID = 'samsung-life.consent_form.v1'

/** 피보험자 동의함 / 수익자 동의함 PDF 중심 x (doc131·137 tplaudit) */
const LINA_INSURED_X = 347
const LINA_BENEFICIARY_X = 508
const SAMSUNG_INSURED_X = 418.5
const SAMSUNG_BENEFICIARY_X = 523.4

/** @type {[fieldKey: string, centerY: number][]} */
const LINA_DUAL_AGREE_ROWS = [
  ['consent_p1_agree_1', 349.4],
  ['consent_p1_agree_2', 248.1],
  ['consent_p1_agree_3', 142.6],
  ['consent_p2_agree_1', 269.6],
  ['consent_p2_agree_2', 170.6],
  ['consent_p2_agree_3', 75.4],
  ['consent_p3_agree_1', 490.6],
  ['consent_p3_agree_2', 440.1],
  ['consent_p3_agree_3', 335.6],
]

/** consent_p1_agree_1(예/아니오) 제외 11개 */
/** @type {[fieldKey: string, centerY: number][]} */
const SAMSUNG_DUAL_AGREE_ROWS = [
  ['consent_p1_agree_2', 428.4],
  ['consent_p1_agree_3', 367.5],
  ['consent_p1_agree_4', 283.9],
  ['consent_p2_agree_1', 699.9],
  ['consent_p2_agree_2', 641.0],
  ['consent_p2_agree_3', 559.5],
  ['consent_p2_agree_4', 183.2],
  ['consent_p2_agree_5', 101.8],
  ['consent_p3_agree_1', 563.8],
  ['consent_p3_agree_2', 517.8],
  ['consent_p3_agree_3', 436.2],
]

const SAMSUNG_P1_YES_CENTER = { x: 483.9, y: 658.0 }
/** '예' 오른쪽 약 34pt — 아니오 박스 중심(회귀 시 agree_1이 여기로 밀리면 실패) */
const SAMSUNG_P1_NO_CENTER_X = SAMSUNG_P1_YES_CENTER.x + 34

/**
 * @param {{ x?: number, y?: number, width?: number, height?: number }} placement
 */
function placementCenter(placement) {
  const x = Number(placement.x ?? 0)
  const y = Number(placement.y ?? 0)
  const w = Number(placement.width ?? 0)
  const h = Number(placement.height ?? 0)
  return { cx: x + w / 2, cy: y + h / 2 }
}

/**
 * @param {number} a
 * @param {number} b
 */
function near(a, b, label) {
  assert.ok(
    Math.abs(a - b) <= TOL_PT,
    `${label}: expected ${b} ±${TOL_PT}, got ${a}`,
  )
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} fields
 * @param {string} fieldKey
 */
function fieldByKey(fields, fieldKey) {
  const field = fields.find((f) => f.fieldKey === fieldKey)
  assert.ok(field, `missing field ${fieldKey}`)
  return field
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec} field
 * @param {number} insuredX
 * @param {number} beneficiaryX
 * @param {number} centerY
 * @param {string} context
 */
function assertDualInsuredBeneficiaryPlacements(field, insuredX, beneficiaryX, centerY, context) {
  const placements = Array.isArray(field.placements) ? field.placements : []
  assert.equal(
    placements.length,
    2,
    `${context} ${field.fieldKey}: expected 2 placements, got ${placements.length}`,
  )

  const centers = placements.map((p) => placementCenter(p))
  const insuredHit = centers.find(
    (c) => Math.abs(c.cx - insuredX) <= TOL_PT && Math.abs(c.cy - centerY) <= TOL_PT,
  )
  const beneficiaryHit = centers.find(
    (c) => Math.abs(c.cx - beneficiaryX) <= TOL_PT && Math.abs(c.cy - centerY) <= TOL_PT,
  )
  assert.ok(
    insuredHit,
    `${context} ${field.fieldKey}: no placement near insured agree (${insuredX}, ${centerY})`,
  )
  assert.ok(
    beneficiaryHit,
    `${context} ${field.fieldKey}: no placement near beneficiary agree (${beneficiaryX}, ${centerY})`,
  )
}

/**
 * @param {string} agreeFieldKey
 */
function disagreeKeyFromAgreeKey(agreeFieldKey) {
  return agreeFieldKey.replace(/_agree_/, '_disagree_')
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} fields
 * @param {string} presetId
 */
async function loadConsentFields(presetId) {
  const preset = await loadClaimFieldPresetById(presetId)
  return normalizePresetFields(preset.fields)
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} fields
 */
async function consentAgreeStampValues(fields) {
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: true }, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'consent_form', {
    consentTarget: 'insured',
  })
  return payload.values
}

test('lina-life.consent_form.v1 — dual agree placement centers (T1101)', async () => {
  const fields = await loadConsentFields(LINA_PRESET_ID)
  for (const [key, y] of LINA_DUAL_AGREE_ROWS) {
    const field = fieldByKey(fields, key)
    assertDualInsuredBeneficiaryPlacements(
      field,
      LINA_INSURED_X,
      LINA_BENEFICIARY_X,
      y,
      LINA_PRESET_ID,
    )
  }
})

test('samsung-life.consent_form.v1 — dual agree placement centers (T1101)', async () => {
  const fields = await loadConsentFields(SAMSUNG_PRESET_ID)
  for (const [key, y] of SAMSUNG_DUAL_AGREE_ROWS) {
    const field = fieldByKey(fields, key)
    assertDualInsuredBeneficiaryPlacements(
      field,
      SAMSUNG_INSURED_X,
      SAMSUNG_BENEFICIARY_X,
      y,
      SAMSUNG_PRESET_ID,
    )
  }
})

test('samsung-life.consent_form.v1 — consent_p1_agree_1 예 박스 단일 placement (T1101)', async () => {
  const fields = await loadConsentFields(SAMSUNG_PRESET_ID)
  const field = fieldByKey(fields, 'consent_p1_agree_1')
  const placements = field.placements ?? []
  assert.equal(placements.length, 1, 'consent_p1_agree_1 must have exactly one placement')
  const { cx, cy } = placementCenter(placements[0])
  near(cx, SAMSUNG_P1_YES_CENTER.x, 'consent_p1_agree_1 center x (예)')
  near(cy, SAMSUNG_P1_YES_CENTER.y, 'consent_p1_agree_1 center y (예)')
  const distYes = Math.abs(cx - SAMSUNG_P1_YES_CENTER.x)
  const distNo = Math.abs(cx - SAMSUNG_P1_NO_CENTER_X)
  assert.ok(
    distYes < distNo,
    `consent_p1_agree_1 center x=${cx} must be closer to 예(${SAMSUNG_P1_YES_CENTER.x}) than 아니오(${SAMSUNG_P1_NO_CENTER_X})`,
  )
})

test('lina-life.consent_form.v1 — 동의 스탬프 시 agree 양칸 체크·disagree 미체크 (T1101)', async () => {
  const fields = await loadConsentFields(LINA_PRESET_ID)
  const values = await consentAgreeStampValues(fields)

  for (const [agreeKey] of LINA_DUAL_AGREE_ROWS) {
    const agreeField = fieldByKey(fields, agreeKey)
    const raw = values[agreeKey]
    for (const placement of agreeField.placements ?? []) {
      assert.equal(
        isCheckboxPlacementChecked(raw, placement),
        true,
        `${agreeKey}: expected checked placement at center ${JSON.stringify(placementCenter(placement))}`,
      )
    }

    const disagreeKey = disagreeKeyFromAgreeKey(agreeKey)
    const disagreeField = fieldByKey(fields, disagreeKey)
    const disagreeRaw = values[disagreeKey]
    for (const placement of disagreeField.placements ?? []) {
      assert.equal(
        placementCheckedValue(placement),
        'disagree',
        `${disagreeKey}: placement checkedValue must be disagree`,
      )
      assert.equal(
        isCheckboxPlacementChecked(disagreeRaw, placement),
        false,
        `${disagreeKey}: must not stamp disagree box when consentAgree true`,
      )
    }
  }
})

test('samsung-life.consent_form.v1 — 동의 스탬프 시 agree 양칸 체크·disagree 미체크·p1 예 (T1101)', async () => {
  const fields = await loadConsentFields(SAMSUNG_PRESET_ID)
  const values = await consentAgreeStampValues(fields)

  const p1Agree = fieldByKey(fields, 'consent_p1_agree_1')
  const p1Raw = values.consent_p1_agree_1
  for (const placement of p1Agree.placements ?? []) {
    assert.equal(
      isCheckboxPlacementChecked(p1Raw, placement),
      true,
      'consent_p1_agree_1 must be checked on agree output',
    )
  }

  for (const [agreeKey] of SAMSUNG_DUAL_AGREE_ROWS) {
    const agreeField = fieldByKey(fields, agreeKey)
    const raw = values[agreeKey]
    for (const placement of agreeField.placements ?? []) {
      assert.equal(
        isCheckboxPlacementChecked(raw, placement),
        true,
        `${agreeKey}: expected both placements checked`,
      )
    }

    const disagreeKey = disagreeKeyFromAgreeKey(agreeKey)
    const disagreeField = fieldByKey(fields, disagreeKey)
    const disagreeRaw = values[disagreeKey]
    for (const placement of disagreeField.placements ?? []) {
      assert.equal(placementCheckedValue(placement), 'disagree')
      assert.equal(
        isCheckboxPlacementChecked(disagreeRaw, placement),
        false,
        `${disagreeKey}: must not stamp disagree when consentAgree true`,
      )
    }
  }
})