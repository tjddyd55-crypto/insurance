import assert from 'node:assert/strict'

import sharp from 'sharp'

const MIN_CHANNEL_STDEV = 8

/**
 * @param {Buffer} jpegBuffer
 * @param {{ minStdev?: number }} [opts]
 */
export async function assertMaterialShareThumbJpegNotBlank(jpegBuffer, opts = {}) {
  const minStdev = opts.minStdev ?? MIN_CHANNEL_STDEV
  const stats = await sharp(jpegBuffer).stats()
  const channels = stats.channels ?? []
  assert.ok(channels.length >= 3, 'expected RGB JPEG stats')
  const maxStdev = Math.max(...channels.map((c) => c.stdev ?? 0))
  assert.ok(
    maxStdev > minStdev,
    `thumbnail looks near-uniform (max channel stdev ${maxStdev} <= ${minStdev})`,
  )
}