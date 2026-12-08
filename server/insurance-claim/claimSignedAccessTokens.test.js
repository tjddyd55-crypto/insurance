import assert from 'node:assert/strict'
import test from 'node:test'
import {
  signClaimDocumentDownloadToken,
  verifyClaimAccessToken,
  CLAIM_DOCUMENT_DOWNLOAD_KIND,
} from './claimSignedAccessTokens.js'

const secret = 'unit-test-secret'

test('signed download token round-trip and rejects tamper', () => {
  const token = signClaimDocumentDownloadToken(
    { gaId: 1, requestId: 2, kind: 'full', storageKey: 'insurance/claim-requests/u/2/generated/x.pdf' },
    secret,
  )
  const ok = verifyClaimAccessToken(token, secret, CLAIM_DOCUMENT_DOWNLOAD_KIND)
  assert.equal(Number(ok.requestId), 2)
  assert.equal(verifyClaimAccessToken(`${token}x`, secret, CLAIM_DOCUMENT_DOWNLOAD_KIND), null)
})