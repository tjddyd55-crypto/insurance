import sharp from 'sharp'

export const MATERIAL_SHARE_OG_WIDTH = 1200
export const MATERIAL_SHARE_OG_HEIGHT = 630

/**
 * 카카오톡용 OG JPEG — 1200×630 cover(상단 기준), 패딩·배경 없음.
 * @param {Buffer} thumbJpeg
 */
export async function buildMaterialShareOgJpeg(thumbJpeg) {
  return sharp(thumbJpeg)
    .rotate()
    .resize({
      width: MATERIAL_SHARE_OG_WIDTH,
      height: MATERIAL_SHARE_OG_HEIGHT,
      fit: 'cover',
      position: 'top',
    })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer()
}