import { createHash } from 'node:crypto'

export function claimPdfAttachmentFingerprint(attachments) {
  const input = (attachments ?? []).map(item => [
    item.id ?? null, item.source ?? null, item.storageKey ?? null, item.customerFileId ?? null, item.rotation ?? 0,
  ])
  return createHash('sha256').update(JSON.stringify(input)).digest('hex')
}

export function claimPdfSignatureFingerprint(signatureData) {
  const entries = Object.entries(signatureData ?? {}).sort(([a], [b]) => a.localeCompare(b))
  return createHash('sha256').update(JSON.stringify(entries.map(([role, value]) => [role, value?.storageKey ?? null, value?.documentRevision ?? null]))).digest('hex')
}

