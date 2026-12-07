import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertDownloadFileNameHasNoSensitiveData,
  buildClaimGeneratedDownloadFileName,
} from './claimGeneratedDownloadNames.js'

test('buildClaimGeneratedDownloadFileName excludes sensitive patterns in output', () => {
  const name = buildClaimGeneratedDownloadFileName('홍길동', '삼성생명', 'full', '2026-12-08')
  assert.match(name, /홍길동/)
  assert.match(name, /\.pdf$/)
  assert.equal(assertDownloadFileNameHasNoSensitiveData(name), true)
})

test('assertDownloadFileNameHasNoSensitiveData rejects ssn-like segments', () => {
  assert.equal(assertDownloadFileNameHasNoSensitiveData('홍_900101-1234567_청구서.pdf'), false)
})