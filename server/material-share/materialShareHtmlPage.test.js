import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MATERIAL_SHARE_STANDALONE_HTML_CSP,
  buildStandaloneHtmlPage,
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