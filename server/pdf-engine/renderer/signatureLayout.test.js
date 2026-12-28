import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { computeSignatureDrawRect, SIGNATURE_INNER_BOX_RATIO } from './signatureLayout.js'
import { stampPdf } from './stampPdf.js'
import { normalizeFieldSpecList } from '../schema/fieldSpec.js'

/** 10×8 RGB PNG */
const PNG_10x8_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAICAIAAABPmPnhAAAADElEQVR4nGNgGJkAAAD4AAHEmkfOAAAAAElFTkSuQmCC'
/** 8×10 RGB PNG */
const PNG_8x10_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAKCAIAAAAGpYjXAAAADElEQVR4nGNgGKkAAAD6AAFvfTbyAAAAAElFTkSuQmCC'

function png10x8() {
  return Buffer.from(PNG_10x8_B64, 'base64')
}

test('legacy anchor: x,y 는 박스 좌하단', () => {
  const r = computeSignatureDrawRect(
    { page: 0, x: 100, y: 200, width: 50, height: 40, align: 'left' },
    100,
    100,
  )
  assert.equal(r.boxLeft, 100)
  assert.equal(r.boxBottom, 200)
  assert.equal(r.boxWidth, 50)
  assert.equal(r.boxHeight, 40)
  const innerW = 50 * SIGNATURE_INNER_BOX_RATIO
  const innerH = 40 * SIGNATURE_INNER_BOX_RATIO
  const scale = Math.min(innerW / 100, innerH / 100)
  assert.equal(r.width, 100 * scale)
  assert.equal(r.height, 100 * scale)
  assert.equal(r.x, 100 + (50 - r.width) / 2)
  assert.equal(r.y, 200 + (40 - r.height) / 2)
})

test('center anchor: 박스 중심이 placement x,y', () => {
  const cx = 120
  const cy = 340
  const r = computeSignatureDrawRect(
    { page: 0, x: cx, y: cy, width: 60, height: 30, positionAnchor: 'center', align: 'left' },
    200,
    100,
  )
  assert.equal(r.boxLeft, cx - 30)
  assert.equal(r.boxBottom, cy - 15)
  const centerX = r.x + r.width / 2
  const centerY = r.y + r.height / 2
  assert.ok(Math.abs(centerX - cx) < 1e-6)
  assert.ok(Math.abs(centerY - cy) < 1e-6)
})

test('wide image: 종횡비 유지, 박스 안에 맞춤(낮은 칸이 한계)', () => {
  const r = computeSignatureDrawRect(
    { page: 0, x: 0, y: 0, width: 100, height: 20 },
    200,
    50,
  )
  const innerH = 20 * SIGNATURE_INNER_BOX_RATIO
  const scale = innerH / 50
  assert.equal(r.height, 50 * scale)
  assert.equal(r.width, 200 * scale)
  assert.ok(r.width <= 100)
  assert.ok(r.height <= 20)
})

test('tall image: 종횡비 유지, 너비에 맞춤', () => {
  const r = computeSignatureDrawRect(
    { page: 0, x: 0, y: 0, width: 40, height: 100 },
    50,
    200,
  )
  const innerW = 40 * SIGNATURE_INNER_BOX_RATIO
  const innerH = 100 * SIGNATURE_INNER_BOX_RATIO
  const scale = Math.min(innerW / 50, innerH / 200)
  assert.equal(r.width, 50 * scale)
  assert.equal(r.height, 200 * scale)
  assert.ok(r.width <= 40)
  assert.ok(r.height <= 100)
})

test('missing width/height: image×0.35 fallback, center anchor', () => {
  const iw = 100
  const ih = 80
  const cx = 250
  const cy = 400
  const r = computeSignatureDrawRect(
    { page: 0, x: cx, y: cy, positionAnchor: 'center' },
    iw,
    ih,
  )
  const fw = iw * 0.35
  const fh = ih * 0.35
  assert.equal(r.boxWidth, fw)
  assert.equal(r.boxHeight, fh)
  assert.equal(r.boxLeft, cx - fw / 2)
  assert.equal(r.boxBottom, cy - fh / 2)
})

test('drawn image never exceeds box', () => {
  const cases = [
    { placement: { page: 0, x: 10, y: 20, width: 33, height: 77 }, iw: 400, ih: 90 },
    {
      placement: { page: 0, x: 50, y: 60, width: 40, height: 40, positionAnchor: 'center' },
      iw: 12,
      ih: 999,
    },
  ]
  for (const { placement, iw, ih } of cases) {
    const r = computeSignatureDrawRect(placement, iw, ih)
    assert.ok(r.width <= r.boxWidth + 1e-9)
    assert.ok(r.height <= r.boxHeight + 1e-9)
    assert.ok(r.x >= r.boxLeft - 1e-9)
    assert.ok(r.y >= r.boxBottom - 1e-9)
    assert.ok(r.x + r.width <= r.boxLeft + r.boxWidth + 1e-9)
    assert.ok(r.y + r.height <= r.boxBottom + r.boxHeight + 1e-9)
  }
})

test('integration: center-anchored stamp — helper 좌표와 pdf-lib embed 크기 일치', async () => {
  const png = png10x8()
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  const template = Buffer.from(await doc.save())
  const placement = {
    page: 0,
    x: 100,
    y: 80,
    width: 40,
    height: 32,
    positionAnchor: 'center',
    align: 'left',
  }
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'sig',
      label: '서명',
      fieldType: 'signature',
      required: false,
      orderIndex: 0,
      placements: [placement],
    },
  ])
  const { prepareSignaturePngForStamp } = await import('./signatureImagePrep.js')
  const prepared = await prepareSignaturePngForStamp(png)
  const embedded = await (await PDFDocument.create()).embedPng(prepared)
  const expected = computeSignatureDrawRect(placement, embedded.width, embedded.height)
  const out = await stampPdf(template, fields, {}, { sig: png })
  assert.ok(out.byteLength > template.byteLength)
  const reloaded = await PDFDocument.load(out)
  assert.equal(reloaded.getPageCount(), 1)
  assert.ok(expected.width <= 40 * SIGNATURE_INNER_BOX_RATIO + 1e-6)
  assert.ok(expected.height <= 32 * SIGNATURE_INNER_BOX_RATIO + 1e-6)
  assert.ok(Math.abs(expected.x + expected.width / 2 - placement.x) < 1e-6)
  assert.ok(Math.abs(expected.y + expected.height / 2 - placement.y) < 1e-6)
})

test('integration: legacy anchor stamp — 박스 좌하단 기준', async () => {
  const png = Buffer.from(PNG_8x10_B64, 'base64')
  const doc = await PDFDocument.create()
  doc.addPage([300, 300])
  const template = Buffer.from(await doc.save())
  const placement = { page: 0, x: 50, y: 60, width: 16, height: 20 }
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'sig',
      label: '서명',
      fieldType: 'signature',
      required: false,
      orderIndex: 0,
      placements: [placement],
    },
  ])
  const { prepareSignaturePngForStamp } = await import('./signatureImagePrep.js')
  const prepared = await prepareSignaturePngForStamp(png)
  const embedded = await (await PDFDocument.create()).embedPng(prepared)
  const expected = computeSignatureDrawRect(placement, embedded.width, embedded.height)
  assert.equal(expected.boxLeft, 50)
  assert.equal(expected.boxBottom, 60)
  const out = await stampPdf(template, fields, {}, { sig: png })
  assert.ok(out.byteLength > template.byteLength)
})