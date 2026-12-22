import assert from 'node:assert/strict'
import test from 'node:test'
import { isCheckboxPlacementChecked } from '../pdf-engine/renderer/checkboxStampLogic.js'
import { resolveInsuranceClaimFieldValues } from './claimFieldValueResolver.js'
import { applyConsentFormCheckboxValues } from './buildInsuranceClaimStampPayload.js'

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
