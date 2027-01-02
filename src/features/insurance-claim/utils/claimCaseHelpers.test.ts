import { describe, expect, it } from 'vitest'
import type { ClaimDocumentFieldSpec } from '../api/claimRequestsApi'
import type { ClaimCaseCommonData } from '../api/claimCasesApi'
import {
  canSelectClaimCompany,
  caseStatusLabel,
  clearClaimCompanySelection,
  computeAgeFromSsn,
  defaultGuardianFromCommon,
  isMinorInsuredFromPerson,
  isSamePersonIdentity,
  estimateMaxCharsForTemplateField,
  faxStatusLabel,
  formatClaimCaseNumber,
  getGuardian2SectionSpec,
  getIdentitySectionSpec,
  getNotifyChannelSectionSpec,
  hasStoredNotifyChannelPreference,
  isNotifyChannelsUnset,
  isMinorInsuredFromSsn,
  readNotifyChannelsFromClaimData,
  serializeNotifyChannels,
  shouldProtectNotifyChannelsFromAutoDefault,
  isTemplateFieldHiddenForClaimType,
  longTextOverflowWarning,
  maskResidentNumber,
  claimIdentityDetailsClearPatch,
  resolvePaymentHolderFromCommonData,
  areCompanyFieldSummariesSyncedWithSelection,
  serializeCommonDataForSave,
  toggleClaimCompanySelection,
  unionTemplateFieldsAcrossCompanies,
  validateClaimInfoStepMinimal,
  type SelectedCompanyFieldSummary,
} from './claimCaseHelpers'

describe('maskResidentNumber', () => {
  it('masks tail digits', () => {
    expect(maskResidentNumber('840215-1234567')).toBe('840215-*******')
  })
})

describe('minor age', () => {
  it('detects minor from ssn', () => {
    const ref = new Date('2026-06-01')
    expect(isMinorInsuredFromSsn('101231-4123456', ref)).toBe(true)
    expect(computeAgeFromSsn('840215-1234567', ref)).toBeGreaterThanOrEqual(19)
  })
})

describe('unionTemplateFieldsAcrossCompanies', () => {
  it('deduplicates by mapping key', () => {
    const a: ClaimDocumentFieldSpec[] = [
      { fieldKey: 'claim_accident_date', label: '사고일', fieldType: 'date' },
    ]
    const b: ClaimDocumentFieldSpec[] = [
      { fieldKey: 'claim_accident_date', label: '사고일', fieldType: 'date', required: true },
    ]
    const merged = unionTemplateFieldsAcrossCompanies([a, b])
    expect(merged.length).toBe(1)
    expect(merged[0]?.required).toBe(true)
  })
})

describe('estimateMaxCharsForTemplateField', () => {
  it('approximates from placement width', () => {
    const n = estimateMaxCharsForTemplateField({
      fieldKey: 'claim_accident_content',
      label: '사고경위',
      placements: [{ width: 190, height: 40 }],
    })
    expect(n).toBeGreaterThan(10)
    expect(longTextOverflowWarning('x'.repeat((n ?? 0) + 5), n)).toMatch(/최대 약/)
  })
})

describe('claimIdentityDetailsClearPatch', () => {
  it('clears identity type and detail aliases', () => {
    const patch = claimIdentityDetailsClearPatch()
    expect(patch.identityType).toBe('')
    expect(patch.identityIssuer).toBe('')
    expect(patch.driver_license_number).toBe('')
  })
})

describe('resolvePaymentHolderFromCommonData', () => {
  it('holder mode insured does not use beneficiary relation', () => {
    const common: ClaimCaseCommonData = {
      insured: { name: '피보', ssn: '100101-3000001', phone: '' },
      contractorMode: 'same',
      contractor: { name: '', ssn: '', phone: '' },
      beneficiaryMode: 'custom',
      beneficiary: { name: '수익자', ssn: '800101-2000002', phone: '', relationToInsured: '배우자' },
      claimData: {},
      paymentData: { holderMode: 'insured', accountType: 'manual', holderRelation: '' },
    }
    expect(resolvePaymentHolderFromCommonData(common).relation).toBe('')
  })

  it('uses contractor when holder mode is contractor', () => {
    const common: ClaimCaseCommonData = {
      insured: { name: '피보', ssn: '', phone: '' },
      contractorMode: 'different',
      contractor: { name: '계약', ssn: '111111-1', phone: '' },
      beneficiaryMode: 'insured',
      beneficiary: { name: '', ssn: '', phone: '' },
      claimData: {},
      paymentData: { holderMode: 'contractor', accountType: 'manual' },
    }
    expect(resolvePaymentHolderFromCommonData(common).name).toBe('계약')
  })
})

const minimalCommon = (): ClaimCaseCommonData => ({
  insured: { name: '홍길동', ssn: '', phone: '' },
  contractorMode: 'same',
  contractor: { name: '', ssn: '', phone: '' },
  beneficiaryMode: 'insured',
  beneficiary: { name: '', ssn: '', phone: '' },
  claimData: {},
  paymentData: {},
})

describe('validateClaimInfoStepMinimal', () => {
  it('requires insured name and claim type', () => {
    expect(
      validateClaimInfoStepMinimal({
        insured: { name: '', ssn: '', phone: '' },
        contractorMode: 'same',
        contractor: { name: '', ssn: '', phone: '' },
        beneficiaryMode: 'insured',
        beneficiary: { name: '', ssn: '', phone: '' },
        claimData: {},
        paymentData: {},
      }),
    ).toMatch(/피보험자/)
  })

  it('does not require accident date for disease', () => {
    expect(
      validateClaimInfoStepMinimal({
        ...minimalCommon(),
        claimData: { claimType: 'disease' },
      }),
    ).toBeNull()
  })

  it('requires accident datetime for injury', () => {
    expect(
      validateClaimInfoStepMinimal({
        ...minimalCommon(),
        claimData: { claimType: 'injury' },
      }),
    ).toMatch(/사고일시/)
  })
})

describe('caseStatusLabel', () => {
  it('maps request-level statuses in Korean', () => {
    expect(caseStatusLabel('downloaded')).toBe('다운로드됨')
    expect(caseStatusLabel('fax_ready')).toBe('팩스 준비')
    expect(caseStatusLabel('fax_sent')).toBe('팩스 발송')
    expect(caseStatusLabel('failed')).toBe('실패')
    expect(caseStatusLabel('cancelled')).toBe('취소')
  })
})

describe('formatClaimCaseNumber', () => {
  it('uses Asia/Seoul calendar date for UTC timestamps', () => {
    expect(formatClaimCaseNumber(42, '2026-12-07T16:30:00.000Z')).toBe('FC-20261208-42')
  })
})

describe('isTemplateFieldHiddenForClaimType', () => {
  it('hides accident datetime/place for disease only', () => {
    expect(isTemplateFieldHiddenForClaimType('claim_accident_datetime', 'disease')).toBe(true)
    expect(isTemplateFieldHiddenForClaimType('claim_accident_place', 'disease')).toBe(true)
    expect(isTemplateFieldHiddenForClaimType('claim_accident_datetime', 'injury')).toBe(false)
    expect(isTemplateFieldHiddenForClaimType('claim_accident_place', 'traffic')).toBe(false)
    expect(isTemplateFieldHiddenForClaimType('claim_type_disease', 'injury')).toBe(true)
  })
})

describe('company multi-select', () => {
  it('toggle and clear respect locks', () => {
    expect(toggleClaimCompanySelection([1], 2, new Set())).toEqual([1, 2])
    expect(clearClaimCompanySelection(new Set([3]))).toEqual([3])
    expect(canSelectClaimCompany(false, false)).toBe(false)
  })
})

describe('faxStatusLabel', () => {
  it('never shows sent for not_ready', () => {
    expect(faxStatusLabel('not_ready')).toBe('팩스 미연동')
    expect(faxStatusLabel('pending')).toBe('발송 대기 준비')
    expect(faxStatusLabel('sent')).toBe('발송 완료')
  })
})

describe('serializeCommonDataForSave guardian', () => {
  const minorCommon = (): ClaimCaseCommonData => ({
    insured: { name: '미성년', ssn: '150101-3234567', phone: '' },
    contractorMode: 'different',
    contractor: { name: '계약부모', ssn: '800101-1234567', phone: '010-1111-2222', relationToInsured: '부' },
    beneficiaryMode: 'insured',
    beneficiary: { name: '', ssn: '', phone: '' },
    guardian: null,
    claimData: {},
    paymentData: {},
  })

  it('does not auto-fill guardian from contractor when minor and unconfirmed', () => {
    const saved = serializeCommonDataForSave(minorCommon())
    expect(saved.guardian).toBeNull()
  })

  it('keeps contractor confirmation flags without guardian payload', () => {
    const saved = serializeCommonDataForSave({
      ...minorCommon(),
      guardianMode: 'contractor',
      guardianConfirmedAsContractor: true,
    })
    expect(saved.guardian).toBeNull()
    expect(saved.guardianMode).toBe('contractor')
    expect(saved.guardianConfirmedAsContractor).toBe(true)
  })

  it('infers custom mode for legacy saved distinct guardian without guardianMode', () => {
    const saved = serializeCommonDataForSave({
      ...minorCommon(),
      guardian: { name: '삼촌', ssn: '790101-1234567', phone: '010', relationToInsured: '삼촌' },
    })
    expect(saved.guardianMode).toBe('custom')
    expect(saved.guardian?.name).toBe('삼촌')
  })

  it('does not infer custom when guardian matches contractor', () => {
    const saved = serializeCommonDataForSave({
      ...minorCommon(),
      guardian: { name: '계약부모', ssn: '800101-1234567', phone: '010' },
    })
    expect(saved.guardianMode).not.toBe('custom')
    expect(saved.guardian).toBeNull()
  })

  it('keeps custom guardian when guardianMode is custom', () => {
    const saved = serializeCommonDataForSave({
      ...minorCommon(),
      guardianMode: 'custom',
      guardian: { name: '직접입력', ssn: '700101-1234567', phone: '010-9999-8888' },
    })
    expect(saved.guardian?.name).toBe('직접입력')
    expect(saved.guardian?.name).not.toBe(defaultGuardianFromCommon(minorCommon()).name)
  })

  it('clears guardian for adult when name empty', () => {
    const saved = serializeCommonDataForSave({
      ...minorCommon(),
      insured: { name: '성인', ssn: '900101-1234567', phone: '' },
      guardian: null,
    })
    expect(saved.guardian).toBeNull()
  })
})

describe('isMinorInsuredFromPerson age boundary', () => {
  const ref = new Date('2026-06-15T12:00:00+09:00')

  it('treats exact 19th birthday as adult', () => {
    expect(isMinorInsuredFromPerson({ ssn: '070615-3123456' }, ref)).toBe(false)
  })

  it('treats day before 19th birthday as minor', () => {
    expect(isMinorInsuredFromPerson({ ssn: '070616-3123456' }, ref)).toBe(true)
  })

  it('returns false when birth cannot be resolved', () => {
    expect(isMinorInsuredFromPerson({ name: '미상' }, ref)).toBe(false)
  })
})

describe('isSamePersonIdentity', () => {
  it('matches name only when ssn missing', () => {
    expect(isSamePersonIdentity({ name: '아이' }, { name: '아이', ssn: '' })).toBe(true)
  })

  it('requires matching ssn when both present', () => {
    expect(
      isSamePersonIdentity(
        { name: '김', ssn: '800101-1234567' },
        { name: '김', ssn: '800101-2234567' },
      ),
    ).toBe(false)
  })
})

describe('multi-insurer conditional section union', () => {
  const samsungLife: SelectedCompanyFieldSummary = {
    companyId: 1,
    companyName: '삼성생명',
    fieldKeys: ['claim_identity_resident_id', 'claim_resident_id_issue_date'],
  }
  const samsungFire: SelectedCompanyFieldSummary = {
    companyId: 2,
    companyName: '삼성화재',
    fieldKeys: ['claim_accident_date'],
  }

  it('getIdentitySectionSpec unions identity insurers only', () => {
    const spec = getIdentitySectionSpec([samsungLife, samsungFire])
    expect(spec.visible).toBe(true)
    expect(spec.companyNames).toEqual(['삼성생명'])
    expect(spec.supportedTypes).toContain('resident_id')
  })

  it('getIdentitySectionSpec unions detail flags across insurers', () => {
    const lina: SelectedCompanyFieldSummary = {
      companyId: 3,
      companyName: '라이나생명',
      fieldKeys: ['claim_identity_issuer', 'claim_identity_resident_id'],
    }
    const shinhan: SelectedCompanyFieldSummary = {
      companyId: 4,
      companyName: '신한라이프',
      fieldKeys: ['claim_driver_license_serial', 'claim_identity_driver_license'],
    }
    const spec = getIdentitySectionSpec([lina, shinhan])
    expect(spec.needsIssuer).toBe(true)
    expect(spec.needsDriverSerial).toBe(true)
    expect(spec.supportedTypes).toEqual(['resident_id', 'driver_license'])
  })

  it('getGuardian2SectionSpec matches guardian2 field keys', () => {
    const spec = getGuardian2SectionSpec([
      { companyId: 1, companyName: '메트라이프', fieldKeys: ['consent_signature_guardian_2'] },
      { companyId: 2, companyName: 'DB손보', fieldKeys: ['claim_accident_date'] },
    ])
    expect(spec.visible).toBe(true)
    expect(spec.companyNames).toEqual(['메트라이프'])
  })

  it('getNotifyChannelSectionSpec unions channels and auxiliary company names', () => {
    const spec = getNotifyChannelSectionSpec([
      {
        companyId: 1,
        companyName: 'NH농협생명',
        fieldKeys: ['claim_notify_channel_sms', 'claim_notify_mail_address'],
      },
      {
        companyId: 2,
        companyName: '푸본현대생명',
        fieldKeys: ['claim_notify_channel_fax', 'claim_notify_fax'],
      },
    ])
    expect(spec.channels).toEqual(expect.arrayContaining(['sms', 'fax']))
    expect(spec.mailAddressCompanyNames).toEqual(['NH농협생명'])
    expect(spec.faxNumberCompanyNames).toEqual(['푸본현대생명'])
  })

  it('getNotifyChannelSectionSpec — 통합 claim_notify_channel만 있으면 fax 채널 미노출', () => {
    const spec = getNotifyChannelSectionSpec([
      { companyId: 1, companyName: '현대해상', fieldKeys: ['claim_notify_channel'] },
    ])
    expect(spec.channels).toEqual(['sms', 'phone', 'mail', 'email'])
    expect(spec.channels).not.toContain('fax')
  })

})

describe('notify channel defaults', () => {
  const linaSummary: SelectedCompanyFieldSummary = {
    companyId: 2,
    companyName: '라이나생명',
    fieldKeys: ['claim_notify_channel_sms'],
  }

  const minimalCommon = (claimData: Record<string, string> = {}): ClaimCaseCommonData => ({
    insured: { name: '홍길동', ssn: '900101-1234567', phone: '', address: '', job: '' },
    contractorMode: 'same',
    contractor: { name: '', ssn: '', phone: '' },
    beneficiaryMode: 'insured',
    beneficiary: { name: '', ssn: '', phone: '' },
    claimData,
    paymentData: { accountType: 'auto_debit' },
  })

  it('isNotifyChannelsUnset is true until keys are written', () => {
    expect(isNotifyChannelsUnset({})).toBe(true)
    expect(isNotifyChannelsUnset({ notifyChannels: serializeNotifyChannels([]) })).toBe(false)
    expect(isNotifyChannelsUnset({ notify_channels: serializeNotifyChannels(['phone']) })).toBe(false)
  })

  it('serializeCommonDataForSave applies SMS default when section visible and unset', () => {
    const saved = serializeCommonDataForSave(minimalCommon({ claimType: 'disease' }), {
      companyFieldSummaries: [linaSummary],
    })
    expect(saved.claimData.notifyChannels).toBe(JSON.stringify(['sms']))
    expect(readNotifyChannelsFromClaimData(saved.claimData)).toEqual(['sms'])
  })

  it('serializeCommonDataForSave preserves explicit empty and existing selections', () => {
    const emptySaved = serializeCommonDataForSave(
      minimalCommon({ notifyChannels: JSON.stringify([]), claimType: 'disease' }),
      { companyFieldSummaries: [linaSummary] },
    )
    expect(readNotifyChannelsFromClaimData(emptySaved.claimData)).toEqual([])

    const phoneSaved = serializeCommonDataForSave(
      minimalCommon({ notifyChannels: JSON.stringify(['phone']) }),
      { companyFieldSummaries: [linaSummary] },
    )
    expect(readNotifyChannelsFromClaimData(phoneSaved.claimData)).toEqual(['phone'])
  })

  it('serializeCommonDataForSave skips default when notify section hidden', () => {
    const saved = serializeCommonDataForSave(minimalCommon(), {
      companyFieldSummaries: [
        { companyId: 1, companyName: '삼성생명', fieldKeys: ['claim_identity_resident_id'] },
      ],
    })
    expect(isNotifyChannelsUnset(saved.claimData)).toBe(true)
  })

  it('does not apply SMS default when case or request left draft / has legacy storage', () => {
    const summaries = { companyFieldSummaries: [linaSummary] }
    const unsetClaim = minimalCommon({ claimType: 'disease' })

    const readyCase = serializeCommonDataForSave(unsetClaim, {
      ...summaries,
      notifyContext: { caseStatus: 'ready', requests: [{ status: 'ready' }] },
    })
    expect(isNotifyChannelsUnset(readyCase.claimData)).toBe(true)

    const signedRequest = serializeCommonDataForSave(unsetClaim, {
      ...summaries,
      notifyContext: {
        caseStatus: 'draft',
        requests: [{ status: 'signature_pending' }],
      },
    })
    expect(isNotifyChannelsUnset(signedRequest.claimData)).toBe(true)

    const generated = serializeCommonDataForSave(unsetClaim, {
      ...summaries,
      notifyContext: {
        caseStatus: 'draft',
        requests: [{ status: 'draft', generated: true }],
      },
    })
    expect(isNotifyChannelsUnset(generated.claimData)).toBe(true)

    const legacy = serializeCommonDataForSave(
      minimalCommon({ claimType: 'disease', claim_notify_channel_sms: 'agree' }),
      summaries,
    )
    expect(isNotifyChannelsUnset(legacy.claimData)).toBe(true)
    expect(hasStoredNotifyChannelPreference(legacy)).toBe(true)

    expect(
      shouldProtectNotifyChannelsFromAutoDefault({
        caseStatus: 'draft',
        requests: [{ status: 'signature_pending' }],
      }),
    ).toBe(true)
    expect(
      shouldProtectNotifyChannelsFromAutoDefault({
        caseStatus: 'draft',
        requests: [{ status: 'draft' }],
      }),
    ).toBe(false)
  })

  it('skips SMS default while template is loading', () => {
    const saved = serializeCommonDataForSave(minimalCommon({ claimType: 'disease' }), {
      companyFieldSummaries: [linaSummary],
      notifyContext: { templateLoading: true },
    })
    expect(isNotifyChannelsUnset(saved.claimData)).toBe(true)
  })

  it('skips SMS default when summaries are stale vs selectedCompanyIds', () => {
    const staleSamsung: SelectedCompanyFieldSummary = {
      companyId: 1,
      companyName: '삼성생명',
      fieldKeys: ['claim_notify_channel_sms'],
    }
    expect(areCompanyFieldSummariesSyncedWithSelection([2], [linaSummary])).toBe(true)
    expect(areCompanyFieldSummariesSyncedWithSelection([2], [staleSamsung])).toBe(false)
    expect(areCompanyFieldSummariesSyncedWithSelection([2], [linaSummary, staleSamsung])).toBe(false)
    expect(areCompanyFieldSummariesSyncedWithSelection([2, 2], [linaSummary])).toBe(true)

    const saved = serializeCommonDataForSave(minimalCommon({ claimType: 'disease' }), {
      companyFieldSummaries: [staleSamsung],
      notifyContext: { selectedCompanyIds: [2], templateLoading: false },
    })
    expect(isNotifyChannelsUnset(saved.claimData)).toBe(true)
  })
})
