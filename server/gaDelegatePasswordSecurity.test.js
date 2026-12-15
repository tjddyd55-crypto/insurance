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

  it('initDb nulls existing delegate_password_plaintext after ADD COLUMN', () => {
    const initDb = readFileSync(join(serverRoot, 'initDb.js'), 'utf8')
    const addIdx = initDb.indexOf('ADD COLUMN IF NOT EXISTS delegate_password_plaintext')
    assert.ok(addIdx >= 0, 'ADD COLUMN delegate_password_plaintext must exist')
    const afterAdd = initDb.slice(addIdx, addIdx + 800)
    assert.match(
      afterAdd,
      /UPDATE users SET delegate_password_plaintext = NULL WHERE delegate_password_plaintext IS NOT NULL/,
    )
  })
})