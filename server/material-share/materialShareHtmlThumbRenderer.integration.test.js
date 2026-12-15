import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  renderMaterialShareHtmlThumbJpeg,
  resolveMaterialShareChromiumLaunch,
} from './materialShareHtmlThumbRenderer.js'
import { sanitizeMaterialShareHtml } from './materialShareHtmlSanitizer.js'
import { assertMaterialShareThumbJpegNotBlank } from './materialShareThumbImageAssert.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const responsiveKo = readFileSync(path.join(__dirname, '__fixtures__', 'responsive-ko.html'), 'utf8')

test('html thumb preparation accepts responsive-ko fixture via sanitizer', () => {
  const sanitized = sanitizeMaterialShareHtml(responsiveKo)
  assert.match(sanitized, /<html/i)
  assert.match(sanitized, /display:grid/)
})

test('renderMaterialShareHtmlThumbJpeg produces non-blank jpeg for responsive-ko', async (t) => {
  if (process.env.MATERIAL_SHARE_SKIP_HTML_THUMB_INTEGRATION === '1') {
    t.skip('MATERIAL_SHARE_SKIP_HTML_THUMB_INTEGRATION=1')
    return
  }
  const launch = await resolveMaterialShareChromiumLaunch()
  if (!launch) {
    t.skip('no chromium available')
    return
  }
    const jpeg = await renderMaterialShareHtmlThumbJpeg(responsiveKo)
    assert.ok(jpeg.length > 2000)
  await assertMaterialShareThumbJpegNotBlank(jpeg)
})