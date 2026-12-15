import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

import { validateDelegatePassword } from './lib/delegatePasswordRule.js'

const serverRoot = fileURLToPath(new URL('.', import.meta.url))

function readServer(rel) {
  return readFileSync(join(serverRoot, rel), 'utf8')
}

describe('validateDelegatePassword (t1019)', () => {
  it('rejects 5 characters', () => {
    assert.equal(validateDelegatePassword('12345'), '비밀번호는 6자 이상이어야 합니다.')
  })

  it('accepts 6+ simple passwords', () => {
    assert.equal(validateDelegatePassword('abcdef'), null)
    assert.equal(validateDelegatePassword('111111'), null)
  })

  it('rejects 101 characters', () => {
    assert.equal(validateDelegatePassword('a'.repeat(101)), '비밀번호는 100자 이하여야 합니다.')
  })

  it('accepts exactly 100 characters', () => {
    assert.equal(validateDelegatePassword('a'.repeat(100)), null)
  })
})

describe('delegate password rule wiring (t1019)', () => {
  it('delegate API paths use validateDelegatePassword', () => {
    const indexSrc = readServer('index.js')
    const gaAdminSrc = readServer('registerGaAdminManagementApi.js')
    const superGaAdminSrc = readServer('registerSuperAdminGaAdminAccountsApi.js')

    assert.match(indexSrc, /validateDelegatePassword/)
    assert.match(gaAdminSrc, /validateDelegatePassword/)
    assert.match(superGaAdminSrc, /validateDelegatePassword/)

    const createFn = indexSrc.slice(
      indexSrc.indexOf('async function tryCreateGaDelegateFromRequest'),
      indexSrc.indexOf('async function postAdminCreateDelegateUser'),
    )
    assert.match(createFn, /validateDelegatePassword/)
    assert.doesNotMatch(createFn, /4~100자여야 합니다/)
    const patchAdminDelegates = indexSrc.slice(indexSrc.indexOf("apiRouter.patch('/admin/delegates/:id'"))
    assert.doesNotMatch(patchAdminDelegates.slice(0, 2500), /4~100자여야 합니다/)
  })

  it('validateCredentials in index.js still enforces 4~100 for general signup', () => {
    const indexSrc = readServer('index.js')
    const fnStart = indexSrc.indexOf('function validateCredentials(')
    assert.ok(fnStart >= 0)
    const fnChunk = indexSrc.slice(fnStart, fnStart + 400)
    assert.match(fnChunk, /password\.length < 4/)
    assert.match(fnChunk, /4~100자여야 합니다/)
  })
})