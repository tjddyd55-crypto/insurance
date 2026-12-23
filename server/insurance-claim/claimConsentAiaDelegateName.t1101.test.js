import assert from 'node:assert/strict'
import test from 'node:test'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'
import { resolveInsuranceClaimFieldValues } from './claimFieldValueResolver.js'
import {
  requiredSignersForRequest,
  signatureRoleFromFieldSpec,
} from './claimSignerRoles.js'
import { resolveEffectiveRequestData } from './claimCaseService.js'

const AIA_CONSENT_PRESET_ID = 'aia-life.consent_form.v1'

/** @type {Awaited<ReturnType<typeof loadClaimFieldPresetById>> | null} */
let aiaConsentPreset = null

async function aiaConsentFields() {
  if (!aiaConsentPreset) {
    aiaConsentPreset = await loadClaimFieldPresetById(AIA_CONSENT_PRESET_ID)
  }
  return normalizePresetFields(aiaConsentPreset.fields)
}

/**
 * @param {object} extra
 */
async function resolveAiaConsentValues(extra = {}) {
  const fields = await aiaConsentFields()
  return resolveInsuranceClaimFieldValues(
    fields,
    {
      insuredSnapshot: { name: '피보험자', ssn: '900101-1234567' },
      beneficiarySnapshot: { name: '수익자' },
      contractorSameAsInsured: true,
      ...extra,
    },
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
}

test('AIA consent_p3_signatory_name_3 — case common claimant vs guardian (T1101)', async () => {
  const base = {
    insuredSnapshot: { name: '피보험자' },
    guardianSnapshot: null,
  }

  const selfClaim = await resolveAiaConsentValues({
    ...base,
    _caseCommon: { claimant: null, guardian: null },
  })
  assert.equal(selfClaim.consent_p3_signatory_name_3, '')

  const delegateClaim = await resolveAiaConsentValues({
    ...base,
    _caseCommon: { claimant: { name: '김위임' }, guardian: null },
  })
  assert.equal(delegateClaim.consent_p3_signatory_name_3, '김위임')

  const guardianOnly = await resolveAiaConsentValues({
    ...base,
    guardianSnapshot: { name: '박법정' },
    _caseCommon: { claimant: null, guardian: { name: '박법정' } },
  })
  assert.equal(guardianOnly.consent_p3_signatory_name_3, '')
  assert.equal(guardianOnly.consent_p3_guardian_1_name, '박법정')

  const delegateAndGuardian = await resolveAiaConsentValues({
    ...base,
    guardianSnapshot: { name: '박법정' },
    _caseCommon: {
      claimant: { name: '김위임' },
      guardian: { name: '박법정' },
    },
  })
  assert.equal(delegateAndGuardian.consent_p3_signatory_name_3, '김위임')
  assert.equal(delegateAndGuardian.consent_p3_guardian_1_name, '박법정')
})

test('AIA consent_p3_signatory_name_3 — QA virtual without _caseCommon (T1101)', async () => {
  const withDelegate = await resolveAiaConsentValues({
    delegateSnapshot: { name: '가상대리인' },
  })
  assert.equal(withDelegate.consent_p3_signatory_name_3, '가상대리인')

  const guardianOnlyVirtual = await resolveAiaConsentValues({
    guardianSnapshot: { name: '박법정' },
  })
  assert.equal(guardianOnlyVirtual.consent_p3_signatory_name_3, '')
})

test('AIA delegate signature role aligns with common.claimant name (T1101)', async () => {
  const fields = await aiaConsentFields()
  const delegateSigField = fields.find((f) => f.fieldKey === 'consent_p3_signature_delegate')
  assert.ok(delegateSigField, 'consent_p3_signature_delegate field exists in preset')
  assert.equal(signatureRoleFromFieldSpec(delegateSigField), 'delegate')

  const common = {
    insured: { name: '피보험자', ssn: '9001011', birthDate: '' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
    guardian2: null,
    claimant: { name: '김위임' },
  }
  const effective = resolveEffectiveRequestData(common, {})
  const consentSignatureFields = fields.filter((f) => f.fieldType === 'signature')
  const signers = requiredSignersForRequest(common, {}, effective, [], consentSignatureFields)
  const delegateSigner = signers.find((s) => s.role === 'delegate')
  assert.ok(delegateSigner, 'delegate signer required when preset has delegate signature field')
  assert.equal(delegateSigner.personName, common.claimant.name)
})