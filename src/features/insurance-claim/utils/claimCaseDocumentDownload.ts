import { shouldUseNativeAgentClaimFileLinks } from '../../claim-requests/utils/claimRequestFileActions'
import { downloadBlobFile } from '../../../utils/downloadBlobFile'
import {
  buildClaimCaseDocumentDownloadUrl,
  downloadClaimCaseDocument,
  getClaimCaseDocumentLink,
  type ClaimDocumentKind,
} from '../api/claimCasesApi'

export async function downloadClaimCaseStoredDocument(
  token: string,
  caseId: number,
  requestId: number,
  kind: ClaimDocumentKind,
): Promise<void> {
  if (shouldUseNativeAgentClaimFileLinks()) {
    const { url } = await getClaimCaseDocumentLink(token, caseId, requestId, kind)
    window.location.assign(url)
    return
  }
  const { blob, fileName } = await downloadClaimCaseDocument(token, caseId, requestId, kind)
  downloadBlobFile({ blob, fileName, preferOpenOnMobile: true })
}

export async function shareClaimCaseDocumentIfSupported(
  token: string,
  caseId: number,
  requestId: number,
  kind: ClaimDocumentKind,
): Promise<boolean> {
  if (typeof navigator.share !== 'function') return false
  const { blob, fileName } = await downloadClaimCaseDocument(token, caseId, requestId, kind)
  const file = new File([blob], fileName, { type: blob.type || 'application/pdf' })
  if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
    return false
  }
  await navigator.share({ files: [file], title: fileName })
  return true
}

export function buildClaimCaseDocumentPreviewFetcher(
  token: string,
  caseId: number,
  requestId: number,
  kind: ClaimDocumentKind,
): () => Promise<Blob> {
  return async () => {
    const response = await fetch(buildClaimCaseDocumentDownloadUrl(caseId, requestId, kind, 'inline'), {
      headers: { Authorization: `Bearer ${token.trim()}` },
    })
    if (!response.ok) {
      throw new Error('문서 미리보기를 불러오지 못했습니다.')
    }
    return response.blob()
  }
}