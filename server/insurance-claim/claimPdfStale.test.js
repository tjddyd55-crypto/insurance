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

it('detects changed order, rotation, and replaced signature', async () => {
  const { claimPdfAttachmentFingerprint } = await import('./claimPdfInputFingerprint.js')
  const first = { id: '1', rotation: 0 }
  const second = { id: '2', rotation: 0 }
  const request = {
    generated: true,
    pdfSignatureFingerprint: 'current',
    generatedDocumentMetadata: {
      attachmentFingerprint: claimPdfAttachmentFingerprint([first, second]),
      signatureFingerprint: 'current',
    },
  }
  const compare = (caseAttachments, row = request) =>
    isRequestPdfStalePure({ request: row, caseAttachments, currentContentHash: null })
  assert.equal(compare([first, second]), false)
  assert.equal(compare([second, first]), true)
  assert.equal(compare([{ ...first, rotation: 90 }, second]), true)
  assert.equal(compare([first, second], { ...request, pdfSignatureFingerprint: 'changed' }), true)
})


it('invalidates an older PDF after a new signature or an attachment reorder', () => {
  const request = {
    generated: true,
    pdfLatestSignatureMs: Date.parse('2026-12-13T10:00:00Z'),
    generatedDocumentMetadata: { generatedAt: '2026-12-13T09:00:00Z', attachmentIds: ['1', '2'] },
  }
  const compare = (row, ids) => isRequestPdfStalePure({
    request: row, caseAttachments: ids.map(id => ({ id })), currentContentHash: null,
  })
  assert.equal(compare(request, ['1', '2']), true)
  assert.equal(compare({ ...request, pdfLatestSignatureMs: 0 }, ['2', '1']), true)
})
