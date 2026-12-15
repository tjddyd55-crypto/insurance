import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MATERIAL_SHARE_STANDALONE_HTML_CSP,
  applyStandaloneMaterialShareHtmlDownloadHeaders,
  buildStandaloneHtmlPage,
  isMaterialShareStandaloneDownloadRequest,
} from './materialShareHtmlPage.js'

test('standalone page injects og tags and strips original og duplicates', () => {
  const html = `<!DOCTYPE html><html lang="ko"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:title" content="old">
<title>원본 제목</title>
</head><body><header>hi</header><a href="https://x.com" target="_blank">go</a></body></html>`
  const out = buildStandaloneHtmlPage({
    html,
    title: '자료 제목',
    description: '설명',
    ogImageUrl: 'https://host/api/public/material-shares/tok/og.jpg',
    pageUrl: 'https://host/m/tok',
  })
  assert.match(out, /property="og:title" content="자료 제목"/)
  assert.match(out, /name="viewport" content="width=device-width/)
  assert.match(out, /<title>원본 제목<\/title>/)
  assert.doesNotMatch(out, /content="old"/)
  assert.doesNotMatch(out, /target="_blank"/)
  assert.match(out, /<!DOCTYPE html>/i)
})

test('standalone CSP blocks same-origin sandbox escapes', () => {
  assert.match(MATERIAL_SHARE_STANDALONE_HTML_CSP, /sandbox/)
  assert.match(MATERIAL_SHARE_STANDALONE_HTML_CSP, /frame-ancestors 'none'/)
  assert.doesNotMatch(MATERIAL_SHARE_STANDALONE_HTML_CSP, /allow-same-origin/)
})

test('download query detects ?download=1 only', () => {
  assert.equal(isMaterialShareStandaloneDownloadRequest({ query: { download: '1' } }), true)
  assert.equal(isMaterialShareStandaloneDownloadRequest({ query: { download: 1 } }), true)
  assert.equal(isMaterialShareStandaloneDownloadRequest({ query: { download: '0' } }), false)
  assert.equal(isMaterialShareStandaloneDownloadRequest({ query: {} }), false)
})

test('standalone HTML download headers use attachment and RFC 5987 Korean filename', () => {
  const headers = {}
  const res = {
    setHeader(name, value) {
      headers[name] = value
    },
    removeHeader() {},
  }
  applyStandaloneMaterialShareHtmlDownloadHeaders(res, '보험 안내.html')
  assert.equal(headers['Content-Type'], 'text/html; charset=utf-8')
  assert.equal(headers['Content-Security-Policy'], MATERIAL_SHARE_STANDALONE_HTML_CSP)
  assert.equal(headers['X-Content-Type-Options'], 'nosniff')
  assert.match(headers['Content-Disposition'], /^attachment/)
  assert.match(headers['Content-Disposition'], /filename\*=UTF-8''/)
  assert.match(decodeURIComponent(headers['Content-Disposition'].split("UTF-8''")[1]), /보험/)
})