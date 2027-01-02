import assert from 'node:assert/strict'
import test from 'node:test'
import { isCheckboxPlacementChecked } from '../pdf-engine/renderer/checkboxStampLogic.js'
import {
  categorizeRelationToInsured,
  resolveInsuranceClaimFieldValues,
} from './claimFieldValueResolver.js'
import { resolveEffectiveRequestData } from './claimCaseService.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'

const IDENTITY_IDENTITY_KEYS = [
  'claim_identity_resident_id',
  'claim_identity_driver_license',
  'claim_identity_alien_card',
  'claim_identity_domestic_residence',
  'claim_resident_id_issue_date',
  'claim_driver_license_issue_date',
  'claim_alien_card_issue_date',
  'claim_identity_issue_date',
  'claim_identity_issuer',
  'claim_driver_license_number',
  'claim_driver_license_serial',
  'claim_alien_card_number',
  'claim_alien_card_serial',
  'claim_resident_id_number',
  'claim_domestic_residence_number',
]

const IDENTITY_PRESET_IDS = [
  'aia-life.claim_form.v1',
  'tongyang-life.claim_form.v1',
  'chubb-life.claim_form.v1',
  'nh-life.claim_form.v1',
  'lina-life.claim_form.v1',
  'kdb-life.claim_form.v1',
  'hana-life.claim_form.v1',
  'shinhan-life.claim_form.v1',
  'db-life.claim_form.v1',
  'samsung-life.claim_form.v1',
  'metlife.claim_form.v1',
  'mirae-asset-life.claim_form.v1',
  'fubon-hyundai-life.claim_form.v1',
]

function baseInput(overrides = {}) {
  return {
    insuredSnapshot: {
      name: '피보험자',
      ssn: '100101-3000001',
      phone: '010-1111-2222',
      job: '단일직장명',
    },
    contractorSameAsInsured: true,
    contractorSnapshot: null,
    beneficiarySnapshot: { name: '피보험자', ssn: '100101-3000001', relationToInsured: '본인' },
    paymentData: {
      accountHolder: '피보험자',
      holderRelation: '본인',
      accountType: 'normal',
    },
    claimData: {},
    signatureData: {},
    ...overrides,
  }
}

function identityPayload(type) {
  return {
    identityType: type,
    identityIssueDate: '20200315',
    identityIssuer: '서울시청',
    driverLicenseNumber: '11-22-333333-44',
    driverLicenseSerial: 'ENCRYPT1',
    alienCardNumber: '900101-5000001',
    alienCardSerial: 'ALN-SN',
    domesticResidenceNumber: '900101-6000001',
    residentIdNumber: '100101-3000001',
  }
}

function presetFieldsSubset(allFields, keys) {
  const want = new Set(keys)
  return allFields.filter((f) => want.has(f.fieldKey))
}

function fieldByKey(fields, key) {
  return fields.find((f) => f.fieldKey === key)
}

test('신원확인 — 13개 생보 프리셋·신분 유형별 resolver', async () => {
  const types = ['resident_id', 'driver_license', 'alien_card', 'domestic_residence']
  for (const presetId of IDENTITY_PRESET_IDS) {
    const all = normalizePresetFields((await loadClaimFieldPresetById(presetId)).fields)
    const keys = all.map((f) => f.fieldKey).filter((k) => IDENTITY_IDENTITY_KEYS.includes(k))
    if (keys.length === 0) {
      continue
    }
    const fields = presetFieldsSubset(all, keys)
    const input = baseInput({ claimData: identityPayload(types[0]) })

    for (const identityType of types) {
      input.claimData = { ...identityPayload(identityType) }
      const values = resolveInsuranceClaimFieldValues(fields, input, { documentType: 'claim_form' })

      const residentCb = fieldByKey(fields, 'claim_identity_resident_id')
      if (residentCb) {
        const checked = identityType === 'resident_id'
        assert.equal(
          isCheckboxPlacementChecked(values.claim_identity_resident_id, residentCb.placements[0]),
          checked,
          `${presetId} resident checkbox ${identityType}`,
        )
      }
      const driverCb = fieldByKey(fields, 'claim_identity_driver_license')
      if (driverCb) {
        assert.equal(
          isCheckboxPlacementChecked(values.claim_identity_driver_license, driverCb.placements[0]),
          identityType === 'driver_license',
          `${presetId} driver checkbox`,
        )
      }
      const alienCb = fieldByKey(fields, 'claim_identity_alien_card')
      if (alienCb) {
        assert.equal(
          isCheckboxPlacementChecked(values.claim_identity_alien_card, alienCb.placements[0]),
          identityType === 'alien_card',
          `${presetId} alien checkbox`,
        )
      }
      const domCb = fieldByKey(fields, 'claim_identity_domestic_residence')
      if (domCb) {
        assert.equal(
          isCheckboxPlacementChecked(values.claim_identity_domestic_residence, domCb.placements[0]),
          identityType === 'domestic_residence',
          `${presetId} domestic checkbox`,
        )
      }

      if (fieldByKey(fields, 'claim_driver_license_number') && identityType === 'driver_license') {
        assert.ok(String(values.claim_driver_license_number).includes('333333'), presetId)
      }
      if (fieldByKey(fields, 'claim_driver_license_number') && identityType !== 'driver_license') {
        assert.equal(values.claim_driver_license_number ?? '', '', presetId)
      }
    }
  }
})

test('신원확인 — 삼성생명 출력·삼성화재 무시(혼합 선택)', async () => {
  const lifeFields = normalizePresetFields(
    (await loadClaimFieldPresetById('samsung-life.claim_form.v1')).fields,
  )
  const fireFields = normalizePresetFields(
    (await loadClaimFieldPresetById('samsung-fire.claim_form.v1')).fields,
  )
  const lifeKeys = lifeFields
    .map((f) => f.fieldKey)
    .filter((k) => IDENTITY_IDENTITY_KEYS.includes(k))
  const lifeSubset = presetFieldsSubset(lifeFields, lifeKeys)
  const input = baseInput({
    claimData: identityPayload('driver_license'),
  })
  const lifeValues = resolveInsuranceClaimFieldValues(lifeSubset, input, { documentType: 'claim_form' })
  assert.ok(String(lifeValues.claim_driver_license_number).length > 0)

  const fireValues = resolveInsuranceClaimFieldValues(fireFields, input, { documentType: 'claim_form' })
  for (const key of lifeKeys) {
    assert.equal(fireValues[key] ?? '', '', `fire must ignore ${key}`)
  }
})

test('관계 — categorizeRelationToInsured', () => {
  assert.equal(categorizeRelationToInsured('본인'), 'self')
  assert.equal(categorizeRelationToInsured('배우자'), 'spouse')
  assert.equal(categorizeRelationToInsured('부'), 'parent')
  assert.equal(categorizeRelationToInsured('자녀'), 'child')
  assert.equal(categorizeRelationToInsured('형제'), 'sibling')
  assert.equal(categorizeRelationToInsured('친구'), 'other')
})

test('관계 — holderMode insured 시 수익자 관계로 account_relation 이 덮이지 않음', async () => {
  const hanwhaFields = presetFieldsSubset(
    normalizePresetFields((await loadClaimFieldPresetById('hanwha-life.claim_form.v1')).fields),
    ['account_relation'],
  )
  const values = resolveInsuranceClaimFieldValues(
    hanwhaFields,
    baseInput({
      beneficiarySnapshot: {
        name: '수익자',
        ssn: '800101-2000002',
        relationToInsured: '배우자',
      },
      paymentData: {
        holderMode: 'insured',
        accountHolder: '',
        holderRelation: '',
        accountType: 'normal',
      },
    }),
    { documentType: 'claim_form' },
  )
  assert.equal(values.account_relation, '본인')
})

test('관계 — holder SSN 없을 때 예금주 이름으로 피보험자·수익자 관계 추론', async () => {
  const hanwhaFields = presetFieldsSubset(
    normalizePresetFields((await loadClaimFieldPresetById('hanwha-life.claim_form.v1')).fields),
    ['account_relation'],
  )
  const insuredName = '피보험자'
  const insuredSsn = '100101-3000001'

  const insuredHolderValues = resolveInsuranceClaimFieldValues(
    hanwhaFields,
    baseInput({
      insuredSnapshot: { name: insuredName, ssn: insuredSsn, phone: '' },
      beneficiarySnapshot: {
        name: '수익자',
        ssn: '800101-2000002',
        relationToInsured: '배우자',
      },
      paymentData: {
        holderMode: 'insured',
        accountHolder: insuredName,
        holderSsn: '',
        holderRelation: '',
        accountType: 'normal',
      },
    }),
    { documentType: 'claim_form' },
  )
  assert.equal(insuredHolderValues.account_relation, '본인')

  const customBeneficiaryValues = resolveInsuranceClaimFieldValues(
    hanwhaFields,
    baseInput({
      insuredSnapshot: { name: insuredName, ssn: insuredSsn, phone: '' },
      beneficiarySnapshot: {
        name: '수익자',
        ssn: '800101-2000002',
        relationToInsured: '배우자',
      },
      paymentData: {
        holderMode: 'custom',
        accountHolder: '수익자',
        holderSsn: '',
        holderRelation: '',
        accountType: 'normal',
      },
    }),
    { documentType: 'claim_form' },
  )
  assert.equal(customBeneficiaryValues.account_relation, '배우자')

  const customInsuredNameValues = resolveInsuranceClaimFieldValues(
    hanwhaFields,
    baseInput({
      insuredSnapshot: { name: insuredName, ssn: insuredSsn, phone: '' },
      beneficiarySnapshot: {
        name: '수익자',
        ssn: '800101-2000002',
        relationToInsured: '배우자',
      },
      paymentData: {
        holderMode: 'custom',
        accountHolder: insuredName,
        holderSsn: '',
        holderRelation: '',
        accountType: 'normal',
      },
    }),
    { documentType: 'claim_form' },
  )
  assert.equal(customInsuredNameValues.account_relation, '본인')
})

test('관계 — 계약자·수익자 이름 일치·관계 공란이면 본인으로 추측하지 않음', async () => {
  const hanwhaFields = presetFieldsSubset(
    normalizePresetFields((await loadClaimFieldPresetById('hanwha-life.claim_form.v1')).fields),
    ['account_relation'],
  )
  const values = resolveInsuranceClaimFieldValues(
    hanwhaFields,
    baseInput({
      insuredSnapshot: { name: '피보', ssn: '100101-3000001', phone: '' },
      contractorSameAsInsured: false,
      contractorSnapshot: {
        name: '동명이인',
        ssn: '800101-2000001',
        relationToInsured: '',
      },
      beneficiarySnapshot: {
        name: '수익',
        ssn: '800101-2000002',
        relationToInsured: '배우자',
      },
      paymentData: {
        holderMode: 'custom',
        accountHolder: '동명이인',
        holderSsn: '',
        holderRelation: '',
        accountType: 'normal',
      },
    }),
    { documentType: 'claim_form' },
  )
  assert.equal(values.account_relation, '')
})

test('신원확인 — identityType 공란(명시 해제) 시 발급일·기관 PDF 미출력, 레거시 무타입 상세는 유지', async () => {
  const fields = presetFieldsSubset(
    normalizePresetFields((await loadClaimFieldPresetById('hana-life.claim_form.v1')).fields),
    ['claim_identity_issue_date', 'claim_identity_issuer'],
  )
  if (fields.length < 2) {
    return
  }
  const cleared = resolveInsuranceClaimFieldValues(
    fields,
    baseInput({
      claimData: {
        identityType: '',
        identity_type: '',
        identityIssueDate: '20200315',
        identityIssuer: '하나생명테스트',
      },
    }),
    { documentType: 'claim_form' },
  )
  assert.equal(cleared.claim_identity_issue_date ?? '', '')
  assert.equal(cleared.claim_identity_issuer ?? '', '')

  const legacy = resolveInsuranceClaimFieldValues(
    fields,
    baseInput({
      claimData: {
        identityIssueDate: '20200315',
        identityIssuer: '레거시기관',
      },
    }),
    { documentType: 'claim_form' },
  )
  assert.equal(legacy.claim_identity_issue_date, '20200315')
  assert.equal(legacy.claim_identity_issuer, '레거시기관')
})

test('관계 — holderRelation·체크박스·기타 텍스트·보상안내 관계 유지', async () => {
  const fubonAll = normalizePresetFields(
    (await loadClaimFieldPresetById('fubon-hyundai-life.claim_form.v1')).fields,
  )
  const fubonRel = presetFieldsSubset(fubonAll, [
    'account_relation_self',
    'account_relation_spouse',
    'account_relation_other',
    'account_relation',
  ])
  const spouseInput = baseInput({
    beneficiarySnapshot: { name: '수익자', ssn: '800101-2000002', relationToInsured: '배우자' },
    paymentData: { accountHolder: '수익자', holderRelation: '' },
  })
  const spouseValues = resolveInsuranceClaimFieldValues(fubonRel, spouseInput, { documentType: 'claim_form' })
  assert.equal(
    isCheckboxPlacementChecked(
      spouseValues.account_relation_spouse,
      fieldByKey(fubonRel, 'account_relation_spouse').placements[0],
    ),
    true,
  )
  assert.equal(spouseValues.account_relation, '')

  const otherInput = baseInput({
    beneficiarySnapshot: { name: '수익자', ssn: '770101-2000003', relationToInsured: '사촌' },
    paymentData: { accountHolder: '수익자', holderRelation: '' },
  })
  const otherValues = resolveInsuranceClaimFieldValues(fubonRel, otherInput, { documentType: 'claim_form' })
  assert.equal(
    isCheckboxPlacementChecked(
      otherValues.account_relation_other,
      fieldByKey(fubonRel, 'account_relation_other').placements[0],
    ),
    true,
  )
  assert.equal(otherValues.account_relation, '사촌')

  const hanwhaFields = presetFieldsSubset(
    normalizePresetFields((await loadClaimFieldPresetById('hanwha-life.claim_form.v1')).fields),
    ['account_relation'],
  )
  const hanwhaValues = resolveInsuranceClaimFieldValues(
    hanwhaFields,
    baseInput({
      beneficiarySnapshot: { name: '자녀', ssn: '150101-3000004', relationToInsured: '자녀' },
      paymentData: { holderRelation: '자녀' },
    }),
    { documentType: 'claim_form' },
  )
  assert.equal(hanwhaValues.account_relation, '자녀')

  const ablFields = presetFieldsSubset(
    normalizePresetFields((await loadClaimFieldPresetById('abl-life.claim_form.v1')).fields),
    ['account_relation'],
  )
  assert.equal(
    resolveInsuranceClaimFieldValues(
      ablFields,
      baseInput({ paymentData: { holderRelation: '본인' } }),
      { documentType: 'claim_form' },
    ).account_relation,
    '본인',
  )

  const kbAll = normalizePresetFields((await loadClaimFieldPresetById('kb-insurance.claim_form.v1')).fields)
  const kbFields = presetFieldsSubset(kbAll, ['account_relation', 'claim_notify_target_other', 'claim_notify_name'])
  const notifyValues = resolveInsuranceClaimFieldValues(
    kbFields,
    {
      ...baseInput(),
      claimData: {
        notifyTarget: 'other',
        notifyRelation: '친구',
        notifyName: '별도담당',
      },
    },
    { documentType: 'claim_form' },
  )
  assert.equal(notifyValues.account_relation, '친구')
})

test('관계 — account_relation 프리셋 일괄(텍스트 필드)', async () => {
  const presetIds = [
    'tongyang-life.claim_form.v1',
    'nh-life.claim_form.v1',
    'lina-life.claim_form.v1',
    'kdb-life.claim_form.v1',
    'hana-life.claim_form.v1',
    'db-life.claim_form.v1',
    'kb-life.claim_form.v1',
    'kyobo-life.claim_form.v1',
    'im-life.claim_form.v1',
    'bnp-cardif-life.claim_form.v1',
    'nh-fire.claim_form.v1',
    'kb-insurance.claim_form.v1',
    'lotte-insurance.claim_form.v1',
    'meritz-fire.claim_form.v1',
    'heungkuk-fire.claim_form.v1',
    'heungkuk-life.claim_form.v1',
    'db-insurance.claim_form.v1',
    'hana-insurance.claim_form.v1',
    'lina-general.claim_form.v1',
    'aig-korea.claim_form.v1',
  ]
  const input = baseInput({
    paymentData: { holderRelation: '배우자', accountHolder: '배우자' },
    beneficiarySnapshot: { name: '배우자', ssn: '800101-2000002', relationToInsured: '배우자' },
  })
  for (const presetId of presetIds) {
    const all = normalizePresetFields((await loadClaimFieldPresetById(presetId)).fields)
    const relField = all.find((f) => f.fieldKey === 'account_relation' || f.fieldKey === 'payment_account_relation')
    if (!relField) {
      continue
    }
    const values = resolveInsuranceClaimFieldValues([relField], input, { documentType: 'claim_form' })
    assert.equal(values[relField.fieldKey], '배우자', presetId)
  }
})

test('미성년 피보험자 — guardian 1 계약자 fallback·동의서 guardian_2_name', () => {
  const common = {
    insured: {
      name: '미성년',
      ssn: '150101-3000011',
      birthDate: '2015-01-01',
      phone: '',
      address: '',
      job: '',
    },
    contractorMode: 'different',
    contractor: { name: '부모', ssn: '750101-1000001', phone: '', address: '', job: '', relationToInsured: '부' },
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
    guardian2: { name: '법정대리인2', ssn: '', phone: '', address: '', job: '' },
    claimData: {},
    paymentData: { accountType: 'auto_debit', holderMode: 'insured', bankName: '', accountNumber: '', accountHolder: '', holderSsn: '', holderRelation: '' },
    companySpecificFields: {},
  }
  const effective = resolveEffectiveRequestData({
    ...common,
    guardianConfirmedAsContractor: true,
  })
  assert.equal(effective.guardianSnapshot?.name, '부모')
  assert.equal(effective.guardianSnapshot?.relationToInsured, '부')

  const consentValues = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'guardian_2_name', fieldType: 'text', dataMapping: { dataSourceType: 'manual' } }],
    {
      insuredSnapshot: effective.insuredSnapshot,
      guardian2Snapshot: effective.guardian2Snapshot,
      claimData: {},
    },
    { documentType: 'consent_form', consentTarget: 'insured' },
  )
  assert.equal(consentValues.guardian_2_name, '법정대리인2')
})

test('안내방법 — 개별 체크·현대해상 다중·메리츠 보조 입력', async () => {
  const hyundaiAll = normalizePresetFields(
    (await loadClaimFieldPresetById('hyundai-marine.claim_form.v1')).fields,
  )
  const channelField = fieldByKey(hyundaiAll, 'claim_notify_channel')
  assert.ok(channelField)
  const multiValues = resolveInsuranceClaimFieldValues([channelField], baseInput({
    claimData: { notifyChannels: ['sms', 'mail', 'email'] },
  }), { documentType: 'claim_form' })
  const parsed = JSON.parse(multiValues.claim_notify_channel)
  assert.deepEqual(parsed.sort(), ['email', 'mail', 'sms'])

  const faxPlacement = channelField.placements.find((p) => p.optionValue === 'fax')
  assert.ok(faxPlacement)
  const hyundaiWithFax = resolveInsuranceClaimFieldValues([channelField], baseInput({
    claimData: { notifyChannels: ['sms', 'fax'] },
  }), { documentType: 'claim_form' })
  assert.equal(
    isCheckboxPlacementChecked(hyundaiWithFax.claim_notify_channel, faxPlacement),
    false,
    'fax 선택은 통합 claim_notify_channel 거부 칸에 매핑되면 안 됨',
  )
  assert.equal(hyundaiWithFax.claim_notify_channel, 'sms')

  const meritzAll = normalizePresetFields(
    (await loadClaimFieldPresetById('meritz-fire.claim_form.v1')).fields,
  )
  const extraField = fieldByKey(meritzAll, 'claim_notify_extra')
  const extraValues = resolveInsuranceClaimFieldValues(
    [extraField, fieldByKey(meritzAll, 'claim_notify_extra_fax')],
    baseInput({
      claimData: {
        notifyChannels: ['fax', 'phone'],
        notifyFax: '0211112222',
      },
    }),
    { documentType: 'claim_form' },
  )
  const extraParsed = JSON.parse(extraValues.claim_notify_extra)
  assert.deepEqual(extraParsed.sort(), ['fax', 'phone'])
  assert.equal(extraValues.claim_notify_extra_fax, '0211112222')

  const ablSmsField = fieldByKey(
    normalizePresetFields((await loadClaimFieldPresetById('abl-life.claim_form.v1')).fields),
    'claim_notify_channel_sms',
  )
  const smsValues = resolveInsuranceClaimFieldValues([ablSmsField], baseInput({
    claimData: { notifyChannels: ['sms', 'email'] },
  }), { documentType: 'claim_form' })
  assert.equal(
    isCheckboxPlacementChecked(smsValues.claim_notify_channel_sms, ablSmsField.placements[0]),
    true,
  )

  const dbLifeFields = normalizePresetFields(
    (await loadClaimFieldPresetById('db-life.claim_form.v1')).fields,
  )
  const dbMisplaced = resolveInsuranceClaimFieldValues(
    dbLifeFields,
    baseInput({
      claimData: {
        notifyChannels: ['sms'],
        notifyMailAddress: '서울시 우편',
      },
    }),
    { documentType: 'claim_form' },
  )
  assert.equal(dbMisplaced.claim_notify_channel_sms, '')
  assert.equal(dbMisplaced.claim_notify_channel_mail, '')
})

test('메리츠 — claim_workplace_name 은 직장 단일값', async () => {
  const meritzAll = normalizePresetFields(
    (await loadClaimFieldPresetById('meritz-fire.claim_form.v1')).fields,
  )
  const jobField = fieldByKey(meritzAll, 'claim_workplace_name')
  assert.ok(jobField)
  const values = resolveInsuranceClaimFieldValues([jobField], baseInput(), { documentType: 'claim_form' })
  assert.equal(values.claim_workplace_name, '단일직장명')
})