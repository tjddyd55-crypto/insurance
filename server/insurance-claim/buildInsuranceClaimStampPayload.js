import { placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'
import { resolveInsuranceClaimFieldValues } from './claimFieldValueResolver.js'
import {
  isDisagreeConsentPlacement,
  resolveConsentCheckboxValues,
} from './resolveConsentCheckboxValues.js'
import { getClaimRequestAttachmentObject } from './storage/claimRequestAttachmentStorage.js'
import { buildQaSignaturePngByFieldKey } from './claimFieldPresetVirtualRequest.js'
import {
  canonicalClaimSignerRole,
  isInsuredMinorAtKstToday,
  signatureDataKeyForRole,
  signatureRoleFromFieldSpec,
} from './claimSignerRoles.js'
import { assertSignatureStorageKeyForRequest } from './claimSignatureUtils.js'

function isContractorSignatureField(field) {
  const key = String(field.fieldKey ?? '')
  const mapping = field.dataMapping ?? {}
  if (mapping.useSecondaryCustomer === true) {
    return true
  }
  return /contractor|secondary|계약자/i.test(key)
}

/**
 * @deprecated 테스트 호환 — 운영 경로는 resolveConsentCheckboxValues 사용.
 * 동의서 PDF — 레거시: checkbox 전체 체크. 신규 프리셋·#363 이후 사용 금지.
 */
function isLegacyConsentCheckboxField(field) {
  const mapping = field.dataMapping ?? {}
  if (mapping.consentChoice === true) return false
  const placements = Array.isArray(field.placements) ? field.placements : []
  const checkedValues = new Set(
    placements.map((p) => placementCheckedValue(p)).filter((v) => v != null && String(v).trim() !== ''),
  )
  if (checkedValues.has('agree') && checkedValues.has('disagree')) return false
  return true
}

export function applyConsentFormCheckboxValues(fields, values) {
  const out = { ...values }
  for (const field of fields) {
    if (field.fieldType !== 'checkbox') {
      continue
    }
    if (!isLegacyConsentCheckboxField(field)) {
      continue
    }
    const key = String(field.fieldKey ?? '')
    if (!key) {
      continue
    }
    const placements = Array.isArray(field.placements) ? field.placements : []
    if (placements.length === 0) {
      out[key] = 'true'
      continue
    }
    const checkedValues = [
      ...new Set(
        placements
          .filter((placement) => !isDisagreeConsentPlacement(field, placement))
          .map((placement) => {
            const value = placementCheckedValue(placement)
            return value != null && String(value).trim() !== '' ? String(value).trim() : 'true'
          }),
      ),
    ]
    if (checkedValues.length === 0) {
      continue
    }
    if (checkedValues.length === 1) {
      out[key] = checkedValues[0]
    } else {
      out[key] = JSON.stringify(checkedValues)
    }
  }
  return out
}

/**
 * @param {object} signatureData
 * @param {import('./claimSignerRoles.js').ClaimSignerRole|null} role
 */
function metaForSignerRole(signatureData, role) {
  if (!role) return null
  const primary = signatureData?.[signatureDataKeyForRole(role)] ?? null
  if (primary) return primary
  if (role === 'guardian2') {
    return signatureData?.guardian2Signature ?? signatureData?.guardianSignature ?? null
  }
  if (role === 'guardian' || role === 'joint_custody') {
    return signatureData?.[signatureDataKeyForRole(role)] ?? null
  }
  if (role === 'insured') return signatureData?.insuredSignature ?? null
  if (role === 'contractor') return signatureData?.contractorSignature ?? null
  return null
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} fields
 * @param {object} signatureData
 * @param {'insured'|'contractor'|null} [consentTarget]
 * @param {{ claimRequestId?: number|string, storageUserId?: string|number, documentType?: 'claim_form' | 'consent_form', caseCommon?: object, companyOverrides?: object }} [scope]
 */
export async function loadInsuranceClaimSignaturePngs(fields, signatureData, consentTarget = null, scope = {}) {
  const docHasGuardianSig = fields.some((f) =>
    ['guardian', 'guardian2', 'joint_custody'].includes(signatureRoleFromFieldSpec(f)),
  )
  const docHasBeneficiarySig = fields.some((f) => signatureRoleFromFieldSpec(f) === 'beneficiary')
  /** @type {Record<string, Buffer>} */
  const signaturePngByFieldKey = {}
  const insured = signatureData?.insuredSignature ?? null
  const contractor = signatureData?.contractorSignature ?? null
  const guardian = signatureData?.guardianSignature ?? null

  for (const field of fields) {
    if (field.fieldType !== 'signature') {
      continue
    }
    const fieldKey = String(field.fieldKey ?? '').trim()
    if (!fieldKey) {
      continue
    }
    const role = signatureRoleFromFieldSpec(field)
    const consentRole = consentTarget && (!role || role === 'insured') ? consentTarget : role
    const canonicalRole = scope?.caseCommon
      ? canonicalClaimSignerRole(scope.caseCommon, scope.companyOverrides, consentRole ?? 'insured')
      : role
    let meta = scope?.caseCommon
      ? signatureData?.[signatureDataKeyForRole(canonicalRole)] ?? null
      : metaForSignerRole(signatureData, canonicalRole)

    if (scope?.documentType === 'claim_form' && role === 'insured' && scope?.caseCommon) {
      const common = scope.caseCommon
      const minor = isInsuredMinorAtKstToday(common?.insured?.ssn, common?.insured?.birthDate)
      if (minor && !docHasGuardianSig && !docHasBeneficiarySig && signatureData?.guardianSignature) {
        meta = signatureData.guardianSignature
      } else if (!docHasBeneficiarySig) {
        const beneficiaryMode =
          scope.companyOverrides?.beneficiary?.mode ?? common?.beneficiaryMode ?? 'insured'
        const hasManualBeneficiaryNameField = fields.some((f) => {
          if (f.fieldType === 'signature') return false
          const fk = String(f.fieldKey ?? '')
          if (fk !== 'claim_applicant_name' && fk !== 'claim_beneficiary_name') return false
          if (!/수익자\s*성명/.test(String(f.label ?? ''))) return false
          return (f.dataMapping ?? {}).dataSourceType === 'manual'
        })
        if (beneficiaryMode !== 'insured' && hasManualBeneficiaryNameField) {
          const benefRole = canonicalClaimSignerRole(common, scope.companyOverrides, 'beneficiary')
          meta =
            signatureData?.[signatureDataKeyForRole(benefRole)] ?? signatureData?.insuredSignature ?? null
        }
      }
    }

    if (!meta && !scope?.caseCommon) {
      const label = String(field.label ?? '')
      const isGuardianSig = /guardian|법정|대리인|joint_custody|공동친권/i.test(`${fieldKey} ${label}`)
      if (isGuardianSig) {
        if (/guardian_?2|guardian2/i.test(`${fieldKey} ${label}`)) {
          meta = signatureData?.guardian2Signature ?? guardian ?? null
        } else if (guardian) {
          meta = guardian
        }
      } else if (consentTarget === 'contractor') {
        meta = contractor
      } else if (consentTarget === 'insured') {
        meta = insured
      } else if (!isGuardianSig) {
        meta = isContractorSignatureField(field) ? contractor : insured
      } else if (isGuardianSig) {
        meta = null
      }
    }
    const inlineBase64 = String(meta?.inlinePngBase64 ?? '').trim()
    if (inlineBase64) {
      try {
        signaturePngByFieldKey[fieldKey] = Buffer.from(inlineBase64, 'base64')
        continue
      } catch {
        /* fall through to storage */
      }
    }
    const storageKey = String(meta?.storageKey ?? '').trim()
    if (!storageKey) {
      continue
    }
    if (scope?.claimRequestId != null && scope?.storageUserId != null) {
      const scoped = assertSignatureStorageKeyForRequest(storageKey, scope.storageUserId, scope.claimRequestId)
      if (!scoped.ok) {
        continue
      }
    }
    try {
      const buf = await getClaimRequestAttachmentObject(storageKey)
      if (buf?.length) {
        signaturePngByFieldKey[fieldKey] = Buffer.from(buf)
      }
    } catch {
      // 누락된 서명 파일은 스킵 — 나머지 필드는 계속 스탬프
    }
  }

  return signaturePngByFieldKey
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} fields
 * @param {object} request
 * @param {'claim_form' | 'consent_form'} documentType
 * @param {{ consentTarget?: 'insured' | 'contractor' | null }} [options]
 */
export async function buildInsuranceClaimStampPayload(fields, request, documentType, options = {}) {
  const consentTarget = options.consentTarget ?? null
  let values = resolveInsuranceClaimFieldValues(fields, request, { documentType, consentTarget })
  if (documentType === 'consent_form') {
    const legacyCheckboxFields = fields.filter(
      (field) => field.fieldType === 'checkbox' && isLegacyConsentCheckboxField(field),
    )
    values = applyConsentFormCheckboxValues(legacyCheckboxFields, values)
    values = resolveConsentCheckboxValues(fields, values, request)
  }
  let signaturePngByFieldKey = await loadInsuranceClaimSignaturePngs(
    fields,
    request.signatureData ?? {},
    documentType === 'consent_form' ? consentTarget : null,
    {
      claimRequestId: request.id,
      storageUserId: request._claimStorageUserId,
      documentType,
      caseCommon: request._caseCommon,
      companyOverrides: request.companyOverrides,
    },
  )
  if (options.qaInjectVirtualSignatures === true) {
    signaturePngByFieldKey = {
      ...buildQaSignaturePngByFieldKey(fields),
      ...signaturePngByFieldKey,
    }
  }
  return { values, signaturePngByFieldKey }
}
