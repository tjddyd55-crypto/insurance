import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  MATERIAL_SHARE_HTML_CSP,
  MATERIAL_SHARE_HTML_FIT_SCRIPT_SHA256,
  MATERIAL_SHARE_STANDALONE_HTML_CSP,
  MATERIAL_SHARE_STANDALONE_HTML_DOWNLOAD_CSP,
  buildMaterialShareHtmlViewCsp,
} from './materialShareHtmlCsp.js'
import { MATERIAL_SHARE_HTML_FIT_SCRIPT } from './materialShareHtmlFitScript.js'
import { buildStandaloneHtmlPage } from './materialShareHtmlPage.js'
import {
  analyzeMaterialShareHtmlScriptSupport,
  isViewportFitOnlyScript,
} from './materialShareHtmlScriptSupport.js'
import { prepareMaterialShareHtmlForView } from './materialShareHtmlView.js'
import { sanitizeMaterialShareHtml } from './materialShareHtmlSanitizer.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const fixturesDir = path.join(__dirname, '__fixtures__')

function loadFixture(name) {
  return readFileSync(path.join(fixturesDir, name), 'utf8')
}

test('view CSP uses sandbox allow-scripts and exact fit script sha256', () => {
  const csp = buildMaterialShareHtmlViewCsp()
  assert.match(csp, /sandbox allow-scripts/)
  assert.match(csp, new RegExp(`script-src 'sha256-${MATERIAL_SHARE_HTML_FIT_SCRIPT_SHA256}'`))
  assert.doesNotMatch(csp, /allow-same-origin/)
  assert.equal(MATERIAL_SHARE_HTML_CSP, buildMaterialShareHtmlViewCsp({ frameAncestors: "'self'" }))
  assert.equal(
    MATERIAL_SHARE_STANDALONE_HTML_CSP,
    buildMaterialShareHtmlViewCsp({ frameAncestors: "'none'" }),
  )
})

test('download CSP remains strict without scripts', () => {
  assert.match(MATERIAL_SHARE_STANDALONE_HTML_DOWNLOAD_CSP, /^sandbox;/)
  assert.doesNotMatch(MATERIAL_SHARE_STANDALONE_HTML_DOWNLOAD_CSP, /allow-scripts/)
  assert.match(MATERIAL_SHARE_STANDALONE_HTML_DOWNLOAD_CSP, /script-src 'none'/)
})

test('prepare injects platform fit script once and strips user script', () => {
  const raw = loadFixture('jszoom-800.html')
  const { html } = prepareMaterialShareHtmlForView(raw)
  const scripts = html.match(/<script\b/gi) ?? []
  assert.equal(scripts.length, 1)
  assert.ok(html.includes('data-onefc-fit'))
  assert.ok(html.includes('PROBE_A=360'))
  assert.doesNotMatch(html, /onerror=/i)
  assert.doesNotMatch(html, /var w=800/)
})

test('support notice only when non-viewport-fit script present', () => {
  const zoomOnly = loadFixture('jszoom-800.html')
  assert.equal(analyzeMaterialShareHtmlScriptSupport(zoomOnly), 'viewport-fit')
  const zoomPrepared = prepareMaterialShareHtmlForView(zoomOnly)
  assert.doesNotMatch(zoomPrepared.html, /id="onefc-ms-support-notice"/)

  const fetchScript = `<!DOCTYPE html><html><body><script>fetch('/x').then(function(){});</script><p>x</p></body></html>`
  assert.equal(analyzeMaterialShareHtmlScriptSupport(fetchScript), 'limited')
  const limitedPrepared = prepareMaterialShareHtmlForView(fetchScript)
  assert.match(limitedPrepared.html, /id="onefc-ms-support-notice"/)
})

test('viewport-fit classifier accepts zoom pattern and rejects fetch', () => {
  const fit = `document.body.style.zoom=(document.documentElement.clientWidth||window.innerWidth)/720;`
  assert.equal(isViewportFitOnlyScript(fit), true)
  assert.equal(isViewportFitOnlyScript(`fetch('x')`), false)
})

test('viewport-fit classifier rejects scripts that mutate text or use timers', () => {
  const limited = `var v=window.innerWidth;document.body.innerText='hi';document.body.style.zoom=v/720;`
  assert.equal(isViewportFitOnlyScript(limited), false)
})

test('prepare does not fail when CSS contains script-like text', () => {
  const raw = `<!DOCTYPE html><html><head><style>
  .x { background: url('</script><script>'); content: "<script"; }
  </style></head><body><p>ok</p></body></html>`
  assert.doesNotThrow(() => prepareMaterialShareHtmlForView(raw))
  const { html } = prepareMaterialShareHtmlForView(raw)
  assert.equal((html.match(/<script\b/gi) ?? []).length, 1)
})

test('fixtures sanitize and embed fit script for serve pipeline', () => {
  for (const file of [
    'fixed-600.html',
    'fixed-960-wrapper.html',
    'fixed-nested-840.html',
    'jszoom-800.html',
    'responsive-mq.html',
  ]) {
    const raw = loadFixture(file)
    assert.doesNotThrow(() => prepareMaterialShareHtmlForView(raw), file)
    const { html } = prepareMaterialShareHtmlForView(raw)
    const standalone = buildStandaloneHtmlPage({
      html,
      title: 't',
      description: 'd',
      ogImageUrl: 'https://example.com/og.jpg',
      pageUrl: 'https://example.com/m/tok',
    })
    assert.equal((standalone.match(/<script\b/gi) ?? []).length, 1, file)
    assert.doesNotMatch(standalone, /<iframe/i, file)
  }
})

test('responsive fixture keeps user scripts out after sanitize only path', () => {
  const raw = loadFixture('responsive-mq.html')
  const sanitized = sanitizeMaterialShareHtml(raw)
  assert.match(sanitized, /@media \(max-width:600px\)/)
  const { html } = prepareMaterialShareHtmlForView(raw)
  assert.equal((html.match(/<script\b/gi) ?? []).length, 1)
})