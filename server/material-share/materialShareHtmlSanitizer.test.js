import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MATERIAL_SHARE_HTML_CSP,
  sanitizeMaterialShareHtml,
} from './materialShareHtmlSanitizer.js'

test('html sanitizer strips script onerror iframe form and javascript urls', () => {
  const raw = `
      <script>alert(1)</script>
      <img src="https://example.com/x.png" onerror="alert(1)" />
      <iframe src="https://evil"></iframe>
      <form action="javascript:alert(1)"><input /><button></button></form>
      <meta http-equiv="refresh" content="0;url=https://evil" />
      <a href="https://example.com">link</a>
      <a href="javascript:alert(1)">bad</a>
      <p>ok</p>
      <style>.x{color:#000}</style>`
  const out = sanitizeMaterialShareHtml(raw)
  assert.doesNotMatch(out, /<script/i)
  assert.doesNotMatch(out, /onerror=/i)
  assert.doesNotMatch(out, /<iframe/i)
  assert.doesNotMatch(out, /<form/i)
  assert.doesNotMatch(out, /javascript:/i)
  assert.doesNotMatch(out, /http-equiv\s*=\s*["']refresh/i)
  assert.doesNotMatch(out, /url=https:\/\/evil/i)
  assert.match(out, /<p>ok<\/p>/)
  assert.match(out, /<style>/)
  assert.match(out, /target="_blank"/)
  assert.match(out, /noopener noreferrer nofollow/)
})

test('html CSP header contains sandbox without allow-same-origin', () => {
  assert.match(MATERIAL_SHARE_HTML_CSP, /sandbox/)
  assert.match(MATERIAL_SHARE_HTML_CSP, /script-src 'none'/)
  assert.doesNotMatch(MATERIAL_SHARE_HTML_CSP, /allow-same-origin/)
})