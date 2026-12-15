import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { MATERIAL_SHARE_HTML_CSP } from './materialShareHtmlCsp.js'
import { sanitizeMaterialShareHtml } from './materialShareHtmlSanitizer.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const securityFixture = readFileSync(
  path.join(__dirname, '__fixtures__', 'security-test.html'),
  'utf8',
)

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

test('responsive structure preserved with semantic html5 tags', () => {
  const raw = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>@media (max-width:768px){header{display:block}}</style>
</head><body><header><nav>menu</nav></header><main><section><article>본문</article></section></main><footer>끝</footer></body></html>`
  const out = sanitizeMaterialShareHtml(raw)
  assert.match(out, /<html lang="ko"/)
  assert.match(out, /<header>/)
  assert.match(out, /<section>/)
  assert.match(out, /<footer>/)
  assert.match(out, /max-width:768px/)
  assert.match(out, /viewport/)
})

test('security fixture and extended attack vectors removed', () => {
  const extra = `${securityFixture}
    <img srcset="https://ok.com/a.png 1x, javascript:alert(1) 2x">
    <style>body{background:url(javascript:alert(1))} @import url('http://evil.com/x.css');</style>
    <svg><g onload="alert(1)"><use href="https://evil"></use></g></svg>
    <a href="vbscript:msgbox(1)">v</a>`
  const out = sanitizeMaterialShareHtml(extra)
  assert.doesNotMatch(out, /<script/i)
  assert.doesNotMatch(out, /onload=/i)
  assert.doesNotMatch(out, /javascript:/i)
  assert.doesNotMatch(out, /vbscript:/i)
  assert.doesNotMatch(out, /http-equiv\s*=\s*["']refresh/i)
  assert.doesNotMatch(out, /<iframe/i)
  assert.doesNotMatch(out, /<form/i)
  assert.doesNotMatch(out, /@import/)
})

test('restored style blocks escape angle brackets in css text', () => {
  const raw =
    '<style>.x{background:red} /* </style> break */ .y{color:blue}</style><p>ok</p>'
  const out = sanitizeMaterialShareHtml(raw)
  assert.match(out, /\/\* \\3c \/style> break \*\//)
  assert.doesNotMatch(out, /\/\* <\/style> break \*\//)
})

test('same-document link mode omits target blank', () => {
  const out = sanitizeMaterialShareHtml('<a href="https://example.com">x</a>', {
    linkMode: 'same-document',
  })
  assert.doesNotMatch(out, /target="_blank"/)
})

test('html view CSP allows hashed platform script without same-origin', () => {
  assert.match(MATERIAL_SHARE_HTML_CSP, /sandbox allow-scripts/)
  assert.match(MATERIAL_SHARE_HTML_CSP, /script-src 'sha256-/)
  assert.doesNotMatch(MATERIAL_SHARE_HTML_CSP, /allow-same-origin/)
})