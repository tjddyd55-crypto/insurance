import assert from 'node:assert/strict'
import test from 'node:test'

import { validateSettingsNumbers } from './materialShareSettings.js'

test('settings validate file and quota bounds', () => {
  assert.throws(
    () =>
      validateSettingsNumbers({
        maxFileBytes: 200 * 1024 * 1024,
        perUserQuotaBytes: 100,
        maxFilesPerMaterial: 5,
        maxMaterialsPerUser: 5,
        allowedTypes: ['image'],
      }),
    /파일당/,
  )
  assert.throws(
    () =>
      validateSettingsNumbers({
        maxFileBytes: 1024,
        perUserQuotaBytes: 20 * 1024 * 1024 * 1024,
        maxFilesPerMaterial: 5,
        maxMaterialsPerUser: 5,
        allowedTypes: ['pdf'],
      }),
    /용량/,
  )
})