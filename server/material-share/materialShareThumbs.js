import sharp from 'sharp'

import { renderBinderPageImage } from '../personal-binder/renderBinderPageImage.js'

export const MATERIAL_SHARE_THUMB_WIDTH = 1200

/**
 * @param {Buffer} buffer
 * @param {string} mimeType
 */
export async function buildMaterialShareThumb(buffer, mimeType) {
  const mime = String(mimeType ?? '').toLowerCase().split(';')[0].trim()
  if (mime.startsWith('image/')) {
    return sharp(buffer)
      .rotate()
      .resize({ width: MATERIAL_SHARE_THUMB_WIDTH, withoutEnlargement: true, fit: 'inside' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer()
  }
  if (mime === 'application/pdf') {
    const rendered = await renderBinderPageImage({
      buffer,
      mimeType: 'application/pdf',
      page: 1,
      width: MATERIAL_SHARE_THUMB_WIDTH,
    })
    return rendered.buffer
  }
  throw Object.assign(new Error('썸네일을 만들 수 없는 형식입니다.'), { httpStatus: 422 })
}