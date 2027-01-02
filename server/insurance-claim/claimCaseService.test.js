import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildInitialCommonData,
  computeSignedContentHash,
  copyAttachmentsForReclaimCase,
  findDuplicateAttachment,
  resolveEffectiveGuardianMode,
  resolveEffectiveRequestData,
  validateCaseAttachmentsPatch,
  mapLegacyRequestToCommonData,
  normalizePaymentAccountType,
} from './claimCaseService.js'

test('normalizePaymentAccountType maps manual to normal', () => {
  assert.equal(normalizePaymentAccountType('manual'), 'normal')
  assert.equal(normalizePaymentAccountType('normal'), 'normal')
  assert.equal(normalizePaymentAccountType('auto_debit'), 'auto_debit')
})

test('buildInitialCommonData new: missing customer fields stay empty', () => {
  const data = buildInitialCommonData({
    entryType: 'new',
    customer: { id: 5, name: '아이' },
  })
  assert.equal(data.contractorMode, 'same')
  assert.equal(data.insured.name, '아이')
  assert.equal(data.insured.ssn, '')
  assert.equal(data.paymentData.accountType, 'auto_debit')
  assert.equal(data.claimData.notifyTarget, 'insured')
})

test('defaults newly created claims to disease and preserves reclaimed values', () => {
  assert.equal(buildInitialCommonData({ entryType: 'new', customer: {} }).claimData.claimType, 'disease')
  assert.equal(buildInitialCommonData({ entryType: 'customer_app', customer: {} }).claimData.claimType, 'disease')
  assert.equal(buildInitialCommonData({ entryType: 'reclaim', sourceCase: { commonData: { claimData: { claimType: 'injury' } } } }).claimData.claimType, 'injury')
})

test('buildInitialCommonData customer_app uses memo/title only for claimDescription', () => {
  const data = buildInitialCommonData({
    entryType: 'customer_app',
    customer: { id: 1, name: '홍' },
    customerAppRequest: { title: '제목', memo: '본문' },
  })
  assert.equal(data.claimData.claimDescription, '제목\n본문')
})

test('buildInitialCommonData reclaim deep-copies parties', () => {
  const source = {
    commonData: {
      insured: { name: '피보' },
      contractorMode: 'different',
      contractor: { name: '부모' },
      beneficiaryMode: 'contractor',
      claimData: { x: 1 },
      paymentData: { accountType: 'normal' },
      companySpecificFields: { a: 1 },
    },
  }
  const data = buildInitialCommonData({ entryType: 'reclaim', sourceCase: source })
  assert.equal(data.contractor.name, '부모')
  data.contractor.name = '변경'
  assert.equal(source.commonData.contractor.name, '부모')
})

test('resolveEffectiveRequestData applies per-insurer overrides', () => {
  const common = {
    insured: { name: '피', ssn: '1', phone: '', address: '', job: '' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    claimData: { claimDescription: 'base' },
    paymentData: { accountType: 'auto_debit', holderMode: 'insured', bankName: 'A' },
    companySpecificFields: { fieldA: 'x' },
  }
  const effective = resolveEffectiveRequestData(common, {
    contractorMode: 'different',
    contractor: { name: '계약', ssn: '2', phone: '', address: '', job: '' },
    paymentData: { holderMode: 'contractor', bankName: 'B', accountType: 'manual' },
    companySpecificFields: { fieldB: 'y' },
  })
  assert.equal(effective.paymentData.accountType, 'normal')
  assert.equal(effective.contractorSameAsInsured, false)
  assert.equal(effective.contractorSnapshot.name, '계약')
  assert.equal(effective.paymentData.bankName, 'B')
  assert.equal(effective.claimData.fieldB, 'y')
})

test('resolveEffectiveRequestData beneficiary and holder modes', () => {
  const common = {
    insured: { name: '피', ssn: '11', phone: '', address: '', job: '' },
    contractorMode: 'different',
    contractor: { name: '계', ssn: '22', phone: '', address: '', job: '' },
    beneficiaryMode: 'custom',
    beneficiary: { name: '수', ssn: '33', phone: '', address: '', job: '' },
    claimData: {},
    paymentData: { holderMode: 'beneficiary', accountHolder: '', bankName: '' },
    companySpecificFields: {},
  }
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.beneficiarySnapshot.name, '수')
  assert.equal(effective.paymentData.accountHolder, '수')
})

test('resolveEffectiveRequestData custom holder does not auto-fill holder SSN', () => {
  const common = {
    insured: { name: '피', ssn: '800101-1234567', phone: '', address: '', job: '' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    claimData: {},
    paymentData: {
      accountType: 'normal',
      holderMode: 'custom',
      accountHolder: '직접예금주',
      holderSsn: '',
      bankName: '국민',
      accountNumber: '123',
    },
    companySpecificFields: {},
  }
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.paymentData.accountHolder, '직접예금주')
  assert.equal(effective.paymentData.holderSsn, '')
})

test('computeSignedContentHash is stable and changes with data', () => {
  const a = resolveEffectiveRequestData({
    insured: { name: 'A', ssn: '', phone: '', address: '', job: '' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    claimData: {},
    paymentData: {},
    companySpecificFields: {},
  })
  const h1 = computeSignedContentHash(a, 3, [1, 2])
  const h2 = computeSignedContentHash(a, 3, [1, 2])
  assert.equal(h1, h2)
  const h3 = computeSignedContentHash(a, 3, [2, 1])
  assert.equal(h1, h3)
  a.claimData.foo = 'bar'
  const h4 = computeSignedContentHash(a, 3, [1, 2])
  assert.notEqual(h1, h4)
})

test('validateCaseAttachmentsPatch rejects injected storage keys', () => {
  const current = [{ id: 'a', source: 'upload', storageKey: 'k1' }]
  const bad = [{ id: 'a', source: 'upload', storageKey: 'k2' }]
  const check = validateCaseAttachmentsPatch(current, bad)
  assert.equal(check.ok, false)
  const newId = [{ id: 'b', source: 'upload', storageKey: 'k2' }]
  assert.equal(validateCaseAttachmentsPatch(current, newId).ok, false)
})

test('findDuplicateAttachment by sha256 and customerFileId', () => {
  const list = [{ sha256: 'abc', customerFileId: 9 }]
  assert.ok(findDuplicateAttachment(list, { sha256: 'abc' }))
  assert.ok(findDuplicateAttachment(list, { customerFileId: 9 }))
  assert.equal(findDuplicateAttachment(list, { sha256: 'xyz' }), null)
})

test('copyAttachmentsForReclaimCase copies upload and keeps customer_app refs', async () => {
  const calls = []
  const out = await copyAttachmentsForReclaimCase(
    [
      { id: '1', source: 'upload', storageKey: 'old', fileName: 'a.pdf', contentType: 'application/pdf' },
      { id: '2', source: 'customer_app', customerFileId: 5, fileName: 'b.jpg' },
    ],
    {
      getBuffer: async () => Buffer.from('%PDF-1'),
      putBuffer: async (key, buf) => { calls.push({ key, size: buf.length }) },
      buildKey: () => 'insurance/claim-cases/u/1/attachments/new.pdf',
    },
  )
  assert.equal(out.length, 2)
  assert.equal(out[0].storageKey, 'insurance/claim-cases/u/1/attachments/new.pdf')
  assert.equal(out[0].source, 'inherited')
  assert.equal(out[1].source, 'customer_app')
  assert.equal(out[1].customerFileId, 5)
  assert.equal(calls.length, 1)
})

test('resolveEffectiveGuardianMode treats legacy distinct guardian as custom', () => {
  const minor = {
    insured: { name: '아이', birthDate: '20150101', ssn: '' },
    contractorMode: 'different',
    contractor: { name: '어머니', ssn: '800101-2234567' },
    guardian: { name: '삼촌', ssn: '790101-1234567', relationToInsured: '삼촌' },
  }
  assert.equal(resolveEffectiveGuardianMode(minor), 'custom')
  const effective = resolveEffectiveRequestData(
    {
      ...minor,
      beneficiaryMode: 'insured',
      beneficiary: {},
      claimData: {},
      paymentData: {},
      companySpecificFields: {},
    },
    {},
  )
  assert.equal(effective.guardianMode, 'custom')
  assert.equal(effective.guardianSnapshot?.name, '삼촌')
})

test('mapLegacyRequestToCommonData maps snapshot fields', () => {
  const common = mapLegacyRequestToCommonData({
    customerId: 9,
    insuredSnapshot: { name: '피', ssn: '900101-1' },
    contractorSameAsInsured: false,
    contractorSnapshot: { name: '계' },
    claimData: { a: 1 },
    paymentData: { bankName: 'B' },
  })
  assert.equal(common.contractorMode, 'different')
  assert.equal(common.contractor.name, '계')
  assert.equal(common.claimData.a, 1)
})