import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildMaterialShareOgImageUrl,
  injectMaterialSharePublicMeta,
} from './materialSharePublicMeta.js'

test('og meta escapes title and uses absolute og image url', () => {
  const html = '<!doctype html><html><head><title>App</title></head><body></body></html>'
  const req = {
    protocol: 'http',
    get(name) {
      if (name === 'host') return 'example.com'
      return undefined
    },
    headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'example.com' },
  }
  const out = injectMaterialSharePublicMeta(
    html,
    { title: '제목 "특수"', description: '<script>', token: 'abc123' },
    req,
  )
  assert.match(out, /<title>제목 &quot;특수&quot;<\/title>/)
  assert.doesNotMatch(out, /<script>/)
  assert.match(out, /property="og:image" content="https:\/\/example\.com\/api\/public\/material-shares/)
  assert.match(out, /og\.jpg\?v=2"/)
  assert.match(out, /property="og:image:width" content="1200"/)
  assert.match(out, /property="og:image:height" content="630"/)
  const ogUrl = buildMaterialShareOgImageUrl(req, 'abc123')
  assert.equal(ogUrl, 'https://example.com/api/public/material-shares/abc123/og.jpg?v=2')
})

test('og image url appends content stamp when thumb updated', () => {
  const req = {
    protocol: 'https',
    get(name) {
      if (name === 'host') return 'example.com'
      return undefined
    },
    headers: {},
  }
  const thumbUpdatedAt = '2026-01-15T00:00:00.000Z'
  const stamped = buildMaterialShareOgImageUrl(req, 'tok', { thumbUpdatedAt })
  const ms = new Date(thumbUpdatedAt).getTime()
  assert.match(stamped, new RegExp(`og\\.jpg\\?v=2-${ms}$`))
})

test('viewport allows zoom (no maximum-scale lock)', () => {
  const html = '<html><head><title>x</title></head><body></body></html>'
  const req = { protocol: 'https', get: () => 'h', headers: {} }
  const out = injectMaterialSharePublicMeta(
    html,
    { title: 't', description: 'd', token: 'tok' },
    req,
  )
  assert.match(out, /name="viewport" content="width=device-width, initial-scale=1"/)
  assert.doesNotMatch(out, /maximum-scale/)
  assert.doesNotMatch(out, /user-scalable=no/)
})