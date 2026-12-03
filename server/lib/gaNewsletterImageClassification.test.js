import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { selectNewsletterInsurerCandidates, resolveNewsletterImageClassification, isSupportedNewsletterImage } from './gaNewsletterImageClassification.js'
test('GA newsletter candidates exclude general contact entries and duplicate codes', () => {
  const rows = [{name:'KB손보',category:'NON_LIFE',company_code:'KB'}, {name:'KB손보 일반',category:'GENERAL',company_code:'KB-G'}, {name:'KB손보',category:'NON_LIFE',company_code:'kb'}]
  assert.deepEqual(selectNewsletterInsurerCandidates(rows, category=>category), [rows[0]])
})
test('AI cannot return a code outside the authenticated GA options', () => {
  const options = [{insurerCode:'KB'}]
  assert.equal(resolveNewsletterImageClassification('{"insurerCode":"KB"}',options),'KB')
  assert.equal(resolveNewsletterImageClassification('{"insurerCode":"OTHER"}',options),null)
  assert.equal(resolveNewsletterImageClassification('{"insurerCode":null}',options),null)
  assert.equal(resolveNewsletterImageClassification('invalid',options),null)
})
test('reject disguised non-image and accept PNG header', () => {
  assert.equal(isSupportedNewsletterImage('image/png',Buffer.from('not an image at all')),false)
  assert.equal(isSupportedNewsletterImage('image/png',Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0])),true)
})

// Protect selective DEV-to-main releases from unresolved slug dependencies.
test('GA publish contexts use the same slug resolver as the master write scope', () => {
  const source = readFileSync(new URL('../registerInsurerNewsApi.js', import.meta.url), 'utf8')
  const context = source.slice(source.indexOf('async function listGaNewsletterPublishContexts'), source.indexOf('function sendGaNewsletterError'))
  const scope = source.slice(source.indexOf('async function loadMasterCompanyNewsScope'), source.indexOf('function maxBytesForMime'))
  assert.match(context, /insurerSlug: slugifyCompanySegment\(row\.name\)/)
  assert.match(scope, /companySlug: slugifyCompanySegment\(row\.name\)/)
  assert.match(source, /function slugifyCompanySegment\(name\)/)
})
