import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeDisplayNameKeepingExtension } from './mergeStorageDisplayNameExtension'

test('mergeDisplayNameKeepingExtension appends original extension when missing', () => {
  assert.equal(mergeDisplayNameKeepingExtension('주행거리 사진', 'dash.jpg'), '주행거리 사진.jpg')
})

test('mergeDisplayNameKeepingExtension keeps extension when already present', () => {
  assert.equal(mergeDisplayNameKeepingExtension('보험증권.pdf', 'policy.pdf'), '보험증권.pdf')
})