import assert from 'node:assert/strict'
import test from 'node:test'

import sharp from 'sharp'

import {
  buildMaterialShareOgFallbackJpeg,
  buildMaterialShareOgJpeg,
  MATERIAL_SHARE_OG_HEIGHT,
  MATERIAL_SHARE_OG_WIDTH,
} from './materialShareOgImage.js'

/** @typedef {{ r: number; g: number; b: number }} Rgb */

const LETTERBOX_BG = { r: 245, g: 246, b: 248 }

/** @param {Rgb} a @param {Rgb} b @param {number} [tol] */
function rgbNear(a, b, tol = 12) {
  return (
    Math.abs(a.r - b.r) <= tol &&
    Math.abs(a.g - b.g) <= tol &&
    Math.abs(a.b - b.b) <= tol
  )
}

/** @param {Buffer} jpeg @param {number} x @param {number} y @returns {Promise<Rgb>} */
async function sampleRgb(jpeg, x, y) {
  const { data } = await sharp(jpeg)
    .extract({ left: x, top: y, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { r: data[0], g: data[1], b: data[2] }
}

test('fallback OG jpeg is 1200x630', async () => {
  const fallback = await buildMaterialShareOgFallbackJpeg()
  const meta = await sharp(fallback).metadata()
  assert.equal(meta.width, MATERIAL_SHARE_OG_WIDTH)
  assert.equal(meta.height, MATERIAL_SHARE_OG_HEIGHT)
  assert.ok(fallback.length > 500)
})

test('OG jpeg is always 1200x630', async () => {
  const thumb = await sharp({
    create: { width: 800, height: 500, channels: 3, background: { r: 10, g: 20, b: 30 } },
  })
    .jpeg()
    .toBuffer()

  const og = await buildMaterialShareOgJpeg(thumb)
  const meta = await sharp(og).metadata()
  assert.equal(meta.width, MATERIAL_SHARE_OG_WIDTH)
  assert.equal(meta.height, MATERIAL_SHARE_OG_HEIGHT)
  assert.ok(og.length > 500)
})

test('portrait thumb cover-crops from top — red top visible, no letterbox margins', async () => {
  const redBand = await sharp({
    create: { width: 1200, height: 1500, channels: 3, background: { r: 220, g: 20, b: 20 } },
  })
    .png()
    .toBuffer()

  const portrait = await sharp({
    create: { width: 1200, height: 3000, channels: 3, background: { r: 20, g: 40, b: 220 } },
  })
    .composite([{ input: redBand, left: 0, top: 0 }])
    .jpeg()
    .toBuffer()

  const og = await buildMaterialShareOgJpeg(portrait)
  const meta = await sharp(og).metadata()
  assert.equal(meta.width, MATERIAL_SHARE_OG_WIDTH)
  assert.equal(meta.height, MATERIAL_SHARE_OG_HEIGHT)

  const red = { r: 220, g: 20, b: 20 }
  const corners = [
    await sampleRgb(og, 0, 0),
    await sampleRgb(og, MATERIAL_SHARE_OG_WIDTH - 1, 0),
    await sampleRgb(og, 0, MATERIAL_SHARE_OG_HEIGHT - 1),
    await sampleRgb(og, MATERIAL_SHARE_OG_WIDTH - 1, MATERIAL_SHARE_OG_HEIGHT - 1),
  ]
  for (const px of corners) {
    assert.ok(rgbNear(px, red), `expected red-ish crop, got ${JSON.stringify(px)}`)
    assert.ok(!rgbNear(px, LETTERBOX_BG, 4), 'corner must not be letterbox background')
  }
})

test('wide thumb fills 1200x630 frame via cover', async () => {
  const fill = { r: 200, g: 50, b: 50 }
  const wide = await sharp({
    create: { width: 3000, height: 630, channels: 3, background: fill },
  })
    .jpeg()
    .toBuffer()

  const og = await buildMaterialShareOgJpeg(wide)
  const meta = await sharp(og).metadata()
  assert.equal(meta.width, MATERIAL_SHARE_OG_WIDTH)
  assert.equal(meta.height, MATERIAL_SHARE_OG_HEIGHT)

  const center = await sampleRgb(og, Math.floor(MATERIAL_SHARE_OG_WIDTH / 2), Math.floor(MATERIAL_SHARE_OG_HEIGHT / 2))
  assert.ok(rgbNear(center, fill))
  assert.ok(!rgbNear(center, LETTERBOX_BG, 4))
})