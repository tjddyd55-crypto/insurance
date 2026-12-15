import assert from 'node:assert/strict'
import test from 'node:test'

import {
  computeMaterialEffectiveThumb,
  pickEffectiveThumbFile,
  sortMaterialShareFiles,
} from './materialShareEffectiveThumb.js'

const material = { id: 1, cover_file_id: null }

function file(id, sortOrder, overrides = {}) {
  return {
    id,
    sort_order: sortOrder,
    kind: 'pdf',
    conversion_status: 'none',
    thumb_status: 'none',
    ...overrides,
  }
}

test('effective thumb auto picks first file with thumb by sort_order', () => {
  const files = [
    file(10, 0, { thumb_storage_key: null }),
    file(11, 1, { thumb_storage_key: 'k/thumb-a.jpg', thumb_updated_at: '2026-01-01T00:00:00Z' }),
    file(12, 2, { thumb_storage_key: 'k/thumb-b.jpg' }),
  ]
  const picked = pickEffectiveThumbFile(material, files)
  assert.equal(Number(picked?.id), 11)
  const eff = computeMaterialEffectiveThumb(material, files)
  assert.equal(eff.status, 'ready')
  assert.equal(eff.isManual, false)
  assert.equal(eff.fileId, '11')
  assert.match(String(eff.url), /cover-thumb\.jpg\?v=/)
})

test('manual cover wins when it has thumb', () => {
  const mat = { id: 1, cover_file_id: 12 }
  const files = [
    file(10, 0, { thumb_storage_key: 'k/a.jpg', thumb_updated_at: '2026-01-02T00:00:00Z' }),
    file(12, 1, { thumb_storage_key: 'k/b.jpg', thumb_updated_at: '2026-01-03T00:00:00Z' }),
  ]
  const eff = computeMaterialEffectiveThumb(mat, files)
  assert.equal(eff.fileId, '12')
  assert.equal(eff.isManual, true)
})

test('reorder changes auto thumb when not manual', () => {
  const filesA = [
    file(10, 0, { thumb_storage_key: 'k/first.jpg', thumb_updated_at: '2026-01-01T00:00:00Z' }),
    file(11, 1, { thumb_storage_key: 'k/second.jpg' }),
  ]
  const filesB = sortMaterialShareFiles([
    { ...filesA[1], sort_order: 0 },
    { ...filesA[0], sort_order: 1 },
  ])
  assert.equal(computeMaterialEffectiveThumb(material, filesA).fileId, '10')
  assert.equal(computeMaterialEffectiveThumb(material, filesB).fileId, '11')
})

test('manual cover without thumb shows generating not auto fallback', () => {
  const mat = { id: 1, cover_file_id: 99 }
  const files = [
    file(10, 0, { thumb_storage_key: 'k/auto.jpg' }),
    file(99, 1, { thumb_status: 'processing', thumb_storage_key: null }),
  ]
  const eff = computeMaterialEffectiveThumb(mat, files)
  assert.equal(eff.fileId, '99')
  assert.equal(eff.status, 'generating')
  assert.equal(eff.isManual, true)
  assert.equal(eff.url, null)
})

test('cover deleted falls back to auto first thumb', () => {
  const mat = { id: 1, cover_file_id: 404 }
  const files = [file(10, 0, { thumb_storage_key: 'k/ok.jpg', thumb_updated_at: '2026-01-04T00:00:00Z' })]
  const eff = computeMaterialEffectiveThumb(mat, files)
  assert.equal(eff.fileId, '10')
  assert.equal(eff.isManual, false)
})