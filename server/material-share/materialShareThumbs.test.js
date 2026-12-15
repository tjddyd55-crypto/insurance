import assert from 'node:assert/strict'
import test from 'node:test'

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

import {
  buildMaterialShareThumb,
  materialSharePdfjsAssetDir,
} from './materialShareThumbs.js'

async function onePageSmokePdf() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Material share thumb smoke', {
    x: 72,
    y: 700,
    size: 18,
    font,
    color: rgb(0, 0, 0),
  })
  return Buffer.from(await doc.save())
}

test('pdfjs asset dirs are filesystem paths with trailing slash', () => {
  const fonts = materialSharePdfjsAssetDir('standard_fonts')
  const cmaps = materialSharePdfjsAssetDir('cmaps')
  assert.match(fonts, /standard_fonts[\\/]$/)
  assert.match(cmaps, /cmaps[\\/]$/)
  assert.doesNotMatch(fonts, /^file:/)
  assert.doesNotMatch(fonts, /LiberationSans-Regular\.ttf$/)
})

test('buildMaterialShareThumb renders smoke PDF without font load warning', async () => {
  const pdfBuf = await onePageSmokePdf()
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