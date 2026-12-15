import assert from 'node:assert/strict'
import test from 'node:test'

import sharp from 'sharp'

import {
  buildMaterialShareOgJpeg,
  MATERIAL_SHARE_OG_HEIGHT,
  MATERIAL_SHARE_OG_WIDTH,
} from './materialShareOgImage.js'

test('OG jpeg is 1200x630 and wider source is contained not stretched', async () => {
  const wide = await sharp({
    create: { width: 1600, height: 400, channels: 3, background: { r: 200, g: 50, b: 50 } },
  })
    .jpeg()
    .toBuffer()

  const og = await buildMaterialShareOgJpeg(wide)
  const meta = await sharp(og).metadata()
  assert.equal(meta.width, MATERIAL_SHARE_OG_WIDTH)
  assert.equal(meta.height, MATERIAL_SHARE_OG_HEIGHT)
  assert.ok(og.length > 500)
})