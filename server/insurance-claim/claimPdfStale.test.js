import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  attachmentIdSetsEqual,
  isRequestPdfStalePure,
  normalizeAttachmentIdList,
} from './claimPdfStale.js'

describe('claimPdfStale helpers', () => {
  it('normalizeAttachmentIdList sorts unique ids', () => {
    assert.deepEqual(normalizeAttachmentIdList([{ id: 'b' }, { id: 'a' }, { id: 'b' }]), ['a', 'b'])
  })

  it('attachmentIdSetsEqual compares stored vs current', () => {
    assert.equal(attachmentIdSetsEqual(['2', '1'], [{ id: '1' }, { id: '2' }]), true)
    assert.equal(attachmentIdSetsEqual(['1'], [{ id: '1' }, { id: '2' }]), false)
  })

  it('stale when content hash differs', () => {
    const stale = isRequestPdfStalePure({
      request: {
        status: 'generated',
        generatedDocumentMetadata: { signedContentHash: 'aaa' },
      },
      caseAttachments: [],
      currentContentHash: 'bbb',
    })
    assert.equal(stale, true)
  })

  it('stale when attachmentIds set differs', () => {
    const stale = isRequestPdfStalePure({
      request: {
        status: 'downloaded',
        generatedDocumentMetadata: {
          signedContentHash: 'same',
          attachmentIds: ['1'],
        },
      },
      caseAttachments: [{ id: '1' }, { id: '2' }],
      currentContentHash: 'same',
    })
    assert.equal(stale, true)
  })

  it('not stale for draft request', () => {
    assert.equal(
      isRequestPdfStalePure({
        request: { status: 'draft' },
        caseAttachments: [],
        currentContentHash: 'x',
      }),
      false,
    )
  })
})