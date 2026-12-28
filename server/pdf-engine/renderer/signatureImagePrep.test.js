import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { PDFDocument } from 'pdf-lib'
import { prepareSignaturePngForStamp } from './signatureImagePrep.js'
import { stampPdf } from './stampPdf.js'
import { normalizeFieldSpecList } from '../schema/fieldSpec.js'

const ALPHA_INK_THRESHOLD = 16

async function countInkPixels(pngBuffer) {
  const { data, info } = await sharp(pngBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let count = 0
  for (let i = 3; i < data.length; i += info.channels) {
    if (data[i] > ALPHA_INK_THRESHOLD) count++
  }
  return count
}

/** 넓은 투명 여백 + 중앙 가느다란 획 */
async function makePaddedSignaturePng() {
  const w = 400
  const h = 300
  const rgba = Buffer.alloc(w * h * 4, 0)
  const y0 = 140
  const y1 = 160
  const x0 = 120
  const x1 = 280
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * w + x) * 4
      rgba[i] = 20
      rgba[i + 1] = 20
      rgba[i + 2] = 20
      rgba[i + 3] = 220
    }
  }
  return sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer()
}

test('prepareSignaturePngForStamp: 큰 여백 PNG는 잉크+bbox 패딩 수준으로 축소', async () => {
  const source = await makePaddedSignaturePng()
  const srcMeta = await sharp(source).metadata()
  const out = await prepareSignaturePngForStamp(source)
  const outMeta = await sharp(out).metadata()

  assert.ok(outMeta.width < srcMeta.width)
  assert.ok(outMeta.height < srcMeta.height)
  const inkW = 280 - 120 + 1
  const inkH = 160 - 140 + 1
  const pad = Math.max(4, Math.round(Math.min(400, 300) * 0.04))
  assert.ok(outMeta.width <= inkW + pad * 2 + 4)
  assert.ok(outMeta.height <= inkH + pad * 2 + 4)
  assert.ok(outMeta.width >= inkW)
  assert.ok(outMeta.height >= inkH)
})

test('prepareSignaturePngForStamp: dilation으로 잉크 픽셀 수 증가', async () => {
  const w = 80
  const h = 60
  const rgba = Buffer.alloc(w * h * 4, 0)
  for (let y = 15; y < 45; y++) {
    const i = (y * w + 40) * 4
    rgba[i] = 10
    rgba[i + 1] = 10
    rgba[i + 2] = 10
    rgba[i + 3] = 255
  }
  const source = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer()
  const before = await countInkPixels(source)
  const out = await prepareSignaturePngForStamp(source)
  const after = await countInkPixels(out)
  assert.ok(after > before, `after=${after} before=${before}`)
})

test('prepareSignaturePngForStamp: 잘못된 바이트는 원본 반환', async () => {
  const garbage = Buffer.from('not-a-png-file')
  const out = await prepareSignaturePngForStamp(garbage)
  assert.equal(out, garbage)
})

test('integration: 여백 큰 서명 PNG 스탬프 후 PDF 생성', async () => {
  const png = await makePaddedSignaturePng()
  const doc = await PDFDocument.create()
  doc.addPage([612, 792])
  const template = Buffer.from(await doc.save())
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'sig',
      label: '서명',
      fieldType: 'signature',
      required: false,
      orderIndex: 0,
      placements: [{ page: 0, x: 200, y: 400, width: 120, height: 48 }],
    },
  ])
  const out = await stampPdf(template, fields, {}, { sig: png })
  assert.ok(out.byteLength > template.byteLength)
  const reloaded = await PDFDocument.load(out)
  assert.equal(reloaded.getPageCount(), 1)
})