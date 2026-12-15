import sharp from 'sharp'

export const MATERIAL_SHARE_OG_WIDTH = 1200
export const MATERIAL_SHARE_OG_HEIGHT = 630
export const MATERIAL_SHARE_OG_BG = { r: 245, g: 246, b: 248 }

/**
 * 카카오톡용 OG JPEG — contain, 왜곡 없음, 밝은 배경.
 * @param {Buffer} thumbJpeg
 */
export async function buildMaterialShareOgJpeg(thumbJpeg) {
  const source = sharp(thumbJpeg).rotate()
  const meta = await source.metadata()
  const w = meta.width ?? 1
  const h = meta.height ?? 1
  const scale = Math.min(MATERIAL_SHARE_OG_WIDTH / w, MATERIAL_SHARE_OG_HEIGHT / h, 1)
  const fitW = Math.max(1, Math.round(w * scale))
  const fitH = Math.max(1, Math.round(h * scale))
  const left = Math.floor((MATERIAL_SHARE_OG_WIDTH - fitW) / 2)
  const top = Math.floor((MATERIAL_SHARE_OG_HEIGHT - fitH) / 2)

  const resized = await source
    .resize({ width: fitW, height: fitH, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer()

  return sharp({
    create: {
      width: MATERIAL_SHARE_OG_WIDTH,
      height: MATERIAL_SHARE_OG_HEIGHT,
      channels: 3,
      background: MATERIAL_SHARE_OG_BG,
    },
  })
    .composite([{ input: resized, left, top }])
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer()
}