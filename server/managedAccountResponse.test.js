import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'

const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
test('managed account routes never select, write or return legacy plaintext', () => {
  assert.doesNotMatch(source, /\bpassword_plaintext\b/)
  for (const table of ['insurer_managers','loss_adjusters']) {
    const sql = source.split('INSERT INTO ' + table + ' (')[1].split('RETURNING')[0]
    assert.match(sql, /password_hash/)
    assert.match(sql, /\$7, 'ACTIVE'/)
    assert.doesNotMatch(sql, /\$8/)
  }
})
