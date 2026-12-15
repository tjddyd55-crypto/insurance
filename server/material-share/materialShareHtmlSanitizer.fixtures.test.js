import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { buildStandaloneHtmlPage } from './materialShareHtmlPage.js'
import { sanitizeMaterialShareHtml } from './materialShareHtmlSanitizer.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FIXTURES_DIR = path.join(__dirname, '__fixtures__')

const responsiveKo = readFileSync(path.join(FIXTURES_DIR, 'responsive-ko.html'), 'utf8')

test('responsive-ko fixture sanitizes without throw and keeps layout fidelity', () => {
  assert.doesNotThrow(() => sanitizeMaterialShareHtml(responsiveKo))
  const out = sanitizeMaterialShareHtml(responsiveKo)
  assert.match(out, /name="viewport"/)
  assert.match(out, /@media\s*\(max-width:\s*768px\)/)
  assert.match(out, /<header>/)
  assert.match(out, /<section/)
  assert.match(out, /<footer>/)
  assert.match(out, /display:grid/)
  assert.match(out, /gap:12px/)
  assert.match(out, /transform:translateY\(2px\)/)
  assert.match(out, /grid-template-columns/)
  assert.match(out, /clamp\(/)
})

test('dangerous inline styles removed from responsive fixture', () => {
  const poisoned = `${responsiveKo}<div style="background:url(javascript:alert(1));-moz-binding:url(x);behavior:url(x);width:expression(alert(1))"></div>`
  const out = sanitizeMaterialShareHtml(poisoned)
  assert.doesNotMatch(out, /javascript:/i)
  assert.doesNotMatch(out, /expression/i)
  assert.doesNotMatch(out, /-moz-binding/i)
  assert.doesNotMatch(out, /behavior:/i)
})

test('standalone page builder accepts sanitized responsive-ko with OG meta', () => {
  const sanitized = sanitizeMaterialShareHtml(responsiveKo)
  const page = buildStandaloneHtmlPage({
    html: sanitized,
    title: '가상 보험 상담',
    description: '데모 설명',
    ogImageUrl: 'https://example.com/og.jpg',
    pageUrl: 'https://example.com/m/demo',
  })
  assert.match(page, /property="og:title" content="가상 보험 상담"/)
  assert.match(page, /property="og:image" content="https:\/\/example\.com\/og\.jpg"/)
  assert.match(page, /<header>/)
  assert.match(page, /<!DOCTYPE html>/i)
})

const ATTACK_INLINE_SNIPPETS = [
  '<div style="width:expression(alert(1))">x</div>',
  '<p style="background:url(javascript:alert(1))">x</p>',
  '<span style="behavior:url(#default#anchor)">x</span>',
  '<td style="-moz-binding:url(xbl.xml#x)">x</td>',
  '<img style="background:url(data:text/html,<script>1</script>)" src="data:image/png;base64,iVBORw0KGgo=" alt="x">',
]

test('all __fixtures__ html files sanitize without throw', () => {
  const files = readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.html'))
  assert.ok(files.length >= 2)
  for (const file of files) {
    const raw = readFileSync(path.join(FIXTURES_DIR, file), 'utf8')
    assert.doesNotThrow(() => sanitizeMaterialShareHtml(raw), `sanitize threw for ${file}`)
    const combined = `${raw}\n${ATTACK_INLINE_SNIPPETS.join('\n')}`
    assert.doesNotThrow(() => sanitizeMaterialShareHtml(combined), `sanitize threw for ${file}+attacks`)
  }
})