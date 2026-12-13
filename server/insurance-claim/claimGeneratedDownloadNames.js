import { formatDateForFileName, sanitizeDownloadFileNamePart } from '../lib/claimRequestFileBundle.js'

const KIND_LABEL = Object.freeze({
  claim: '청구서',
  consent: '동의서',
  bundle: '청구서+동의서',
  full: '전체서류',
  claim_form: '청구서',
  consent_form: '동의서',
  bundle_form: '청구서+동의서',
})

/**
 * @param {string} customerName
 * @param {string} companyName
 * @param {'claim'|'consent'|'bundle'|'full'|string} kind
 * @param {unknown} dateLike
 */
export function buildClaimGeneratedDownloadFileName(customerName, companyName, kind, dateLike) {
  const name = sanitizeDownloadFileNamePart(customerName)
  const company = sanitizeDownloadFileNamePart(companyName)
  const docKind = KIND_LABEL[kind] ?? sanitizeDownloadFileNamePart(kind)
  const dateText = formatDateForFileName(dateLike)
  if (kind === 'full') return `${company}_청구서_${name}_${dateText}.pdf`.replace(/\s+/g, '_')
  const raw = `${name}_${company}_${docKind}_${dateText}.pdf`
  return raw.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_')
}

/**
 * @param {string} fileName
 */
export function assertDownloadFileNameHasNoSensitiveData(fileName) {
  const s = String(fileName ?? '')
  if (/\d{6}-\d{7}|\d{13}/.test(s)) {
    return false
  }
  if (/계좌|account/i.test(s)) {
    return false
  }
  return true
}