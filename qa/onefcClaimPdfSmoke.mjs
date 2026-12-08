import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument, PDFName } from 'pdf-lib'
for (const key of Object.keys(process.env).filter(k => k.startsWith('R2_'))) delete process.env[key]
const root = await mkdtemp(join(tmpdir(), 'onefc-pdf-'))
process.chdir(root)
try {
  const { generateClaimRequestDocuments } = await import('../server/insurance-claim/claimRequestDocumentGeneration.js')
  const { computeSignedContentHash } = await import('../server/insurance-claim/claimCaseService.js')
  const { buildVirtualClaimRequestForPresetTest } = await import('../server/insurance-claim/claimFieldPresetVirtualRequest.js')
  const { buildClaimDocumentStorageKey, putClaimDocumentObject, getClaimDocumentObject } = await import('../server/insurance-claim/storage/claimDocumentStorage.js')
  const { readInsuranceClaimDownloadBuffer } = await import('../server/insurance-claim/readInsuranceClaimDownloadBuffer.js')
  const docs = ['claim_form','consent_form'].map((type, i) => ({
    id: i + 1, insurance_company_id: 1, document_type: type, is_active: true,
    page_count: 1, storage_key: buildClaimDocumentStorageKey({companyId:1,documentType:type}),
  }))
  const blank = await PDFDocument.create()
  blank.addPage([595,842])
  const template = Buffer.from(await blank.save())
  for (const doc of docs) await putClaimDocumentObject(doc.storage_key, template)
  const pool = { async query(sql, args) {
    if (sql.includes('WHERE document_id =')) return {rows: [{
      id: args[0], field_key:'signature_insured', label:'피보험자 서명', field_type:'signature',
      order_index: 0, placements: [{page:0,x:70,y:100,width:120,height:40}],
    }]}
    if (args.length === 2) return {rows: docs.filter(doc => doc.document_type === args[1])}
    assert.match(sql, /FROM insurance_company_claim_documents/)
    return {rows: docs}
  }}
  const virtual = buildVirtualClaimRequestForPresetTest({}, [])
  const request = {id:1,insuranceCompanyId:1,insuranceCompanyName:'QA',insuredSnapshot:virtual.insuredSnapshot}
  const sig = virtual.signatureData.insuredSignature
  request.signatureData = {insuredSignature:{...sig,contentHash:computeSignedContentHash(request,1,[1,2])}}
  const input = {pool,request,storageUserId:1,caseAttachments:[{id:1,fileName:'fixture.pdf',mimeType:'application/pdf'}],readCaseAttachment:async()=>template}
  const unsigned = await generateClaimRequestDocuments({
    ...input,
    request: { ...request, signatureData: {} },
  })
  assert.equal(unsigned.code, 'SIGNATURE_REQUIRED')
  const result = await generateClaimRequestDocuments(input)
  assert.equal(result.ok,true,JSON.stringify(result))
  assert.deepEqual(result.metadata.documents.map(d=>d.pageCount),[1,1,2,3])
  const claim = await PDFDocument.load(await getClaimDocumentObject(result.metadata.documents[0].storageKey))
  const images = claim.getPage(0).node.Resources().lookup(PDFName.of('XObject'))
  assert.ok(images?.keys().length > 0, 'signed claim must include an image resource')
  const full = result.metadata.documents.find(d=>d.kind==='full')
  const download = await readInsuranceClaimDownloadBuffer(full)
  assert.equal((await PDFDocument.load(download)).getPageCount(),3)
  for (const doc of docs) assert.deepEqual(await getClaimDocumentObject(doc.storage_key),template)
  console.log('PASS: signed claim, consent, bundle and attachment-inclusive download; source PDFs unchanged')
} finally {
  await rm(root,{recursive:true,force:true})
}
