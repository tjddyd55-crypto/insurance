import sharp from 'sharp'

const ALPHA_INK_THRESHOLD = 16
const WHITE_BG_MIN = 245
const SHORT_SIDE_PAD_RATIO = 0.04
const MIN_PAD_PX = 4
const DILATE_SHORT_RATIO = 0.008
const MIN_DILATE_PX = 1
const MAX_DILATE_PX = 3
const INK_RGB_FACTOR = 0.12

function toBuffer(bytes) {
  return Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
}

/**
 * @param {Buffer} data rgba
 * @param {number} w
 * @param {number} h
 * @param {boolean} useAlphaInk
 * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
 */
function findInkBoundingBox(data, w, h, useAlphaInk) {
  let minX = w
  let minY = h
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const a = data[i + 3]
      const isInk = useAlphaInk
        ? a > ALPHA_INK_THRESHOLD
        : !(r >= WHITE_BG_MIN && g >= WHITE_BG_MIN && b >= WHITE_BG_MIN)
      if (!isInk) continue
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }

  if (maxX < 0) return null
  return { minX, minY, maxX, maxY }
}

function paddingPx(shortSide) {
  return Math.max(MIN_PAD_PX, Math.round(shortSide * SHORT_SIDE_PAD_RATIO))
}

function dilateWidthPx(cropShortSide) {
  return Math.min(MAX_DILATE_PX, Math.max(MIN_DILATE_PX, Math.round(cropShortSide * DILATE_SHORT_RATIO)))
}

/**
 * @param {Buffer} rgba
 * @param {number} width
 * @param {number} height
 * @param {number} dilateW
 * @returns {Promise<Buffer>}
 */
async function enhanceCroppedRgba(rgba, width, height, dilateW) {
  const pixelCount = width * height
  const alphaMask = Buffer.alloc(pixelCount)
  for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
    alphaMask[p] = rgba[i + 3]
  }

  // sharp morph 연산은 내부 invert 후 처리된다. 밝은 잉크(알파)를 두껍게 하려면 erode 를 쓴다.
  const dilatedAlpha = await sharp(alphaMask, { raw: { width, height, channels: 1 } })
    .greyscale()
    .erode(dilateW)
    .raw()
    .toBuffer()

  const out = Buffer.alloc(pixelCount * 4)
  for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
    const a = dilatedAlpha[p]
    if (a <= ALPHA_INK_THRESHOLD) {
      continue
    }
    out[i] = Math.min(255, Math.round(rgba[i] * INK_RGB_FACTOR))
    out[i + 1] = Math.min(255, Math.round(rgba[i + 1] * INK_RGB_FACTOR))
    out[i + 2] = Math.min(255, Math.round(rgba[i + 2] * INK_RGB_FACTOR))
    out[i + 3] = a
  }

  return sharp(out, { raw: { width, height, channels: 4 } }).png().toBuffer()
}

/**
 * @param {Buffer} data full-image rgba
 * @param {number} w
 * @param {number} h
 * @param {{ left: number, top: number, cropW: number, cropH: number }} crop
 * @param {boolean} useAlphaInk
 * @returns {Buffer}
 */
function buildCroppedRgba(data, w, h, crop, useAlphaInk) {
  const { left, top, cropW, cropH } = crop
  const cropRgba = Buffer.alloc(cropW * cropH * 4)
  for (let y = 0; y < cropH; y++) {
    for (let x = 0; x < cropW; x++) {
      const srcI = ((top + y) * w + (left + x)) * 4
      const dstI = (y * cropW + x) * 4
      const r = data[srcI]
      const g = data[srcI + 1]
      const b = data[srcI + 2]
      const a = data[srcI + 3]
      if (useAlphaInk) {
        cropRgba[dstI] = r
        cropRgba[dstI + 1] = g
        cropRgba[dstI + 2] = b
        cropRgba[dstI + 3] = a
      } else if (r >= WHITE_BG_MIN && g >= WHITE_BG_MIN && b >= WHITE_BG_MIN) {
        cropRgba[dstI + 3] = 0
      } else {
        cropRgba[dstI] = r
        cropRgba[dstI + 1] = g
        cropRgba[dstI + 2] = b
        cropRgba[dstI + 3] = 255
      }
    }
  }
  return cropRgba
}

/**
 * 서명 PNG를 크롭·획 보강·대비 강화한 뒤 스탬프용 RGBA PNG로 반환한다.
 * 실패 시 원본을 그대로 반환한다.
 *
 * @param {Buffer | Uint8Array} pngBytes
 * @returns {Promise<Buffer>}
 */
export async function prepareSignaturePngForStamp(pngBytes) {
  const original = toBuffer(pngBytes)
  if (!original.length) return original

  try {
    const probe = sharp(original, { failOn: 'none' })
    const meta = await probe.metadata()
    if (meta.format !== 'png' || !meta.width || !meta.height) {
      return original
    }

    const w = meta.width
    const h = meta.height
    const useAlphaInk = meta.hasAlpha === true

    const { data } = await sharp(original).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

    const bbox = findInkBoundingBox(data, w, h, useAlphaInk)
    if (!bbox) return original

    const pad = paddingPx(Math.min(w, h))
    const left = Math.max(0, bbox.minX - pad)
    const top = Math.max(0, bbox.minY - pad)
    const right = Math.min(w - 1, bbox.maxX + pad)
    const bottom = Math.min(h - 1, bbox.maxY + pad)
    const cropW = right - left + 1
    const cropH = bottom - top + 1
    if (cropW < 1 || cropH < 1) return original

    const dilateW = dilateWidthPx(Math.min(cropW, cropH))
    const cropRgba = buildCroppedRgba(data, w, h, { left, top, cropW, cropH }, useAlphaInk)
    const out = await enhanceCroppedRgba(cropRgba, cropW, cropH, dilateW)
    if (!out.length) return original
    const outMeta = await sharp(out).metadata()
    if (!outMeta.width || !outMeta.height) return original
    return out
  } catch {
    return original
  }
}