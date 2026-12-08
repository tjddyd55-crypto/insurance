import { describe, expect, it } from 'vitest'
import type { ClaimCaseAttachment } from '../api/claimCasesApi'
import {
  addAttachmentsKeepingOrder,
  isAttachmentDuplicate,
  isCustomerAppFileAttached,
  moveAttachment,
  normalizeRotation,
  removeAttachmentFromCase,
  setAttachmentRotation,
} from './claimAttachmentListReducer'

const base = (id: string, extra?: Partial<ClaimCaseAttachment>): ClaimCaseAttachment => ({
  id,
  source: 'upload',
  fileName: `${id}.pdf`,
  contentType: 'application/pdf',
  size: 100,
  ...extra,
})

describe('claimAttachmentListReducer', () => {
  it('add keeps order and blocks duplicate sha / customerFileId', () => {
    const current = [base('a', { sha256: 'sha1' })]
    const added = [base('b', { sha256: 'sha2' }), base('c', { sha256: 'sha1' })]
    expect(addAttachmentsKeepingOrder(current, added).map((x) => x.id)).toEqual(['a', 'b'])
    expect(isAttachmentDuplicate(current, { sha256: 'sha1' })).toBe(true)
    expect(isAttachmentDuplicate(current, { customerFileId: 9 })).toBe(false)
    expect(isAttachmentDuplicate([base('x', { customerFileId: 9 })], { customerFileId: 9 })).toBe(true)
  })

  it('customer app import modal treats attached file ids as non-selectable', () => {
    const attached = [base('a', { customerFileId: 10, source: 'customer_app' })]
    expect(isCustomerAppFileAttached(attached, 10)).toBe(true)
    expect(isCustomerAppFileAttached(attached, 11)).toBe(false)
  })

  it('remove only from case list', () => {
    const list = [base('a'), base('b')]
    expect(removeAttachmentFromCase(list, 'a').map((x) => x.id)).toEqual(['b'])
  })

  it('reorder and rotation normalization', () => {
    let list = [base('a'), base('b'), base('c')]
    list = moveAttachment(list, 'b', 'up')
    expect(list.map((x) => x.id)).toEqual(['b', 'a', 'c'])
    list = setAttachmentRotation(list, 'a', 90)
    expect(list.find((x) => x.id === 'a')?.rotation).toBe(90)
    expect(normalizeRotation(450)).toBe(90)
    expect(normalizeRotation(-90)).toBe(270)
  })
})