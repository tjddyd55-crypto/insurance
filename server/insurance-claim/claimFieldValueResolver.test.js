import assert from 'node:assert/strict'
import test from 'node:test'
import { isCheckboxPlacementChecked } from '../pdf-engine/renderer/checkboxStampLogic.js'
import {
  resolveInsuranceClaimFieldValues,
  shouldSuppressOtherInsuranceOnClaimForm,
} from './claimFieldValueResolver.js'
import { applyConsentFormCheckboxValues } from './buildInsuranceClaimStampPayload.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'

const sampleInput = {
  insuredSnapshot: { name: '피보험자', ssn: '900101-1234567', phone: '010-1111-2222', address: '서울', job: '회사원' },
  contractorSnapshot: { name: '계약자', ssn: '800202-2345678', phone: '010-3333-4444', address: '부산', job: '자영업' },
  contractorSameAsInsured: false,
  claimData: { claimType: 'disease', treatmentDate: '2026-01-15', claimDescription: '감기' },
  paymentData: { accountType: 'normal', bankName: '국민은행', accountNumber: '123-456', accountHolder: '피보험자' },
  signatureData: {},
}

test('보험청구 전용 필드 그룹은 snapshot 데이터에서 해석한다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'insured_name' },
      { fieldKey: 'contractor_name' },
      { fieldKey: 'claim_claim_type', fieldType: 'radio' },
      { fieldKey: 'payment_bank_name' },
    ],
    sampleInput,
  )
  assert.deepEqual(values, {
    insured_name: '피보험자',
    contractor_name: '계약자',
    claim_claim_type: 'disease',
    payment_bank_name: '국민은행',
  })
})

test('camelCase snapshot 키와 customer mapping을 해석한다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'insured_phone' },
      { fieldKey: 'contractor_address' },
      { fieldKey: 'name', dataMapping: { dataSourceType: 'customer', customerFieldKey: 'name', useSecondaryCustomer: true } },
    ],
    sampleInput,
  )
  assert.equal(values.insured_phone, '010-1111-2222')
  assert.equal(values.contractor_address, '부산')
  assert.equal(values.name, '계약자')
})

test('보험회사별 추가 필드는 claimData.companySpecificFields 에서 우선 해석한다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'claim_id_card_issued_date' }, { fieldKey: 'claim_accident_location' }],
    {
      ...sampleInput,
      claimData: {
        ...sampleInput.claimData,
        companySpecificFields: {
          idCardIssuedDate: '2020-01-01',
          accidentLocation: '자택',
        },
      },
    },
  )
  assert.equal(values.claim_id_card_issued_date, '2020-01-01')
  assert.equal(values.claim_accident_location, '자택')
})

test('B 고객 매핑은 계약자 snapshot 이 비어 있으면 빈 값을 반환한다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'contractor_name', dataMapping: { dataSourceType: 'customer', customerFieldKey: 'name', useSecondaryCustomer: true } }],
    {
      insuredSnapshot: { name: '피보험자', ssn: '900101-1234567' },
      contractorSnapshot: { name: '', ssn: '', phone: '', address: '', job: '' },
      contractorSameAsInsured: false,
    },
  )
  assert.equal(values.contractor_name, '')
})

test('B 고객 매핑은 계약자가 없으면 피보험자로 fallback 한다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'name', dataMapping: { dataSourceType: 'customer', customerFieldKey: 'name', useSecondaryCustomer: true } }],
    { insuredSnapshot: { name: '피보험자' }, contractorSnapshot: null, contractorSameAsInsured: true },
  )
  assert.equal(values.name, '피보험자')
})

test('동의서는 checkbox 외 텍스트 필드를 비운다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'insured_name' },
      { fieldKey: 'payment_bank_name' },
      { fieldKey: 'agree_1', fieldType: 'checkbox' },
    ],
    sampleInput,
    { documentType: 'consent_form' },
  )
  assert.equal(values.insured_name, '피보험자')
  assert.equal(values.payment_bank_name, '')
})

test('동의서 checkbox는 consent_form 생성 시 항상 전체 placement를 체크한다', () => {
  const values = applyConsentFormCheckboxValues(
    [
      {
        fieldKey: 'agree_all',
        fieldType: 'checkbox',
        placements: [{ checkedValue: 'yes' }, { checkedValue: 'marketing' }],
      },
      {
        fieldKey: 'mixed',
        fieldType: 'checkbox',
        placements: [{ checkedValue: 'yes' }, {}],
      },
      { fieldKey: 'simple', fieldType: 'checkbox', placements: [] },
    ],
    {},
  )
  assert.equal(values.agree_all, '["yes","marketing"]')
  assert.equal(values.mixed, '["yes","true"]')
  assert.equal(values.simple, 'true')
})

test('동의서 consentTarget=insured — 성함/서명 대상은 피보험자 snapshot', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'name', dataMapping: { dataSourceType: 'customer', customerFieldKey: 'name', useSecondaryCustomer: true } },
      { fieldKey: 'payment_bank_name' },
      { fieldKey: 'claim_claim_type', fieldType: 'checkbox' },
    ],
    sampleInput,
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
  assert.equal(values.name, '피보험자')
  assert.equal(values.payment_bank_name, '')
  assert.notEqual('claim_claim_type' in values, true)
})

test('동의서 consentTarget=contractor — useSecondaryCustomer 무시하고 계약자 snapshot', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'name', dataMapping: { dataSourceType: 'customer', customerFieldKey: 'name', useSecondaryCustomer: true } },
      { fieldKey: 'insured_name' },
    ],
    sampleInput,
    { documentType: 'consent_form', consentTarget: 'contractor' },
  )
  assert.equal(values.name, '계약자')
  assert.equal(values.insured_name, '계약자')
})

test('동의서 consent_p4_written_date — claimData에 저장된 동의일을 스탬프한다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'consent_p4_written_date', fieldType: 'text' }],
    {
      insuredSnapshot: { name: '홍길동' },
      claimData: { consentP4WrittenDate: '2025-12-02' },
    },
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
  assert.equal(values.consent_p4_written_date, '2025-12-02')
})

test('동의서 consentTarget=insured — contractorSameAsInsured=true면 계약자 좌표에도 피보험자 성함', () => {
  const values = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'contractor_name' }],
    {
      insuredSnapshot: { name: '홍길동' },
      contractorSameAsInsured: true,
      contractorSnapshot: null,
    },
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
  assert.equal(values.contractor_name, '홍길동')
})

test('동의서 — 수익자·대리인 signatory 이름 필드', () => {
  const input = {
    insuredSnapshot: { name: '피보험자' },
    beneficiarySnapshot: { name: '수익자甲' },
    delegateSnapshot: { name: '대리人' },
  }
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'consent_p3_signatory_name_2' },
      { fieldKey: 'consent_p2_beneficiary_name' },
      { fieldKey: 'consent_p3_signatory_name_3' },
    ],
    input,
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
  assert.equal(values.consent_p3_signatory_name_2, '수익자甲')
  assert.equal(values.consent_p2_beneficiary_name, '수익자甲')
  assert.equal(values.consent_p3_signatory_name_3, '대리人')
})

test('동의서 — 피보험자 생년월일-성별·주민번호 필드', () => {
  const valuesHyphen = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'consent_p1_insured_birth_gender' },
      { fieldKey: 'consent_p1_insured_ssn' },
      {
        fieldKey: 'consent_p1_insured_ssn_mapped',
        dataMapping: { dataSourceType: 'customer', customerFieldKey: 'ssn' },
      },
    ],
    { insuredSnapshot: { ssn: '800213-1234567' } },
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
  assert.equal(valuesHyphen.consent_p1_insured_birth_gender, '800213-1')
  assert.equal(valuesHyphen.consent_p1_insured_ssn, '800213-1234567')
  assert.equal(valuesHyphen.consent_p1_insured_ssn_mapped, '800213-1234567')

  const valuesPlain = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'consent_p1_insured_ssn' },
      {
        fieldKey: 'consent_p1_insured_ssn_mapped',
        dataMapping: { dataSourceType: 'customer', customerFieldKey: 'ssn' },
      },
    ],
    { insuredSnapshot: { ssn: '8002131234567' } },
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
  assert.equal(valuesPlain.consent_p1_insured_ssn, '800213-1234567')
  assert.equal(valuesPlain.consent_p1_insured_ssn_mapped, '800213-1234567')
})

test('동의서 consentTarget=insured — payment_bank_name 은 여전히 공란', () => {
  const values = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'payment_bank_name' }],
    { ...sampleInput, paymentData: { bankName: '국민은행' } },
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
  assert.equal(values.payment_bank_name, '')
})

test('customer mapping — beneficiary 필드키는 beneficiarySnapshot 을 사용한다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      {
        fieldKey: 'claim_beneficiary_name',
        dataMapping: { dataSourceType: 'customer', customerFieldKey: 'name', useSecondaryCustomer: false },
      },
      {
        fieldKey: 'payment_account_holder_ssn',
        dataMapping: { dataSourceType: 'customer', customerFieldKey: 'ssn', useSecondaryCustomer: false },
      },
    ],
    {
      insuredSnapshot: { name: '피보험자', ssn: '900101-1234567' },
      beneficiarySnapshot: { name: '수익자A', ssn: '850101-1234567' },
      paymentData: { accountHolder: '예금주B', holderSsn: '880101-1234567' },
    },
  )
  assert.equal(values.claim_beneficiary_name, '수익자A')
  assert.equal(values.payment_account_holder_ssn, '880101-1234567')
})

test('beneficiarySnapshot 이 없으면 기존 피보험자 매핑을 유지한다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      {
        fieldKey: 'consent_p3_beneficiary_name',
        dataMapping: { dataSourceType: 'customer', customerFieldKey: 'name', useSecondaryCustomer: false },
      },
    ],
    { insuredSnapshot: { name: '피보험자' } },
  )
  assert.equal(values.consent_p3_beneficiary_name, '피보험자')
})

test('질병 청구 — 사고일시·장소 필드는 빈 값으로 스탬프하지 않음', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'claim_accident_datetime', fieldType: 'text' },
      { fieldKey: 'claim_accident_place', fieldType: 'text' },
      { fieldKey: 'accident_date', fieldType: 'date' },
    ],
    {
      ...sampleInput,
      claimData: {
        claimType: 'disease',
        accidentDate: '2026-01-01',
        claim_accident_datetime: '2026-01-01T12:00:00',
        claim_accident_place: '서울',
      },
    },
  )
  assert.equal(values.claim_accident_datetime, '')
  assert.equal(values.claim_accident_place, '')
  assert.equal(values.accident_date, '')
})

test('상해 청구 — 사고일시·장소 값을 유지한다', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'claim_accident_datetime', fieldType: 'text' },
      { fieldKey: 'claim_accident_place', fieldType: 'text' },
    ],
    {
      ...sampleInput,
      claimData: {
        claimType: 'injury',
        accidentDatetime: '2026-03-02T09:30:00',
        accidentPlace: '부산',
      },
    },
  )
  assert.equal(values.claim_accident_datetime, '2026-03-02T09:30:00')
  assert.equal(values.claim_accident_place, '부산')
})

test('청구 유형 체크박스 — 선택한 유형만 yes', () => {
  const fields = [
    {
      fieldKey: 'claim_type_disease',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'yes' }],
    },
    {
      fieldKey: 'claim_type_injury',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'yes' }],
    },
    {
      fieldKey: 'claim_type_traffic',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'yes' }],
    },
  ]
  const injuryValues = resolveInsuranceClaimFieldValues(fields, {
    ...sampleInput,
    claimData: { ...sampleInput.claimData, claimType: 'injury' },
  })
  assert.equal(isCheckboxPlacementChecked(injuryValues.claim_type_disease, fields[0].placements[0]), false)
  assert.equal(isCheckboxPlacementChecked(injuryValues.claim_type_injury, fields[1].placements[0]), true)
  assert.equal(isCheckboxPlacementChecked(injuryValues.claim_type_traffic, fields[2].placements[0]), false)

  const diseaseValues = resolveInsuranceClaimFieldValues(fields, sampleInput)
  assert.equal(isCheckboxPlacementChecked(diseaseValues.claim_type_disease, fields[0].placements[0]), true)
  assert.equal(isCheckboxPlacementChecked(diseaseValues.claim_type_injury, fields[1].placements[0]), false)
})

test('보상안내 별도 지정 — other일 때만 이름·연락처 채움', () => {
  const fields = [
    { fieldKey: 'claim_notify_name', fieldType: 'text' },
    { fieldKey: 'claim_notify_extra_phone', fieldType: 'text' },
    { fieldKey: 'claim_notify_phone', fieldType: 'text', dataMapping: { dataSourceType: 'claim', claimFieldKey: 'claim_notify_phone' } },
    { fieldKey: 'claim_notify_target_other', fieldType: 'checkbox', placements: [{ checkedValue: 'agree' }] },
  ]
  const filled = resolveInsuranceClaimFieldValues(fields, {
    ...sampleInput,
    claimData: {
      ...sampleInput.claimData,
      notifyTarget: 'other',
      notifyName: '안내담당',
      notifyPhone: '010-0000-0000',
    },
  })
  assert.equal(filled.claim_notify_name, '안내담당')
  assert.equal(filled.claim_notify_extra_phone, '010-0000-0000')
  assert.equal(filled.claim_notify_phone, '010-0000-0000')

  const blank = resolveInsuranceClaimFieldValues(fields, {
    ...sampleInput,
    claimData: { ...sampleInput.claimData, notifyTarget: 'insured', notifyName: '숨김', notifyPhone: '010' },
  })
  // 별도 지정이 아니면 입력해 둔 별도 이름·연락처는 쓰지 않고 기존 필드 매핑을 따른다.
  assert.notEqual(blank.claim_notify_name, '숨김')
  assert.notEqual(blank.claim_notify_extra_phone, '010')
})

test('보상안내 대상 — notifyTarget other 체크박스', () => {
  const fields = [
    {
      fieldKey: 'claim_notify_target_other',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'agree' }],
    },
    {
      fieldKey: 'claim_notify_target',
      fieldType: 'checkbox',
      placements: [
        { checkedValue: 'insured' },
        { checkedValue: 'contractor' },
        { checkedValue: 'other' },
      ],
    },
  ]
  const values = resolveInsuranceClaimFieldValues(fields, {
    ...sampleInput,
    claimData: { ...sampleInput.claimData, notifyTarget: 'other' },
  })
  assert.equal(isCheckboxPlacementChecked(values.claim_notify_target_other, fields[0].placements[0]), true)
  assert.equal(values.claim_notify_target, 'other')
})

test('보상안내 대상 — notifyTarget이 있으면 선택한 체크박스만 체크', () => {
  const fields = [
    {
      fieldKey: 'claim_notify_target_insured',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'agree' }],
    },
    {
      fieldKey: 'claim_notify_target_contractor',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'agree' }],
    },
    {
      fieldKey: 'claim_notify_target_other',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'agree' }],
    },
    {
      fieldKey: 'claim_notify_target',
      fieldType: 'checkbox',
      placements: [
        { checkedValue: 'insured' },
        { checkedValue: 'contractor' },
        { checkedValue: 'other' },
      ],
    },
  ]
  const values = resolveInsuranceClaimFieldValues(fields, {
    ...sampleInput,
    claimData: { ...sampleInput.claimData, notifyTarget: 'contractor' },
  })
  assert.equal(isCheckboxPlacementChecked(values.claim_notify_target_insured, fields[0].placements[0]), false)
  assert.equal(isCheckboxPlacementChecked(values.claim_notify_target_contractor, fields[1].placements[0]), true)
  assert.equal(isCheckboxPlacementChecked(values.claim_notify_target_other, fields[2].placements[0]), false)
  assert.equal(values.claim_notify_target, 'contractor')
})

test('자동이체 계좌 — accountType auto_debit이면 claim_auto_debit 체크', () => {
  const field = {
    fieldKey: 'claim_auto_debit',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'agree' }],
  }
  const checked = resolveInsuranceClaimFieldValues([field], {
    ...sampleInput,
    paymentData: { ...sampleInput.paymentData, accountType: 'auto_debit' },
  })
  assert.equal(isCheckboxPlacementChecked(checked.claim_auto_debit, field.placements[0]), true)

  const unchecked = resolveInsuranceClaimFieldValues([field], {
    ...sampleInput,
    paymentData: { ...sampleInput.paymentData, accountType: 'normal' },
  })
  assert.equal(isCheckboxPlacementChecked(unchecked.claim_auto_debit, field.placements[0]), false)
})

test('자료 첨부 모드 — 사고장소·경위 텍스트는 공란', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'claim_accident_place', fieldType: 'text' },
      { fieldKey: 'claim_description', fieldType: 'textarea' },
    ],
    {
      ...sampleInput,
      claimData: {
        claimType: 'injury',
        accidentPlace: '서울',
        description: '다침',
        accidentPlaceInputMode: 'attachment',
        descriptionInputMode: 'attachment',
      },
    },
  )
  assert.equal(values.claim_accident_place, '')
  assert.equal(values.claim_description, '')
})

test('청구서 claim_form — 기존 필드 매핑 유지', () => {
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'insured_name' },
      { fieldKey: 'contractor_name' },
      { fieldKey: 'claim_claim_type', fieldType: 'radio' },
      { fieldKey: 'payment_bank_name' },
    ],
    sampleInput,
    { documentType: 'claim_form' },
  )
  assert.deepEqual(values, {
    insured_name: '피보험자',
    contractor_name: '계약자',
    claim_claim_type: 'disease',
    payment_bank_name: '국민은행',
  })
})

test('청구서 — payment_account_holder_ssn 이 비면 beneficiary·insured 로 fallback', () => {
  const withHolder = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'payment_account_holder_ssn' }],
    {
      insuredSnapshot: { ssn: '900101-1234567' },
      beneficiarySnapshot: { ssn: '850101-1234567' },
      paymentData: { holderSsn: '880101-1234567' },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(withHolder.payment_account_holder_ssn, '880101-1234567')

  const fromBeneficiary = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'payment_account_holder_ssn' }],
    {
      insuredSnapshot: { ssn: '900101-1234567' },
      beneficiarySnapshot: { ssn: '850101-1234567' },
      paymentData: {},
    },
    { documentType: 'claim_form' },
  )
  assert.equal(fromBeneficiary.payment_account_holder_ssn, '850101-1234567')
})

test('청구서 — claim_applicant_ssn·claim_applicant_name·claim_guardian_name fallback', () => {
  const input = {
    insuredSnapshot: { name: '피보험', ssn: '900101-1234567' },
    beneficiarySnapshot: { name: '수익자', ssn: '850101-1234567' },
    guardianSnapshot: { name: '법정대리인' },
    claimData: {},
    paymentData: {},
  }
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'claim_applicant_ssn' },
      { fieldKey: 'claim_applicant_name' },
      { fieldKey: 'claim_guardian_name' },
    ],
    input,
    { documentType: 'claim_form' },
  )
  assert.equal(values.claim_applicant_ssn, '850101-1234567')
  assert.equal(values.claim_applicant_name, '수익자')
  assert.equal(values.claim_guardian_name, '법정대리인')
})

test('동의서 — consent_p3_guardian_name·consent_p4_delegate_name', () => {
  const input = {
    insuredSnapshot: { name: '피보험' },
    guardianSnapshot: { name: '법정대리인' },
    delegateSnapshot: { name: '대리인' },
  }
  const values = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'consent_p3_guardian_name', fieldType: 'text' },
      { fieldKey: 'consent_p4_delegate_name', fieldType: 'text' },
    ],
    input,
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
  assert.equal(values.consent_p3_guardian_name, '법정대리인')
  assert.equal(values.consent_p4_delegate_name, '대리인')
})

test('청구 유형 체크박스 — 배치 checkedValue(agree)를 그대로 사용', () => {
  const fields = [
    { fieldKey: 'claim_type_injury', fieldType: 'checkbox', placements: [{ checkedValue: 'agree' }] },
    { fieldKey: 'claim_type_disease', fieldType: 'checkbox', placements: [{ checkedValue: 'agree' }] },
  ]
  const filled = resolveInsuranceClaimFieldValues(fields, {
    ...sampleInput,
    claimData: { ...sampleInput.claimData, claimType: 'injury' },
  })
  assert.equal(filled.claim_type_injury, 'agree')
  assert.equal(filled.claim_type_disease, '')
})

test('교통사고 청구 — 전용 claim_type_traffic 없으면 재해(claim_type_injury)에 폴백', () => {
  const fields = [
    {
      fieldKey: 'claim_type_disease',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'agree' }],
    },
    {
      fieldKey: 'claim_type_injury',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'agree' }],
    },
  ]
  const values = resolveInsuranceClaimFieldValues(fields, {
    ...sampleInput,
    claimData: { claimType: 'traffic' },
  })
  assert.equal(values.claim_type_disease, '')
  assert.equal(values.claim_type_injury, 'agree')
  assert.equal('claim_type_traffic' in values, false)
})

test('교통사고 청구 — claim_type_traffic 필드가 있으면 traffic만 체크', () => {
  const fields = [
    {
      fieldKey: 'claim_type_injury',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'agree' }],
    },
    {
      fieldKey: 'claim_type_traffic',
      fieldType: 'checkbox',
      placements: [{ checkedValue: 'agree' }],
    },
  ]
  const values = resolveInsuranceClaimFieldValues(fields, {
    ...sampleInput,
    claimData: { claimType: 'traffic' },
  })
  assert.equal(values.claim_type_injury, '')
  assert.equal(values.claim_type_traffic, 'agree')
})

test('통합 claim_type — 교통사고이고 traffic placement 없으면 injury로 폴백', () => {
  const field = {
    fieldKey: 'claim_type',
    fieldType: 'checkbox',
    placements: [
      { optionValue: 'disease', checkedValue: 'disease' },
      { optionValue: 'injury', checkedValue: 'injury' },
    ],
  }
  const values = resolveInsuranceClaimFieldValues([field], {
    ...sampleInput,
    claimData: { claimType: 'traffic' },
  })
  assert.equal(values.claim_type, 'injury')
  assert.equal(isCheckboxPlacementChecked(values.claim_type, field.placements[1]), true)
})

test('보조 사고유형 claim_type_other·property — 선택 유형과 무관하게 비체크', () => {
  const fields = [
    { fieldKey: 'claim_type_other', fieldType: 'checkbox', placements: [{ checkedValue: 'agree' }] },
    { fieldKey: 'claim_type_property', fieldType: 'checkbox', placements: [{ checkedValue: 'agree' }] },
    { fieldKey: 'claim_type_liability', fieldType: 'checkbox', placements: [{ checkedValue: 'agree' }] },
    { fieldKey: 'claim_type_injury', fieldType: 'checkbox', placements: [{ checkedValue: 'agree' }] },
  ]
  for (const claimType of ['disease', 'injury', 'traffic']) {
    const values = resolveInsuranceClaimFieldValues(fields, {
      ...sampleInput,
      claimData: { claimType },
    })
    assert.equal(values.claim_type_other, '', `other must stay blank for ${claimType}`)
    assert.equal(values.claim_type_property, '', `property must stay blank for ${claimType}`)
    assert.equal(values.claim_type_liability, '', `liability must stay blank for ${claimType}`)
  }
})

const kbDoc120AccidentDetailFields = [
  {
    fieldKey: 'claim_accident_traffic_detail',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'yes' }],
  },
  {
    fieldKey: 'claim_accident_trip',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'yes' }],
  },
  { fieldKey: 'claim_accident_fall', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
  { fieldKey: 'claim_vehicle_seat', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
]

const aiaTrafficRoleFields = [
  {
    fieldKey: 'claim_traffic_accident',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'yes' }],
  },
  {
    fieldKey: 'claim_vehicle_driver',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'yes' }],
  },
  {
    fieldKey: 'claim_vehicle_passenger',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'yes' }],
  },
]

test('질병·상해 — 교통사고 전용 상세 필드는 값이 있어도 공란', () => {
  const fields = [
    { fieldKey: 'claim_auto_insurer', fieldType: 'text' },
    { fieldKey: 'claim_vehicle_driver', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
    { fieldKey: 'claim_traffic_accident', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
  ]
  const claimData = {
    claimType: 'injury',
    autoInsurer: '손보사',
    vehicleDriver: 'yes',
    trafficAccident: 'yes',
  }
  const values = resolveInsuranceClaimFieldValues(fields, { ...sampleInput, claimData })
  assert.equal(values.claim_auto_insurer, '')
  assert.equal(values.claim_vehicle_driver, '')
  assert.equal(values.claim_traffic_accident, '')
})

test('교통사고 — 자동차보험 처리 칸은 공란, 교통 상세(사고 유형)는 유지', () => {
  const fields = [
    { fieldKey: 'claim_auto_insurer', fieldType: 'text', label: '자동차보험 보험사' },
    { fieldKey: 'claim_auto_insurance_no', fieldType: 'checkbox', placements: [{ checkedValue: 'no' }] },
    { fieldKey: 'claim_traffic_accident', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
    { fieldKey: 'claim_vehicle_number', fieldType: 'text' },
    { fieldKey: 'claim_vehicle_seat', fieldType: 'checkbox', placements: [{ checkedValue: 'driver' }] },
  ]
  const claimData = {
    claimType: 'traffic',
    autoInsurer: '손보사',
    autoInsuranceNo: 'no',
    trafficAccident: 'yes',
    vehicleNumber: '12가3456',
    vehicleSeat: 'driver',
  }
  const values = resolveInsuranceClaimFieldValues(fields, {
    ...sampleInput,
    claimData,
  })
  assert.equal(claimData.autoInsurer, '손보사')
  assert.equal(values.claim_auto_insurer, '')
  assert.equal(values.claim_auto_insurance_no, '')
  assert.equal(values.claim_traffic_accident, 'yes')
  assert.equal(values.claim_vehicle_number, '12가3456')
  assert.equal(values.claim_vehicle_seat, 'driver')
})

test('KB doc120 — 질병이면 사고유형 세부 전부 공란', () => {
  const values = resolveInsuranceClaimFieldValues(kbDoc120AccidentDetailFields, {
    ...sampleInput,
    claimData: {
      claimType: 'disease',
      accidentTrip: 'yes',
      accidentTrafficDetail: 'yes',
    },
  })
  assert.equal(values.claim_accident_trip, '')
  assert.equal(values.claim_accident_traffic_detail, '')
})

test('KB doc120 — 교통이면 traffic_detail 만 체크 (claimData 비어 있어도 강제)', () => {
  const values = resolveInsuranceClaimFieldValues(kbDoc120AccidentDetailFields, {
    ...sampleInput,
    claimData: {
      claimType: 'traffic',
      accidentTrip: 'yes',
    },
  })
  assert.equal(values.claim_accident_traffic_detail, 'yes')
  assert.equal(values.claim_accident_trip, '')
  assert.equal(values.claim_vehicle_seat, '')
})

test('KB doc120 — 상해는 사고유형 세부 공란(가상값·claimData trip 제외, 좌석·이륜 제외)', () => {
  const values = resolveInsuranceClaimFieldValues(kbDoc120AccidentDetailFields, {
    ...sampleInput,
    claimData: {
      claimType: 'injury',
      accidentTrip: 'yes',
      accidentTrafficDetail: 'yes',
      vehicleSeat: 'yes',
    },
  })
  assert.equal(values.claim_accident_trip, '')
  assert.equal(values.claim_accident_fall, '')
  assert.equal(values.claim_accident_traffic_detail, '')
  assert.equal(values.claim_vehicle_seat, 'yes')
})

test('AIA doc148 — 교통사고 시 본인운전만 체크·차량탑승·보행자 공란', () => {
  const values = resolveInsuranceClaimFieldValues(aiaTrafficRoleFields, {
    ...sampleInput,
    claimData: {
      claimType: 'traffic',
      trafficAccident: 'yes',
      vehicleDriver: 'yes',
      vehiclePassenger: 'yes',
    },
  })
  assert.equal(values.claim_traffic_accident, 'yes')
  assert.equal(values.claim_vehicle_driver, '')
  assert.equal(values.claim_vehicle_passenger, '')
})

test('교통사고 — claim_vehicle_seat 배열 값은 첫 항목만', () => {
  const field = {
    fieldKey: 'claim_vehicle_seat',
    fieldType: 'checkbox',
    placements: [
      { optionValue: 'driver', checkedValue: 'driver' },
      { optionValue: 'passenger', checkedValue: 'passenger' },
    ],
  }
  const values = resolveInsuranceClaimFieldValues([field], {
    ...sampleInput,
    claimData: { claimType: 'traffic', vehicleSeat: ['driver', 'passenger'] },
  })
  assert.equal(values.claim_vehicle_seat, 'driver')
})

test('메트라이프 청구사유 행 — claim_coverage_actual_medical 는 연금 분할 칸에 찍지 않음', () => {
  const metlifeRowFields = [
    {
      fieldKey: 'claim_accident_surgery',
      fieldType: 'checkbox',
      placements: [{ x: 128.2, y: 692.4, checkedValue: 'yes' }],
    },
    {
      fieldKey: 'claim_accident_outpatient',
      fieldType: 'checkbox',
      placements: [{ x: 164, y: 692.4, checkedValue: 'yes' }],
    },
    {
      fieldKey: 'claim_coverage_actual_medical',
      fieldType: 'checkbox',
      placements: [{ x: 507.8, y: 692.4, checkedValue: 'yes' }],
    },
  ]
  const values = resolveInsuranceClaimFieldValues(metlifeRowFields, {
    ...sampleInput,
    claimData: {
      claimType: 'injury',
      coverageActualMedical: 'yes',
      accidentOutpatient: 'yes',
    },
  })
  assert.equal(values.claim_accident_outpatient, 'yes')
  assert.equal(values.claim_coverage_actual_medical, '')
})

test('통합 claim_type 체크박스 — claimData.claimType에서 상해·질병 값을 해석한다', () => {
  const field = {
    fieldKey: 'claim_type',
    fieldType: 'checkbox',
    placements: [
      { optionValue: 'disease', checkedValue: 'disease' },
      { optionValue: 'injury', checkedValue: 'injury' },
    ],
  }
  const injury = resolveInsuranceClaimFieldValues([field], {
    ...sampleInput,
    claimData: { claimType: 'injury' },
  })
  assert.equal(injury.claim_type, 'injury')
  assert.equal(
    isCheckboxPlacementChecked(injury.claim_type, field.placements[1]),
    true,
  )
  const disease = resolveInsuranceClaimFieldValues([field], {
    ...sampleInput,
    claimData: { claimType: 'disease' },
  })
  assert.equal(disease.claim_type, 'disease')
})

test('청구서 — 타보험·타사 실손 관련 필드는 PDF 출력값을 공란으로 둔다 (t1085)', () => {
  const fields = [
    { fieldKey: 'claim_other_insurance_yes', fieldType: 'checkbox', label: '타보험', placements: [{ checkedValue: 'yes' }] },
    { fieldKey: 'claim_other_insurance_no', fieldType: 'checkbox', placements: [{ checkedValue: 'no' }] },
    { fieldKey: 'claim_other_insurance_status', fieldType: 'checkbox', label: '타보험 해당', placements: [{ checkedValue: 'yes' }] },
    { fieldKey: 'claim_other_insurance_other', fieldType: 'text', label: '타보험 회사명' },
    { fieldKey: 'claim_other_auto_insurer_1', fieldType: 'text' },
    { fieldKey: 'claim_other_auto_insurer', fieldType: 'text', label: '타보험 보험회사' },
    { fieldKey: 'claim_custom_tasa', fieldType: 'text', label: '타사 실손 가입여부' },
    { fieldKey: 'claim_coverage_other', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
    { fieldKey: 'claim_type_other', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
    { fieldKey: 'claim_notify_target_other', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
    { fieldKey: 'claim_vehicle_seat_other', fieldType: 'text' },
    { fieldKey: 'account_relation_other', fieldType: 'text' },
    { fieldKey: 'claim_treatment_other', fieldType: 'text' },
    { fieldKey: 'claim_auto_insurer', fieldType: 'text', label: '자동차보험사' },
    { fieldKey: 'claim_group_insurance', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
    { fieldKey: 'claim_use_prior_payment_account', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
  ]
  const input = {
    ...sampleInput,
    claimData: {
      claimType: 'traffic',
      notifyTarget: 'other',
      otherInsurance: 'yes',
      otherInsuranceYes: 'yes',
      otherInsuranceNo: 'no',
      otherInsuranceStatus: 'yes',
      otherInsuranceOther: '삼성화재',
      otherAutoInsurer1: '현대해상',
      otherAutoInsurer: 'KB손보',
      customTasa: 'yes',
      coverageOther: 'yes',
      typeOther: 'yes',
      notifyTargetOther: 'yes',
      vehicleSeatOther: '기타좌석',
      treatmentOther: '기타치료',
      autoInsurer: 'DB손보',
      groupInsurance: 'yes',
      usePriorPaymentAccount: 'yes',
    },
    paymentData: {
      ...sampleInput.paymentData,
      relationOther: '기타관계',
    },
  }

  const values = resolveInsuranceClaimFieldValues(fields, input, { documentType: 'claim_form' })

  const suppressed = [
    'claim_other_insurance_yes',
    'claim_other_insurance_no',
    'claim_other_insurance_status',
    'claim_other_insurance_other',
    'claim_other_auto_insurer_1',
    'claim_other_auto_insurer',
    'claim_custom_tasa',
    'claim_auto_insurer',
  ]
  for (const key of suppressed) {
    assert.equal(values[key], '', `expected blank ${key}`)
  }

  assert.equal(values.claim_coverage_other, 'yes')
  assert.equal(shouldSuppressOtherInsuranceOnClaimForm('claim_type_other', {}), false)
  assert.equal(values.claim_notify_target_other, 'yes')
  assert.equal(values.claim_vehicle_seat_other, '기타좌석')
  assert.equal(values.account_relation_other, '기타관계')
  assert.equal(values.claim_treatment_other, '기타치료')
  assert.equal(input.claimData.autoInsurer, 'DB손보')
  assert.equal(values.claim_group_insurance, 'yes')
  assert.equal(values.claim_use_prior_payment_account, 'yes')
})

test('청구서 — 질병·상해·교통 모두 자동차보험 처리 칸은 PDF 공란, 교통만 차량번호·탑승위치 유지', () => {
  const fields = [
    { fieldKey: 'claim_auto_insurance_yes', fieldType: 'checkbox', placements: [{ checkedValue: 'yes' }] },
    { fieldKey: 'claim_auto_insurer', fieldType: 'text', label: '자동차보험사' },
    { fieldKey: 'claim_vehicle_number', fieldType: 'text' },
    { fieldKey: 'claim_vehicle_seat', fieldType: 'checkbox', placements: [{ checkedValue: 'driver' }] },
  ]
  const base = {
    autoInsuranceYes: 'yes',
    autoInsurer: 'KB손보',
    vehicleNumber: '99나8888',
    vehicleSeat: 'driver',
  }
  for (const claimType of ['disease', 'injury', 'traffic']) {
    const claimData = { ...base, claimType }
    const values = resolveInsuranceClaimFieldValues(fields, { ...sampleInput, claimData }, { documentType: 'claim_form' })
    assert.equal(values.claim_auto_insurance_yes, '', claimType)
    assert.equal(values.claim_auto_insurer, '', claimType)
    if (claimType === 'traffic') {
      assert.equal(values.claim_vehicle_number, '99나8888', claimType)
      assert.equal(values.claim_vehicle_seat, 'driver', claimType)
    } else {
      assert.equal(values.claim_vehicle_number, '', claimType)
      assert.equal(values.claim_vehicle_seat, '', claimType)
    }
  }
})

test('shouldSuppressOtherInsuranceOnClaimForm — 제외 키는 false', () => {
  assert.equal(shouldSuppressOtherInsuranceOnClaimForm('claim_auto_insurer', {}), true)
  assert.equal(shouldSuppressOtherInsuranceOnClaimForm('claim_auto_debit', {}), false)
  assert.equal(shouldSuppressOtherInsuranceOnClaimForm('claim_coverage_other', {}), false)
  assert.equal(shouldSuppressOtherInsuranceOnClaimForm('claim_other_insurance_yes', {}), true)
  assert.equal(
    shouldSuppressOtherInsuranceOnClaimForm('odd_key', { label: '다른 보험회사 계약' }),
    true,
  )
})

test('shouldSuppressOtherInsuranceOnClaimForm — 라이나 doc130 참고사항 yes/no는 억제하지 않음', async () => {
  const lina = normalizePresetFields((await loadClaimFieldPresetById('lina-life.claim_form.v1')).fields)
  const nh = normalizePresetFields((await loadClaimFieldPresetById('nh-life.claim_form.v1')).fields)
  const linaYes = lina.find((f) => f.fieldKey === 'claim_other_insurance_yes')
  const nhYes = nh.find((f) => f.fieldKey === 'claim_other_insurance_yes')
  assert.equal(
    shouldSuppressOtherInsuranceOnClaimForm('claim_other_insurance_yes', linaYes, lina),
    false,
  )
  assert.equal(shouldSuppressOtherInsuranceOnClaimForm('claim_other_insurance_yes', nhYes, nh), true)
})

test('라이나 doc130 — claim_other_insurance_yes PDF 출력값이 억제되지 않는다', async () => {
  const fields = normalizePresetFields((await loadClaimFieldPresetById('lina-life.claim_form.v1')).fields)
  const values = resolveInsuranceClaimFieldValues(
    fields,
    {
      ...sampleInput,
      claimData: {
        ...sampleInput.claimData,
        otherInsuranceYes: 'yes',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(values.claim_other_insurance_yes, 'yes')
})

test('라이나 doc130 — claim_auto_insurance_yes/no PDF 출력 억제', async () => {
  const fields = normalizePresetFields((await loadClaimFieldPresetById('lina-life.claim_form.v1')).fields)
  const values = resolveInsuranceClaimFieldValues(
    fields,
    {
      ...sampleInput,
      claimData: {
        ...sampleInput.claimData,
        claimType: 'traffic',
        autoInsuranceYes: 'yes',
        autoInsuranceNo: 'no',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(values.claim_auto_insurance_yes, '')
  assert.equal(values.claim_auto_insurance_no, '')
})

test('DB doc116 — 심사과정 오배치 notify 채널은 PDF 출력 억제', async () => {
  const fields = normalizePresetFields((await loadClaimFieldPresetById('db-life.claim_form.v1')).fields)
  const values = resolveInsuranceClaimFieldValues(
    fields,
    {
      ...sampleInput,
      claimData: {
        ...sampleInput.claimData,
        medicalAid: 'yes',
        notifyChannelSms: 'agree',
        notifyChannelMail: 'agree',
        notifyChannelEmail: 'agree',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(values.claim_notify_channel_sms, '')
  assert.equal(values.claim_notify_channel_mail, '')
  assert.equal(values.claim_notify_channel_email, '')
})

test('DB doc116 — claim_medical_aid 좌표는 유지·의료급여 입력 yes여도 PDF 출력은 공란', async () => {
  const fields = normalizePresetFields((await loadClaimFieldPresetById('db-life.claim_form.v1')).fields)
  const med = fields.find((f) => f.fieldKey === 'claim_medical_aid')
  assert.ok(med?.placements?.[0])
  assert.ok(Math.abs(Number(med.placements[0].x) - 226) <= 4)
  assert.ok(Math.abs(Number(med.placements[0].y) - 274.5) <= 4)

  const values = resolveInsuranceClaimFieldValues(
    fields,
    {
      ...sampleInput,
      claimData: { ...sampleInput.claimData, medicalAid: 'yes' },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(values.claim_medical_aid, '')
})

test('BNP doc94 — 오배치 claim_medical_aid(SMS 체크)는 의료급여 억제 제외·입력값 유지', async () => {
  const fields = normalizePresetFields(
    (await loadClaimFieldPresetById('bnp-cardif-life.claim_form.v1')).fields,
  )
  const med = fields.find((f) => f.fieldKey === 'claim_medical_aid')
  assert.ok(med?.placements?.[0])
  assert.ok(Math.abs(Number(med.placements[0].x) - 36.4) <= 4)
  assert.ok(Math.abs(Number(med.placements[0].y) - 226.7) <= 4)
  assert.ok(fields.some((f) => f.fieldKey === 'claim_notify_channel_sms'))

  const values = resolveInsuranceClaimFieldValues(
    fields,
    {
      ...sampleInput,
      claimData: {
        ...sampleInput.claimData,
        medicalAid: 'yes',
        notifyChannelSms: 'agree',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(values.claim_medical_aid, 'yes')
  assert.equal(values.claim_notify_channel_sms, 'agree')
})

test('삼성생명 — claim_medical_aid_yes/no 분리 키는 입력값 있어도 PDF 출력 공란', async () => {
  const fields = normalizePresetFields(
    (await loadClaimFieldPresetById('samsung-life.claim_form.v1')).fields,
  )
  const values = resolveInsuranceClaimFieldValues(
    fields,
    {
      ...sampleInput,
      claimData: {
        ...sampleInput.claimData,
        medicalAid: 'yes',
        medicalAidYes: 'yes',
        medicalAidNo: 'no',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(values.claim_medical_aid_yes, '')
  assert.equal(values.claim_medical_aid_no, '')
})

function presetFieldsSubset(allFields, keys) {
  const want = new Set(keys)
  return allFields.filter((f) => want.has(String(f.fieldKey ?? '')))
}

const notifySampleExtra = {
  notifyName: '별도담당',
  notifyPhone: '010-5555-6666',
  notifyRelation: '친구',
  plannerName: '김설계',
  plannerPhone: '010-7777-8888',
}

test('보상안내 notifyTarget — 현대해상(통합 체크·성명·연락처·설계사 SMS)', async () => {
  const all = normalizePresetFields((await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')).fields)
  const keys = [
    'claim_notify_target',
    'claim_notify_name',
    'claim_notify_phone',
    'claim_planner_sms',
  ]
  const fields = presetFieldsSubset(all, keys)

  const plannerInput = {
    ...sampleInput,
    plannerSnapshot: { name: '로그인설계', phone: '010-9000-1000' },
    claimData: { ...sampleInput.claimData, notifyTarget: 'planner', ...notifySampleExtra },
  }
  const plannerValues = resolveInsuranceClaimFieldValues(fields, plannerInput, { documentType: 'claim_form' })
  assert.equal(plannerValues.claim_notify_target, 'other')
  assert.equal(plannerValues.claim_planner_sms, 'yes')
  assert.equal(plannerValues.claim_notify_name, '김설계')
  assert.equal(plannerValues.claim_notify_phone, '010-7777-8888')

  const insuredValues = resolveInsuranceClaimFieldValues(
    fields,
    { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget: 'insured', ...notifySampleExtra } },
    { documentType: 'claim_form' },
  )
  assert.equal(insuredValues.claim_notify_target, 'insured')
  assert.equal(insuredValues.claim_notify_name, '피보험자')
  assert.equal(insuredValues.claim_notify_phone, '010-1111-2222')
  assert.equal(insuredValues.claim_planner_sms, '')

  const contractorValues = resolveInsuranceClaimFieldValues(
    fields,
    { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget: 'contractor', ...notifySampleExtra } },
    { documentType: 'claim_form' },
  )
  assert.equal(contractorValues.claim_notify_target, 'contractor')
  assert.equal(contractorValues.claim_notify_name, '계약자')
  assert.equal(contractorValues.claim_notify_phone, '010-3333-4444')

  const otherValues = resolveInsuranceClaimFieldValues(
    fields,
    { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget: 'other', ...notifySampleExtra } },
    { documentType: 'claim_form' },
  )
  assert.equal(otherValues.claim_notify_target, 'other')
  assert.equal(otherValues.claim_notify_name, '별도담당')
  assert.equal(otherValues.claim_notify_phone, '010-5555-6666')
})

test('보상안내 notifyTarget — KB손보(기타 전용 성명·관계는 피보험/계약자 시 공란)', async () => {
  const all = normalizePresetFields((await loadClaimFieldPresetById('kb-insurance.claim_form.v1')).fields)
  const fields = presetFieldsSubset(all, [
    'claim_notify_target_insured',
    'claim_notify_target_contractor',
    'claim_notify_target_other',
    'claim_notify_name',
    'account_relation',
    'claim_notify_phone',
  ])
  const base = {
    ...sampleInput,
    claimData: { ...sampleInput.claimData, ...notifySampleExtra },
  }

  for (const target of ['insured', 'contractor']) {
    const values = resolveInsuranceClaimFieldValues(
      fields,
      { ...base, claimData: { ...base.claimData, notifyTarget: target } },
      { documentType: 'claim_form' },
    )
    assert.equal(values.claim_notify_name, '', target)
    assert.equal(values.account_relation, '', target)
    assert.equal(isCheckboxPlacementChecked(values[`claim_notify_target_${target}`], fields.find((f) => f.fieldKey === `claim_notify_target_${target}`).placements[0]), true, target)
  }

  const otherValues = resolveInsuranceClaimFieldValues(
    fields,
    { ...base, claimData: { ...base.claimData, notifyTarget: 'other' } },
    { documentType: 'claim_form' },
  )
  assert.equal(otherValues.claim_notify_name, '별도담당')
  assert.equal(otherValues.account_relation, '친구')
  assert.equal(otherValues.claim_notify_phone, '010-5555-6666')

  const plannerValues = resolveInsuranceClaimFieldValues(
    fields,
    {
      ...base,
      plannerSnapshot: { name: '스냅설계', phone: '010-2222-3333' },
      claimData: {
        ...base.claimData,
        notifyTarget: 'planner',
        notifyName: '',
        notify_name: '',
        plannerName: '',
        planner_name: '',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(plannerValues.claim_notify_name, '스냅설계')
  assert.equal(plannerValues.account_relation, '친구')
})

test('보상안내 notifyTarget — 한화/흥국생명 설계사 SMS yes·no', async () => {
  for (const presetId of ['hanwha-life.claim_form.v1', 'heungkuk-life.claim_form.v1']) {
    const all = normalizePresetFields((await loadClaimFieldPresetById(presetId)).fields)
    const fields = presetFieldsSubset(all, ['claim_planner_sms_yes', 'claim_planner_sms_no'])
    if (fields.length < 2) {
      continue
    }
    const plannerValues = resolveInsuranceClaimFieldValues(
      fields,
      { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget: 'planner' } },
      { documentType: 'claim_form' },
    )
    assert.equal(
      isCheckboxPlacementChecked(plannerValues.claim_planner_sms_yes, fields[0].placements[0]),
      true,
      presetId,
    )
    assert.equal(plannerValues.claim_planner_sms_no, '', presetId)

    const insuredValues = resolveInsuranceClaimFieldValues(
      fields,
      { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget: 'insured' } },
      { documentType: 'claim_form' },
    )
    assert.equal(insuredValues.claim_planner_sms_yes, '', presetId)
    assert.equal(insuredValues.claim_planner_sms_no, '', presetId)
  }
})

test('보상안내 notifyTarget — 오배치 claim_notify_target_* 억제(DB·교보·신한라이프)', async () => {
  const dbFields = normalizePresetFields((await loadClaimFieldPresetById('db-life.claim_form.v1')).fields)
  const dbMis = dbFields.find((f) => f.fieldKey === 'claim_notify_target_insured')
  const dbValues = resolveInsuranceClaimFieldValues(
    [dbMis],
    { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget: 'insured' } },
    { documentType: 'claim_form' },
  )
  assert.equal(dbValues.claim_notify_target_insured, '')

  const kyoboFields = normalizePresetFields((await loadClaimFieldPresetById('kyobo-life.claim_form.v1')).fields)
  const kyoboMis = kyoboFields.find((f) => f.fieldKey === 'claim_notify_target_insured')
  const kyoboValues = resolveInsuranceClaimFieldValues(
    [kyoboMis],
    { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget: 'insured' } },
    { documentType: 'claim_form' },
  )
  assert.equal(kyoboValues.claim_notify_target_insured, '')

  const shinhanFields = normalizePresetFields((await loadClaimFieldPresetById('shinhan-life.claim_form.v1')).fields)
  const shinhanSubset = presetFieldsSubset(shinhanFields, [
    'claim_notify_target_insured',
    'claim_notify_target_contractor',
  ])
  const shinhanValues = resolveInsuranceClaimFieldValues(
    shinhanSubset,
    { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget: 'insured' } },
    { documentType: 'claim_form' },
  )
  assert.equal(shinhanValues.claim_notify_target_insured, '')
  assert.equal(shinhanValues.claim_notify_target_contractor, '')
})

test('보상안내 notifyTarget — AXA(other 옵션 없음) other·planner 선택 시 체크 공란', async () => {
  const all = normalizePresetFields((await loadClaimFieldPresetById('axa-general.claim_form.v1')).fields)
  const field = all.find((f) => f.fieldKey === 'claim_notify_target')
  for (const notifyTarget of ['other', 'planner']) {
    const values = resolveInsuranceClaimFieldValues(
      [field],
      { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget } },
      { documentType: 'claim_form' },
    )
    assert.equal(values.claim_notify_target, '', notifyTarget)
  }
  const insuredValues = resolveInsuranceClaimFieldValues(
    [field],
    { ...sampleInput, claimData: { ...sampleInput.claimData, notifyTarget: 'insured' } },
    { documentType: 'claim_form' },
  )
  assert.equal(insuredValues.claim_notify_target, 'insured')
})

test('보상안내 notifyTarget — AIA 수익자/청구인 성명은 notifyTarget으로 덮어쓰지 않음', async () => {
  const all = normalizePresetFields((await loadClaimFieldPresetById('aia-life.claim_form.v1')).fields)
  const field = all.find((f) => f.fieldKey === 'claim_notify_name')
  assert.match(String(field.label), /수익자/)
  const values = resolveInsuranceClaimFieldValues(
    [field],
    {
      ...sampleInput,
      claimData: {
        ...sampleInput.claimData,
        notifyTarget: 'insured',
        notifyName: '덮어쓰면안됨',
        claim_notify_name: '직접입력',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(values.claim_notify_name, '직접입력')
  assert.notEqual(values.claim_notify_name, '덮어쓰면안됨')
  assert.notEqual(values.claim_notify_name, '피보험자')
})

test('보상안내 notifyTarget=planner — stale notifyName/notifyPhone은 설계사 스냅샷보다 우선하지 않음', async () => {
  const all = normalizePresetFields((await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')).fields)
  const fields = presetFieldsSubset(all, ['claim_notify_name', 'claim_notify_phone'])
  const values = resolveInsuranceClaimFieldValues(
    fields,
    {
      ...sampleInput,
      plannerSnapshot: { name: '로그인설계', phone: '010-9000-1000' },
      claimData: {
        ...sampleInput.claimData,
        notifyTarget: 'planner',
        notifyName: '별도담당',
        notifyPhone: '010-5555-6666',
        plannerName: '',
        planner_name: '',
        plannerPhone: '',
        planner_phone: '',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(values.claim_notify_name, '로그인설계')
  assert.equal(values.claim_notify_phone, '010-9000-1000')
})

test('AIA doc148 — 수익자/청구인 성명 claim_notify_name 공란 시 수익자·피보험자 이름 폴백', async () => {
  const all = normalizePresetFields((await loadClaimFieldPresetById('aia-life.claim_form.v1')).fields)
  const field = all.find((f) => f.fieldKey === 'claim_notify_name')
  assert.match(String(field.label), /수익자/)

  const withBeneficiary = resolveInsuranceClaimFieldValues(
    [field],
    {
      ...sampleInput,
      beneficiarySnapshot: { name: '수익자甲' },
      claimData: {
        ...sampleInput.claimData,
        notifyTarget: 'other',
        notifyName: '기타담당',
        claim_notify_name: '',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(withBeneficiary.claim_notify_name, '수익자甲')

  const insuredOnly = resolveInsuranceClaimFieldValues(
    [field],
    {
      ...sampleInput,
      beneficiarySnapshot: {},
      claimData: {
        ...sampleInput.claimData,
        notifyTarget: 'other',
        notifyName: '기타담당',
        claim_notify_name: '',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(insuredOnly.claim_notify_name, '피보험자')
})
