import assert from 'node:assert/strict'
import test from 'node:test'

import { parseHttpByteRange } from '../lib/consentStorage.js'
import { MATERIAL_SHARE_MAX_READ_BYTES } from './materialShareR2.js'

test('parseHttpByteRange supports open-ended and suffix ranges', () => {
  assert.deepEqual(parseHttpByteRange('bytes=0-99', 1000), { start: 0, end: 99, size: 100 })
  assert.deepEqual(parseHttpByteRange('bytes=500-', 1000), { start: 500, end: 999, size: 500 })
  assert.deepEqual(parseHttpByteRange('bytes=-100', 1000), { start: 900, end: 999, size: 100 })
  assert.equal(parseHttpByteRange('bytes=2000-3000', 1000), null)
})

test('material share read cap allows up to 100MB', () => {
  assert.equal(MATERIAL_SHARE_MAX_READ_BYTES, 100 * 1024 * 1024)
})