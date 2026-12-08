import jwt from 'jsonwebtoken'

export const CLAIM_SIGN_SESSION_KIND = 'claim_sign_session'
export const CLAIM_DOCUMENT_DOWNLOAD_KIND = 'claim_document_download'

/**
 * @param {object} payload
 * @param {string} jwtSecret
 * @param {string} [expiresIn]
 */
export function signClaimAccessToken(payload, jwtSecret, expiresIn = '30m') {
  if (!String(jwtSecret ?? '').trim()) {
    throw new Error('CLAIM_ACCESS_SECRET_MISSING')
  }
  return jwt.sign(payload, jwtSecret, { expiresIn })
}

/**
 * @param {string} rawToken
 * @param {string} jwtSecret
 * @param {string} expectedKind
 */
export function verifyClaimAccessToken(rawToken, jwtSecret, expectedKind) {
  if (!String(jwtSecret ?? '').trim()) return null
  try {
    const decoded = jwt.verify(String(rawToken ?? ''), jwtSecret)
    if (!decoded || typeof decoded !== 'object') return null
    if (String(decoded.kind ?? '') !== expectedKind) return null
    return decoded
  } catch {
    return null
  }
}

/**
 * @param {object} p
 * @param {number} p.linkId
 * @param {number} p.caseId
 * @param {string} p.signerRole
 * @param {string} jwtSecret
 */
export function signClaimSignSessionToken({ linkId, caseId, signerRole }, jwtSecret) {
  return signClaimAccessToken(
    {
      kind: CLAIM_SIGN_SESSION_KIND,
      linkId: Number(linkId),
      caseId: Number(caseId),
      signerRole: String(signerRole),
    },
    jwtSecret,
    '30m',
  )
}

/**
 * @param {object} p
 * @param {number} p.gaId
 * @param {number} p.requestId
 * @param {'claim'|'consent'|'bundle'|'full'} p.kind
 * @param {string} p.storageKey
 * @param {string} jwtSecret
 */
export function signClaimDocumentDownloadToken({ gaId, requestId, kind, storageKey }, jwtSecret) {
  return signClaimAccessToken(
    {
      kind: CLAIM_DOCUMENT_DOWNLOAD_KIND,
      gaId: Number(gaId),
      requestId: Number(requestId),
      docKind: String(kind),
      storageKey: String(storageKey),
    },
    jwtSecret,
    '10m',
  )
}