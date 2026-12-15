import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'

import {
  buildMaterialShareThumb,
  materialSharePdfjsAssetDir,
} from './materialShareThumbs.js'

test('pdfjs asset dirs are filesystem paths with trailing slash', () => {
  const fonts = materialSharePdfjsAssetDir('standard_fonts')
  const cmaps = materialSharePdfjsAssetDir('cmaps')
  assert.match(fonts, /standard_fonts[\\/]$/)
  assert.match(cmaps, /cmaps[\\/]$/)
  assert.doesNotMatch(fonts, /^file:/)
  assert.doesNotMatch(fonts, /LiberationSans-Regular\.ttf$/)
})

test('buildMaterialShareThumb renders smoke PDF without font load warning', async () => {
  const fixture = path.resolve('/workspace/t1008-share/fixtures/smoke-test.pdf')
  const pdfBuf = await readFile(fixture)
  const warnings = []
  const origWarn = console.warn
  console.warn = (...args) => {
    warnings.push(args.join(' '))
    origWarn.apply(console, args)
  }
  try {
    const thumb = await buildMaterialShareThumb(pdfBuf, 'application/pdf')
    assert.ok(thumb.length > 100)
    assert.ok(thumb[0] === 0xff && thumb[1] === 0xd8)
    const fontNoise = warnings.filter((w) => /Unable to load font data/i.test(w))
    assert.equal(fontNoise.length, 0, fontNoise.join('\n'))
  } finally {
    console.warn = origWarn
  }
})