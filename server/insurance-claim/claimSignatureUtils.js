import { buildInsuranceClaimRequestStoragePrefix } from '../storage/insuranceStorageKeys.js'
import { birthYymmddFromPerson } from './claimSignerRoles.js'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/**
 * @param {Buffer} buffer
 */
export function assertPngSignatureBytes(buffer) {
  if (!buffer || buffer.length < PNG_MAGIC.length) {
    return { ok: false, message: 'PNG 서명 이미지가 올바르지 않습니다.' }
  }
  if (!buffer.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    return { ok: false, message: 'PNG 형식만 업로드할 수 있습니다.' }
  }
  if (buffer.length > 5 * 1024 * 1024) {
    return { ok: false, message: '서명 이미지는 5MB 이하여야 합니다.' }
  }
  return { ok: true }
}

/**
 * @param {string} storageKey
 * @param {string|number} userId
 * @param {string|number} claimRequestId
 */
export function assertSignatureStorageKeyForRequest(storageKey, userId, claimRequestId) {
  const prefix = buildInsuranceClaimRequestStoragePrefix({ userId, claimRequestId })
  const key = String(storageKey ?? '').trim()
  if (!key.startsWith(prefix)) {
    return { ok: false, message: '이 청구 요청에 속하지 않는 서명 파일입니다.' }
  }
  if (!key.includes('/signatures/')) {
    return { ok: false, message: '서명 저장 경로가 올바르지 않습니다.' }
  }
  return { ok: true }
}

/**
 * @param {object|null|undefined} request
 * @param {object|null|undefined} meta
 * @param {(string|number|null|undefined)[]} extraUserIds
 */
export function signatureStorageUserCandidates(request, meta, extraUserIds = []) {
  const candidates = new Set()
  const push = (value) => {
    const normalized = String(value ?? '').trim()
    if (normalized) candidates.add(normalized)
  }
  push(request?.createdBy)
  push(meta?.signedBy)
  push(meta?.storageOwnerId)
  for (const value of extraUserIds) push(value)
  return [...candidates]
}

/**
 * @param {{ original: object, request: object, getObject: (key: string) => Promise<Buffer>, extraUserIds?: (string|number|null|undefined)[] }} params
 */
export async function loadSignaturePngForRequest({ original, request, getObject, extraUserIds = [] }) {
  if (!original) return null
  const inline = String(original.inlinePngBase64 ?? '').trim()
  if (inline) {
    const png = Buffer.from(inline, 'base64')
    if (assertPngSignatureBytes(png).ok) return png
  }
  const sourceKey = String(original.storageKey ?? '').trim()
  if (!sourceKey) return null
  for (const userId of signatureStorageUserCandidates(request, original, extraUserIds)) {
    if (!assertSignatureStorageKeyForRequest(sourceKey, userId, request.id).ok) continue
    try {
      const png = await getObject(sourceKey)
      if (assertPngSignatureBytes(png).ok) return png
    } catch (error) {
      if (['NoSuchKey', 'NotFound'].includes(error?.name) || error?.$metadata?.httpStatusCode === 404) continue
      throw error
    }
  }
  return null
}

/**
 * @param {string} name
 */
export function maskKoreanPersonName(name) {
  const trimmed = String(name ?? '').trim()
  if (trimmed.length <= 1) return '*'
  if (trimmed.length === 2) {
    return `${trimmed[0]}*`
  }
  return `${trimmed[0]}${'*'.repeat(trimmed.length - 2)}${trimmed[trimmed.length - 1]}`
}

/**
 * @param {object} person
 * @param {string} birth6
 */
export function verifyPersonBirth6(person, birth6) {
  const expected = birthYymmddFromPerson(person?.ssn, person?.birthDate)
  const input = String(birth6 ?? '').replace(/\D/g, '').slice(0, 6)
  if (expected.length !== 6 || input.length !== 6) return false
  return expected === input
}

/**
 * @param {string} faxNumber
 */
export function normalizeClaimFaxNumberInput(faxNumber) {
  const digits = String(faxNumber ?? '').replace(/\D/g, '')
  if (digits.length < 9 || digits.length > 12) {
    return { ok: false, message: '팩스번호는 9~12자리 숫자여야 합니다.' }
  }
  return { ok: true, digits }
}