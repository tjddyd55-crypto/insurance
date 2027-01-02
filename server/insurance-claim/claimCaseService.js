import { createHash, randomUUID } from 'node:crypto'
import { isInsuredMinorAtKstToday, isSamePersonIdentity } from './claimSignerRoles.js'

/**
 * @typedef {object} ClaimCaseCommonData
 * @property {object} insured
 * @property {'same'|'different'} contractorMode
 * @property {object} contractor
 * @property {'insured'|'contractor'|'custom'} beneficiaryMode
 * @property {object} beneficiary
 * @property {object|null} [guardian]
 * @property {object|null} [guardian2]
 * @property {object|null} [claimant]
 * @property {object} claimData
 * @property {object} paymentData
 * @property {object} companySpecificFields
 */

function text(value) {
  return value == null ? '' : String(value).trim()
}

/**
 * @param {Pick<ClaimCaseCommonData, 'guardianMode'|'guardian'|'insured'|'contractor'|'contractorMode'>} common
 * @returns {'contractor'|'custom'}
 */
export function resolveEffectiveGuardianMode(common) {
  const raw = text(common?.guardianMode)
  if (raw === 'custom' || raw === 'contractor') return raw
  if (!isInsuredMinorAtKstToday(common?.insured?.ssn, common?.insured?.birthDate)) return 'contractor'
  const guardianName = text(common?.guardian?.name)
  if (!guardianName) return 'contractor'
  if (isSamePersonIdentity(common.guardian, common.insured)) return 'contractor'
  const contractorPerson =
    (common?.contractorMode ?? 'same') === 'same' ? common?.insured : common?.contractor
  if (isSamePersonIdentity(common.guardian, contractorPerson)) return 'contractor'
  return 'custom'
}

/** @param {unknown} raw */
export function normalizePaymentAccountType(raw) {
  const value = text(raw) || 'auto_debit'
  if (value === 'manual') {
    return 'normal'
  }
  return value
}

function deriveBirthDateFromSsn(ssn, birthDate) {
  const bd = text(birthDate)
  if (bd) return bd
  const digits = text(ssn).replace(/\D/g, '')
  if (digits.length >= 6) {
    return digits.slice(0, 6)
  }
  return ''
}

function insuredFromCustomerRow(customer) {
  if (!customer || typeof customer !== 'object') {
    return { name: '', ssn: '', birthDate: '', gender: '', phone: '', address: '', job: '', customerId: null }
  }
  return {
    name: text(customer.name),
    ssn: text(customer.ssn),
    birthDate: deriveBirthDateFromSsn(customer.ssn, customer.birth_date ?? customer.birthDate),
    gender: text(customer.gender),
    phone: text(customer.phone),
    address: text(customer.address),
    job: text(customer.job),
    customerId: customer.id != null ? Number(customer.id) : null,
  }
}

function emptyPerson() {
  return { customerId: null, name: '', ssn: '', phone: '', relationToInsured: '', address: '', job: '' }
}

function deepCloneJson(value) {
  return JSON.parse(JSON.stringify(value ?? {}))
}

/**
 * @param {object} params
 * @param {'new'|'reclaim'|'customer_app'} params.entryType
 * @param {object|null} [params.customer]
 * @param {object|null} [params.customerAppRequest]
 * @param {ClaimCaseCommonData|null} [params.sourceCase]
 * @returns {ClaimCaseCommonData}
 */
export function buildInitialCommonData({ entryType, customer, customerAppRequest, sourceCase }) {
  if (entryType === 'reclaim' && sourceCase?.commonData) {
    return deepCloneJson(sourceCase.commonData)
  }

  const insured = insuredFromCustomerRow(customer)
  /** @type {ClaimCaseCommonData} */
  const base = {
    insured,
    contractorMode: 'same',
    contractor: emptyPerson(),
    beneficiaryMode: 'insured',
    beneficiary: emptyPerson(),
    guardian: null,
    guardian2: null,
    claimant: null,
    claimData: { notifyTarget: 'insured', ...(entryType === 'new' || entryType === 'customer_app' ? { claimType: 'disease' } : {}) },
    paymentData: { accountType: 'auto_debit', bankName: '', accountNumber: '', accountHolder: '', holderMode: 'insured', holderSsn: '', holderRelation: '' },
    companySpecificFields: {},
  }

  if (entryType === 'customer_app' && customerAppRequest) {
    const memo = text(customerAppRequest.memo)
    const title = text(customerAppRequest.title)
    const parts = []
    if (title) parts.push(title)
    if (memo) parts.push(memo)
    if (parts.length > 0) {
      base.claimData = { ...base.claimData, claimDescription: parts.join('\n') }
    }
  }

  return base
}

function personSnapshot(person) {
  if (!person || typeof person !== 'object') {
    return { name: '', ssn: '', phone: '', address: '', job: '', relationToInsured: '' }
  }
  return {
    name: text(person.name),
    ssn: text(person.ssn),
    phone: text(person.phone),
    address: text(person.address),
    job: text(person.job),
    relationToInsured: text(person.relationToInsured),
    customerId: person.customerId != null ? person.customerId : undefined,
  }
}

function resolveBeneficiarySnapshot(common, overrides) {
  const mode = overrides?.beneficiary?.mode ?? common.beneficiaryMode ?? 'insured'
  if (mode === 'contractor') {
    return resolveContractorPerson(common, overrides)
  }
  if (mode === 'custom') {
    const custom = { ...common.beneficiary, ...overrides?.beneficiary }
    return personSnapshot(custom)
  }
  return personSnapshot(common.insured)
}

function resolveContractorPerson(common, overrides) {
  const mode = overrides?.contractorMode ?? common.contractorMode ?? 'same'
  if (mode === 'same' || mode === true) {
    return personSnapshot(common.insured)
  }
  const merged = { ...common.contractor, ...overrides?.contractor }
  return personSnapshot(merged)
}

function resolvePaymentHolder(common, overrides, beneficiarySnap, contractorSnap, insuredSnap) {
  const payment = { ...common.paymentData, ...overrides?.paymentData }
  const holderMode = payment.holderMode ?? 'insured'
  if (holderMode === 'custom') {
    return {
      ...payment,
      accountHolder: text(payment.accountHolder ?? payment.holderName),
      holderSsn: text(payment.holderSsn),
    }
  }
  let name = text(payment.accountHolder)
  let ssn = text(payment.holderSsn)
  if (!name) {
    if (holderMode === 'contractor') {
      name = contractorSnap.name
      ssn = ssn || contractorSnap.ssn
    } else if (holderMode === 'beneficiary') {
      name = beneficiarySnap.name
      ssn = ssn || beneficiarySnap.ssn
    } else if (holderMode === 'insured') {
      name = insuredSnap.name
      ssn = ssn || insuredSnap.ssn
    }
  }
  return {
    ...payment,
    accountHolder: name,
    holderSsn: ssn,
  }
}

/**
 * case 공통 데이터 + 보험회사별 override → stamp/PDF용 request 형태.
 *
 * @param {ClaimCaseCommonData} caseCommon
 * @param {object} [companyOverrides]
 */
export function resolveEffectiveRequestData(caseCommon, companyOverrides = {}) {
  const common = caseCommon ?? {}
  const overrides = companyOverrides ?? {}
  const insuredSnapshot = personSnapshot(common.insured)
  const contractorMode = overrides.contractorMode ?? common.contractorMode ?? 'same'
  const contractorSameAsInsured = contractorMode === 'same'
  const contractorSnapshot = contractorSameAsInsured ? null : resolveContractorPerson(common, overrides)
  const contractorForBeneficiary = contractorSameAsInsured
    ? insuredSnapshot
    : personSnapshot({ ...common.contractor, ...overrides.contractor })
  const beneficiarySnapshot = resolveBeneficiarySnapshot(common, overrides)
  const claimData = {
    ...(common.claimData ?? {}),
    ...(common.companySpecificFields ?? {}),
    ...(overrides.companySpecificFields ?? {}),
  }
  const paymentData = {
    ...resolvePaymentHolder(
      common,
      overrides,
      beneficiarySnapshot,
      contractorForBeneficiary,
      insuredSnapshot,
    ),
    accountType: normalizePaymentAccountType(
      { ...common.paymentData, ...overrides?.paymentData }.accountType,
    ),
  }
  const guardianMode = resolveEffectiveGuardianMode(common)
  const guardianConfirmedAsContractor = common.guardianConfirmedAsContractor === true
  let guardianSnapshot = null
  const insuredMinor = isInsuredMinorAtKstToday(common.insured?.ssn, common.insured?.birthDate)

  if (!insuredMinor) {
    if (text(common.guardian?.name)) {
      const explicit = personSnapshot(common.guardian)
      if (!isSamePersonIdentity(explicit, insuredSnapshot)) {
        guardianSnapshot = explicit
      }
    }
  } else if (guardianMode === 'custom') {
    if (text(common.guardian?.name) && !isSamePersonIdentity(common.guardian, common.insured)) {
      guardianSnapshot = personSnapshot(common.guardian)
    }
  } else if (
    guardianMode !== 'contractor' &&
    text(common.guardian?.name) &&
    !isSamePersonIdentity(common.guardian, common.insured)
  ) {
    guardianSnapshot = personSnapshot(common.guardian)
  } else if (
    !contractorSameAsInsured &&
    text(contractorSnapshot?.name) &&
    !isSamePersonIdentity(contractorSnapshot, insuredSnapshot) &&
    guardianConfirmedAsContractor
  ) {
    guardianSnapshot = {
      ...contractorSnapshot,
      relationToInsured: text(contractorSnapshot.relationToInsured) || '법정대리인',
    }
  }

  const guardian2Snapshot = common.guardian2 ? personSnapshot(common.guardian2) : null

  return {
    insuredSnapshot,
    contractorSameAsInsured,
    contractorSnapshot,
    claimData,
    paymentData,
    guardianSnapshot,
    guardian2Snapshot,
    beneficiarySnapshot,
    guardianMode,
    guardianConfirmedAsContractor,
    signatureData: {},
  }
}

function stableStringify(value) {
  if (value == null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }
  const keys = Object.keys(value).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`
}

/**
 * @param {object} effectiveData resolveEffectiveRequestData 결과
 * @param {number} companyId
 * @param {number[]} documentIds
 */
export function computeSignedContentHash(effectiveData, companyId, documentIds) {
  const payload = {
    insuredSnapshot: effectiveData.insuredSnapshot,
    contractorSameAsInsured: effectiveData.contractorSameAsInsured,
    contractorSnapshot: effectiveData.contractorSnapshot,
    claimData: effectiveData.claimData,
    paymentData: effectiveData.paymentData,
    guardianSnapshot: effectiveData.guardianSnapshot,
    guardian2Snapshot: effectiveData.guardian2Snapshot,
    beneficiarySnapshot: effectiveData.beneficiarySnapshot,
    guardianMode: effectiveData.guardianMode ?? 'contractor',
    guardianConfirmedAsContractor: effectiveData.guardianConfirmedAsContractor === true,
    companyId: Number(companyId),
    documentIds: [...(documentIds ?? [])].map(Number).sort((a, b) => a - b),
  }
  return createHash('sha256').update(stableStringify(payload), 'utf8').digest('hex')
}

/**
 * @param {unknown[]} current
 * @param {unknown[]} patch
 */
export function validateCaseAttachmentsPatch(current, patch) {
  if (!Array.isArray(patch)) {
    return { ok: false, message: '첨부 목록 형식이 올바르지 않습니다.' }
  }
  const byId = new Map()
  for (const item of current ?? []) {
    if (item && typeof item === 'object' && item.id) {
      byId.set(String(item.id), item)
    }
  }
  for (const item of patch) {
    if (!item || typeof item !== 'object' || !item.id) {
      return { ok: false, message: '첨부 항목 id가 필요합니다.' }
    }
    const prev = byId.get(String(item.id))
    if (!prev) {
      return { ok: false, message: '목록에 없는 첨부는 추가할 수 없습니다. 파일 업로드 API를 사용해 주세요.' }
    }
    if (item.storageKey != null && String(item.storageKey) !== String(prev.storageKey ?? '')) {
      return { ok: false, message: '첨부 storageKey는 변경할 수 없습니다.' }
    }
    if (item.source != null && String(item.source) !== String(prev.source ?? '')) {
      return { ok: false, message: '첨부 source는 변경할 수 없습니다.' }
    }
  }
  return { ok: true }
}

/**
 * @param {unknown[]} attachments
 * @param {{ sha256?: string, customerFileId?: number }} candidate
 */
export function findDuplicateAttachment(attachments, candidate) {
  const sha = text(candidate.sha256)
  const fileId = candidate.customerFileId != null ? Number(candidate.customerFileId) : null
  for (const item of attachments ?? []) {
    if (!item || typeof item !== 'object') continue
    if (sha && text(item.sha256) === sha) {
      return item
    }
    if (fileId != null && Number(item.customerFileId) === fileId) {
      return item
    }
  }
  return null
}

/**
 * 레거시 insurance_claim_requests → common_data
 * @param {object} request
 */
export function mapLegacyRequestToCommonData(request) {
  const insured = request.insuredSnapshot ?? {}
  const contractorSame = request.contractorSameAsInsured !== false
  return {
    insured: {
      name: text(insured.name),
      ssn: text(insured.ssn),
      birthDate: deriveBirthDateFromSsn(insured.ssn, insured.birthDate),
      gender: text(insured.gender),
      phone: text(insured.phone),
      address: text(insured.address),
      job: text(insured.job),
      customerId: request.customerId ?? null,
    },
    contractorMode: contractorSame ? 'same' : 'different',
    contractor: contractorSame ? emptyPerson() : personSnapshot(request.contractorSnapshot ?? {}),
    beneficiaryMode: 'insured',
    beneficiary: emptyPerson(),
    guardian: null,
    guardian2: null,
    claimant: null,
    claimData: { ...(request.claimData ?? {}) },
    paymentData: { accountType: 'auto_debit', ...(request.paymentData ?? {}) },
    companySpecificFields: {},
  }
}

/**
 * @param {object} request
 */
/**
 * 재청구 시 upload/inherited 첨부는 새 storage 키로 복사, customer_app 은 참조 유지.
 *
 * @param {object[]} attachments
 * @param {{ getBuffer: (key: string) => Promise<Buffer>, putBuffer: (key: string, buf: Buffer, contentType: string) => Promise<void>, buildKey: (fileName: string) => string }} deps
 */
export async function copyAttachmentsForReclaimCase(attachments, deps) {
  /** @type {object[]} */
  const out = []
  for (const item of attachments ?? []) {
    if (!item || typeof item !== 'object') continue
    if (item.source === 'customer_app') {
      out.push({
        ...item,
        id: randomUUID(),
      })
      continue
    }
    if ((item.source === 'upload' || item.source === 'inherited') && item.storageKey) {
      const buffer = await deps.getBuffer(String(item.storageKey))
      const storageKey = deps.buildKey(String(item.fileName ?? 'attachment'))
      const contentType = String(item.contentType ?? 'application/octet-stream')
      await deps.putBuffer(storageKey, buffer, contentType)
      out.push({
        ...item,
        id: randomUUID(),
        source: 'inherited',
        storageKey,
        addedAt: new Date().toISOString(),
      })
      continue
    }
    out.push({ ...item, id: randomUUID() })
  }
  return out
}

export function mapLegacyRequestToAttachments(request) {
  /** @type {object[]} */
  const out = []
  const meta = Array.isArray(request.additionalAttachmentMetadata) ? request.additionalAttachmentMetadata : []
  for (const item of meta) {
    if (!item || typeof item !== 'object') continue
    out.push({
      id: item.id ?? item.storageKey,
      source: 'inherited',
      storageKey: item.storageKey,
      fileName: item.fileName ?? 'attachment',
      contentType: item.contentType ?? 'application/octet-stream',
      size: item.size ?? 0,
      pageCount: item.pageCount ?? null,
      rotation: 0,
      sha256: item.sha256,
      addedAt: item.uploadedAt ?? item.addedAt ?? new Date().toISOString(),
    })
  }
  const selected = Array.isArray(request.selectedCustomerAttachmentIds)
    ? request.selectedCustomerAttachmentIds
    : []
  for (const fileId of selected) {
    const n = Number(fileId)
    if (!Number.isInteger(n) || n < 1) continue
    out.push({
      id: `customer-app-${n}`,
      source: 'customer_app',
      customerFileId: n,
      fileName: '',
      contentType: '',
      size: 0,
      pageCount: null,
      rotation: 0,
      addedAt: new Date().toISOString(),
    })
  }
  return out
}