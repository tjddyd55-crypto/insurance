import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import {
  copyReclaimSignatures,
  reclaimSignatureCopyBlocked,
  reclaimSignatureRoles,
  reclaimSignatureRuntime,
  refreshReclaimSignatureMetadataForRequest,
  signerMetaMatchesRequired,
  syncReclaimCaseSignatures,
} from './copyReclaimSignatures.js'
import { getCaseById } from './repository/insuranceClaimCaseRepo.js'
import { buildClaimCaseScopeWhere, buildClaimRequestScopeWhere } from './claimRequestAccessScope.js'
import { loadSignaturePngForRequest } from './claimSignatureUtils.js'
import {
  buildClaimRequestSignatureStorageKey,
  getClaimRequestAttachmentObject,
  putClaimRequestAttachmentObject,
} from './storage/claimRequestAttachmentStorage.js'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const tinyPng = Buffer.concat([PNG_MAGIC, Buffer.alloc(8)])

const insuredSigner = {
  role: 'insured',
  state: 'signed',
  personName: '합성 테스트 고객',
  signedBy: 'insured',
  missingSigner: false,
}
const contractorSigner = {
  role: 'contractor',
  state: 'signed',
  personName: '다른 계약자',
  signedBy: 'contractor',
  missingSigner: false,
}

function signatureContext(signers, revision = 'rev-a') {
  return {
    documentsReady: true,
    documentRevision: revision,
    contentHash: 'hash-a',
    requiredSigners: signers,
  }
}

const runtimeDefaults = { ...reclaimSignatureRuntime }

afterEach(() => {
  Object.assign(reclaimSignatureRuntime, runtimeDefaults)
})

test('reclaimSignatureRoles keeps signer when document revision differs', () => {
  const source = signatureContext([insuredSigner], 'reviewed-a')
  const target = signatureContext([{ ...insuredSigner, state: 'missing' }], 'reviewed-b')
  assert.deepEqual(reclaimSignatureRoles(source, target), ['insured'])
})

test('reclaimSignatureRoles rejects different person name', () => {
  const source = signatureContext([insuredSigner])
  const target = signatureContext([{ ...insuredSigner, personName: '다른 고객', state: 'missing' }])
  assert.deepEqual(reclaimSignatureRoles(source, target), [])
})

test('reclaimSignatureRoles requires target documents ready', () => {
  const source = signatureContext([insuredSigner])
  const target = { ...signatureContext([{ ...insuredSigner, state: 'missing' }]), documentsReady: false }
  assert.deepEqual(reclaimSignatureRoles(source, target), [])
})

test('signerMetaMatchesRequired accepts legacy entries without signerName', () => {
  assert.equal(
    signerMetaMatchesRequired({ storageKey: 'k' }, { personName: '홍길동', missingSigner: false }),
    true,
  )
  assert.equal(
    signerMetaMatchesRequired(
      { storageKey: 'k', signerName: '김철수' },
      { personName: '홍길동', missingSigner: false },
    ),
    false,
  )
})

test('reclaimSignatureCopyBlocked honors signatureClearedAt tombstone', () => {
  assert.equal(reclaimSignatureCopyBlocked({ signatureClearedAt: 't' }), true)
  assert.equal(reclaimSignatureCopyBlocked({ storageKey: 'k' }), false)
})

test('copyReclaimSignatures copies fax_sent source without mutating source', async () => {
  const puts = []
  const updates = []
  const scope = { clause: 'TRUE', params: [] }

  reclaimSignatureRuntime.loadRequestSignatureContext = async (_pool, _caseRow, request) => {
    if (request.id === 50) return signatureContext([insuredSigner])
    return signatureContext([{ ...insuredSigner, state: 'missing' }], 'rev-b')
  }
  reclaimSignatureRuntime.loadSignaturePngForRequest = async () => tinyPng
  reclaimSignatureRuntime.getClaimRequestAttachmentObject = getClaimRequestAttachmentObject
  reclaimSignatureRuntime.putClaimRequestAttachmentObject = async (key, buf, type) => {
    puts.push({ key, len: buf.length, type })
  }
  reclaimSignatureRuntime.buildClaimRequestSignatureStorageKey = buildClaimRequestSignatureStorageKey
  reclaimSignatureRuntime.updateRequestSignatureData = async (_pool, gaId, requestId, data, hash, _scope, opts) => {
    updates.push({ gaId, requestId, data, hash, merge: opts?.merge })
    return { id: requestId, signatureData: data }
  }

  const sourceRequest = {
    id: 50,
    customerId: 1,
    createdBy: 'owner',
    faxStatus: 'sent',
    status: 'fax_sent',
    signatureData: {
      insuredSignature: {
        storageKey: 'source-key',
        documentRevision: 'old',
        signerName: '합성 테스트 고객',
      },
    },
  }
  const targetRequest = { id: 60, customerId: 1, createdBy: 'owner', signatureData: {}, status: 'draft', faxStatus: 'none' }

  await copyReclaimSignatures({
    pool: {},
    sourceCase: { id: 1, gaId: 1, entryType: 'new', commonData: {} },
    sourceRequest,
    targetCase: { id: 2, gaId: 1, entryType: 'reclaim', commonData: {} },
    targetRequest,
    scope,
    jwtSecret: 'secret',
  })

  assert.equal(puts.length, 1)
  assert.equal(updates.length, 1)
  assert.equal(sourceRequest.signatureData.insuredSignature.storageKey, 'source-key')
  assert.equal(updates[0].data.insuredSignature.signerName, '합성 테스트 고객')
  assert.equal(updates[0].data.insuredSignature.copiedFromRequestId, 50)
})

test('copyReclaimSignatures skips when user cleared signature on target', async () => {
  const updates = []
  const scope = { clause: 'TRUE', params: [] }

  reclaimSignatureRuntime.loadRequestSignatureContext = async (_pool, _caseRow, request) => {
    if (request.id === 50) return signatureContext([insuredSigner])
    return signatureContext([{ ...insuredSigner, state: 'missing' }])
  }
  reclaimSignatureRuntime.loadSignaturePngForRequest = loadSignaturePngForRequest
  reclaimSignatureRuntime.putClaimRequestAttachmentObject = putClaimRequestAttachmentObject
  reclaimSignatureRuntime.updateRequestSignatureData = async (...args) => {
    updates.push(args)
    return {}
  }

  await copyReclaimSignatures({
    pool: {},
    sourceCase: { id: 1, gaId: 1, commonData: {} },
    sourceRequest: {
      id: 50,
      customerId: 1,
      createdBy: 'u',
      signatureData: { insuredSignature: { storageKey: 'k', documentRevision: 'r1' } },
    },
    targetCase: { id: 2, gaId: 1, entryType: 'reclaim', commonData: {} },
    targetRequest: {
      id: 60,
      customerId: 1,
      createdBy: 'u',
      status: 'draft',
      faxStatus: 'none',
      signatureData: { insuredSignature: { signatureClearedAt: '2020-01-01' } },
    },
    scope,
    jwtSecret: 's',
  })
  assert.equal(updates.length, 0)
})

test('syncReclaimCaseSignatures copies from soft-deleted sibling after company swap', async () => {
  const updates = []
  const scope = { clause: 'TRUE', params: [] }
  const deletedRequest = {
    id: 70,
    customerId: 1,
    createdBy: 'u',
    signatureData: {
      insuredSignature: { storageKey: 'deleted-key', signerName: '합성 테스트 고객', documentRevision: 'r1' },
    },
  }
  const activeRequest = { id: 80, customerId: 1, createdBy: 'u', signatureData: {}, status: 'draft', faxStatus: 'none' }

  reclaimSignatureRuntime.loadRequestSignatureContext = async (_pool, _caseRow, request) => {
    if (request.id === 70) return signatureContext([insuredSigner], 'rev-old')
    return signatureContext([{ ...insuredSigner, state: 'missing' }], 'rev-new')
  }
  reclaimSignatureRuntime.loadSignaturePngForRequest = async () => tinyPng
  reclaimSignatureRuntime.putClaimRequestAttachmentObject = async () => {}
  reclaimSignatureRuntime.buildClaimRequestSignatureStorageKey = () => 'sig/new.png'
  reclaimSignatureRuntime.listByCaseId = async () => [activeRequest]
  reclaimSignatureRuntime.listSoftDeletedRequestsByCaseId = async () => [deletedRequest]
  reclaimSignatureRuntime.getCaseById = async () => null
  reclaimSignatureRuntime.getById = async () => null
  reclaimSignatureRuntime.updateRequestSignatureData = async (_p, _g, requestId, data) => {
    updates.push({ requestId, data })
    return { id: requestId, signatureData: data }
  }

  await syncReclaimCaseSignatures(
    {},
    { id: 2, gaId: 1, entryType: 'reclaim', commonData: {}, sourceCaseId: null },
    scope,
    'secret',
  )

  assert.equal(updates.length, 1)
  assert.ok(updates[0].data.insuredSignature.storageKey)
  assert.equal(updates[0].data.insuredSignature.copiedFromRequestId, 70)
})

test('syncReclaimCaseSignatures does not copy mismatched signer from source case', async () => {
  const updates = []
  const scope = { clause: 'TRUE', params: [] }

  reclaimSignatureRuntime.loadRequestSignatureContext = async (_pool, _caseRow, request) => {
    if (request.id === 90) return signatureContext([contractorSigner])
    return signatureContext([{ ...insuredSigner, state: 'missing' }])
  }
  reclaimSignatureRuntime.loadSignaturePngForRequest = async () => tinyPng
  reclaimSignatureRuntime.putClaimRequestAttachmentObject = async () => {}
  reclaimSignatureRuntime.buildClaimRequestSignatureStorageKey = () => 'sig/x.png'
  reclaimSignatureRuntime.getCaseById = async () => ({ id: 1, gaId: 1, commonData: {} })
  reclaimSignatureRuntime.getById = async () => null
  reclaimSignatureRuntime.listSoftDeletedRequestsByCaseId = async () => []
  reclaimSignatureRuntime.listByCaseId = async (_p, _g, caseId) =>
    caseId === 1
      ? [
          {
            id: 90,
            customerId: 1,
            createdBy: 'u',
            signatureData: { contractorSignature: { storageKey: 'c-key', signerName: '다른 계약자', documentRevision: 'r' } },
          },
        ]
      : [{ id: 100, customerId: 1, createdBy: 'u', signatureData: {}, status: 'draft', faxStatus: 'none' }]
  reclaimSignatureRuntime.updateRequestSignatureData = async (...args) => {
    updates.push(args)
    return {}
  }

  await syncReclaimCaseSignatures(
    {},
    { id: 2, gaId: 1, entryType: 'reclaim', sourceCaseId: 1, commonData: {} },
    scope,
    'secret',
  )
  assert.equal(updates.length, 0)
})

test('syncReclaimCaseSignatures loadReclaim source case query uses case scope alias k', async () => {
  const req = { user: { id: 'user-uuid', gaId: 9, customerAccess: 'own' } }
  const requestScope = buildClaimRequestScopeWhere(req)
  const caseScope = buildClaimCaseScopeWhere(req)
  const queries = []
  const pool = {
    query: async (sql) => {
      queries.push(sql)
      if (sql.includes('insurance_claim_cases')) {
        return {
          rows: [
            {
              id: 5,
              ga_id: 9,
              customer_id: 1,
              created_by: 'user-uuid',
              entry_type: 'claim',
              source_case_id: null,
              source_request_id: null,
              customer_claim_request_id: null,
              status: 'draft',
              common_data: {},
              attachments: [],
              created_at: '2026-01-01',
              updated_at: '2026-01-01',
              app_submitted_at: null,
            },
          ],
        }
      }
      return { rows: [] }
    },
  }

  reclaimSignatureRuntime.getCaseById = getCaseById
  reclaimSignatureRuntime.getById = async () => null
  reclaimSignatureRuntime.listByCaseId = async () => []
  reclaimSignatureRuntime.listSoftDeletedRequestsByCaseId = async () => []
  reclaimSignatureRuntime.loadRequestSignatureContext = async () => signatureContext([insuredSigner])

  await syncReclaimCaseSignatures(
    pool,
    { id: 2, gaId: 9, entryType: 'reclaim', sourceCaseId: 5, commonData: {} },
    requestScope,
    'secret',
    caseScope,
  )

  const caseQuery = queries.find((sql) => sql.includes('insurance_claim_cases') && sql.includes('k.'))
  assert.ok(caseQuery, 'expected case lookup query')
  assert.match(caseQuery, /k\.customer_id/)
  assert.doesNotMatch(caseQuery, /\br\.customer_id/)
})

test('refreshReclaimSignatureMetadataForRequest preserves signatureClearedAt tombstone', async () => {
  const updates = []
  const scope = { clause: '(TRUE)', params: [] }
  const tombstone = '2026-01-01T00:00:00.000Z'

  reclaimSignatureRuntime.loadRequestSignatureContext = async () => signatureContext([insuredSigner])
  reclaimSignatureRuntime.updateRequestSignatureData = async (...args) => {
    updates.push(args)
    return {}
  }

  await refreshReclaimSignatureMetadataForRequest({
    pool: {},
    caseRow: { id: 2, gaId: 1, entryType: 'reclaim', commonData: {} },
    request: {
      id: 60,
      status: 'draft',
      faxStatus: 'none',
      signatureData: { insuredSignature: { signatureClearedAt: tombstone } },
    },
    scope,
    jwtSecret: 's',
  })

  assert.equal(updates.length, 0)
})

test('refresh via sync skips locked target request without failing entire sync', async () => {
  const updates = []
  const scope = { clause: 'TRUE', params: [] }
  const locked = {
    id: 81,
    customerId: 1,
    createdBy: 'u',
    status: 'fax_sent',
    faxStatus: 'sent',
    signatureData: { insuredSignature: { storageKey: 'k', signerName: '합성 테스트 고객' } },
  }

  reclaimSignatureRuntime.listByCaseId = async () => [locked]
  reclaimSignatureRuntime.listSoftDeletedRequestsByCaseId = async () => []
  reclaimSignatureRuntime.getCaseById = async () => null
  reclaimSignatureRuntime.getById = async () => null
  reclaimSignatureRuntime.loadRequestSignatureContext = async () =>
    signatureContext([insuredSigner])
  reclaimSignatureRuntime.updateRequestSignatureData = async (...args) => {
    updates.push(args)
    return {}
  }

  await syncReclaimCaseSignatures(
    {},
    { id: 2, gaId: 1, entryType: 'reclaim', commonData: {} },
    scope,
    'secret',
  )
  assert.equal(updates.length, 0)
})