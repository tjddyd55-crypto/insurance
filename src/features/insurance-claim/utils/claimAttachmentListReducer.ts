import type { ClaimCaseAttachment } from '../api/claimCasesApi'

export function normalizeRotation(degrees: number): number {
  const n = ((Math.round(degrees / 90) * 90) % 360 + 360) % 360
  return n
}

export function isCustomerAppFileAttached(attachments: ClaimCaseAttachment[], fileId: number): boolean {
  return isAttachmentDuplicate(attachments, { customerFileId: fileId })
}

export function isAttachmentDuplicate(
  attachments: ClaimCaseAttachment[],
  candidate: { customerFileId?: number; sha256?: string },
  excludeId?: string,
): boolean {
  const sha = candidate.sha256?.trim()
  const fileId = candidate.customerFileId
  for (const item of attachments) {
    if (excludeId && item.id === excludeId) continue
    if (sha && item.sha256 === sha) return true
    if (fileId != null && item.customerFileId === fileId) return true
  }
  return false
}

export function addAttachmentsKeepingOrder(
  current: ClaimCaseAttachment[],
  added: ClaimCaseAttachment[],
): ClaimCaseAttachment[] {
  const seen = new Set(current.map((a) => a.id))
  const next = [...current]
  for (const item of added) {
    if (seen.has(item.id)) continue
    if (isAttachmentDuplicate(next, item)) continue
    next.push(item)
    seen.add(item.id)
  }
  return next
}

export function removeAttachmentFromCase(
  current: ClaimCaseAttachment[],
  attachmentId: string,
): ClaimCaseAttachment[] {
  return current.filter((a) => a.id !== attachmentId)
}

export function moveAttachment(
  current: ClaimCaseAttachment[],
  attachmentId: string,
  direction: 'up' | 'down',
): ClaimCaseAttachment[] {
  const index = current.findIndex((a) => a.id === attachmentId)
  if (index < 0) return current
  const swapWith = direction === 'up' ? index - 1 : index + 1
  if (swapWith < 0 || swapWith >= current.length) return current
  const next = [...current]
  const tmp = next[index]
  next[index] = next[swapWith]
  next[swapWith] = tmp
  return next
}

export function setAttachmentRotation(
  current: ClaimCaseAttachment[],
  attachmentId: string,
  deltaDegrees: number,
): ClaimCaseAttachment[] {
  return current.map((item) => {
    if (item.id !== attachmentId) return item
    const base = normalizeRotation(item.rotation ?? 0)
    return { ...item, rotation: normalizeRotation(base + deltaDegrees) }
  })
}