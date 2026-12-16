import sharp from 'sharp'

export const MATERIAL_SHARE_OG_WIDTH = 1200
export const MATERIAL_SHARE_OG_HEIGHT = 630

/** 카카오 등 OG 캐시 무효화용 — og:image URL에 ?v= 로 붙인다. */
export const MATERIAL_SHARE_OG_VERSION = '2'

/** @type {Buffer | null} */
let cachedMaterialShareOgFallbackJpeg = null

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

/**
 * 썸네일 없을 때 OG용 1200×630 브랜드 JPEG (메모리 캐시).
 */
export async function buildMaterialShareOgFallbackJpeg() {
  if (cachedMaterialShareOgFallbackJpeg) {
    return cachedMaterialShareOgFallbackJpeg
  }
  const svg = `
<svg width="${MATERIAL_SHARE_OG_WIDTH}" height="${MATERIAL_SHARE_OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#1d4ed8"/>
  <text
    x="50%"
    y="50%"
    dominant-baseline="middle"
    text-anchor="middle"
    fill="#ffffff"
    font-family="system-ui, -apple-system, 'Segoe UI', sans-serif"
    font-size="72"
    font-weight="700"
  >ONE FC</text>
</svg>`
  cachedMaterialShareOgFallbackJpeg = await sharp(Buffer.from(svg))
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer()
  return cachedMaterialShareOgFallbackJpeg
}