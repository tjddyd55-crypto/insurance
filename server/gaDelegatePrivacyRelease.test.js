import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

import { mapGaDelegateAdminRow } from './lib/mapGaDelegateAdminRow.js'

const serverRoot = fileURLToPath(new URL('.', import.meta.url))

function readServer(rel) {
  return readFileSync(join(serverRoot, rel), 'utf8')
}

describe('gaDelegate password plaintext security (t1018)', () => {
  it('mapGaDelegateAdminRow does not expose password', () => {
    const mapped = mapGaDelegateAdminRow({
      id: 'u1',
      ga_id: 10,
      ga_code: 'TEST',
      ga_name: '테스트 GA',
      username: 'staff1',
      role: 'GA_STAFF',
      status: 'active',
      created_at: '2026-01-01T00:00:00.000Z',
      delegate_password_plaintext: 'must-not-appear',
    })
    assert.equal('password' in mapped, false)
    assert.equal('delegate_password_plaintext' in mapped, false)
    assert.equal(mapped.username, 'staff1')
  })

  it('delegate admin APIs do not SELECT delegate_password_plaintext', () => {
    const indexSrc = readServer('index.js')
    const gaAdminSrc = readServer('registerGaAdminManagementApi.js')
    assert.equal(indexSrc.includes('u.delegate_password_plaintext'), false)
    assert.equal(gaAdminSrc.includes('delegate_password_plaintext'), false)
  })

  it('index.js only NULL-writes delegate_password_plaintext; ga-admin file has no writes', () => {
    const indexSrc = readServer('index.js')
    const gaAdminSrc = readServer('registerGaAdminManagementApi.js')
    assert.equal(gaAdminSrc.includes('delegate_password_plaintext'), false)
    assert.equal(
      /delegate_password_plaintext\s*=\s*\$\{?n/.test(indexSrc),
      false,
      'index.js must not parameterize delegate_password_plaintext writes',
    )
    assert.match(indexSrc, /delegate_password_plaintext\s*=\s*NULL/)
  })

  it('initDb contains hash-guarded plaintext cleanup UPDATEs for legacy columns', () => {
    const initDb = readServer('initDb.js')
    assert.match(
      initDb,
      /UPDATE users\s+SET delegate_password_plaintext = NULL\s+WHERE delegate_password_plaintext IS NOT NULL\s+AND password_hash IS NOT NULL/,
    )
    assert.match(
      initDb,
      /UPDATE insurer_managers\s+SET password_plaintext = NULL\s+WHERE password_plaintext IS NOT NULL\s+AND password_hash IS NOT NULL/,
    )
    assert.match(
      initDb,
      /UPDATE loss_adjusters\s+SET password_plaintext = NULL\s+WHERE password_plaintext IS NOT NULL\s+AND password_hash IS NOT NULL/,
    )
  })
})
