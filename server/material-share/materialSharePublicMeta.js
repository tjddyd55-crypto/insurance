import { escapeHtmlAttr } from '../lib/customerInviteRegistrationPublic.js'
import { pickEffectiveThumbFile } from './materialShareEffectiveThumb.js'
import {
  MATERIAL_SHARE_OG_HEIGHT,
  MATERIAL_SHARE_OG_VERSION,
  MATERIAL_SHARE_OG_WIDTH,
} from './materialShareOgImage.js'

export const MATERIAL_SHARE_FALLBACK_TITLE = '공유 자료'

/**
 * @param {Date | string | null | undefined} [thumbUpdatedAt]
 */
export function buildMaterialShareOgVersionValue(thumbUpdatedAt) {
  if (!thumbUpdatedAt) return MATERIAL_SHARE_OG_VERSION
  const ms = new Date(thumbUpdatedAt).getTime()
  if (!Number.isFinite(ms) || ms <= 0) return MATERIAL_SHARE_OG_VERSION
  return `${MATERIAL_SHARE_OG_VERSION}-${ms}`
}

/**
 * @param {import('express').Request} req
 * @param {string} token
 * @param {{ thumbUpdatedAt?: Date | string | null }} [options]
 */
export function buildMaterialShareOgImageUrl(req, token, options = {}) {
  const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'https').split(',')[0].trim()
  const host = String(req.headers['x-forwarded-host'] ?? req.get('host') ?? '').split(',')[0].trim()
  const path = `/api/public/material-shares/${encodeURIComponent(token)}/og.jpg`
  const v = encodeURIComponent(buildMaterialShareOgVersionValue(options.thumbUpdatedAt))
  const suffix = `?v=${v}`
  if (!host) return `${path}${suffix}`
  return `${proto}://${host}${path}${suffix}`
}

/**
 * @param {import('express').Request} req
 * @param {object} material
 * @param {object[]} files
 */
export function buildMaterialShareOgImageUrlForShare(req, material, files) {
  const token = String(material?.share_token ?? '').trim()
  if (!token) return buildMaterialShareOgImageUrl(req, 'unknown')
  const thumb = pickEffectiveThumbFile(material, files)
  return buildMaterialShareOgImageUrl(req, token, { thumbUpdatedAt: thumb?.thumb_updated_at })
}

/**
 * @param {import('express').Request} req
 * @param {string} token
 */
export function buildMaterialSharePageUrl(req, token) {
  const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'https').split(',')[0].trim()
  const host = String(req.headers['x-forwarded-host'] ?? req.get('host') ?? '').split(',')[0].trim()
  const path = `/m/${encodeURIComponent(token)}`
  if (!host) return path
  return `${proto}://${host}${path}`
}

/**
 * @param {string} html
 * @param {{ title: string, description: string, token: string, thumbUpdatedAt?: Date | string | null }} payload
 * @param {import('express').Request} req
 */
export function injectMaterialSharePublicMeta(html, payload, req) {
  const title = String(payload.title ?? '').trim() || MATERIAL_SHARE_FALLBACK_TITLE
  const desc = String(payload.description ?? '').trim().slice(0, 500)
  const token = String(payload.token ?? '').trim()
  const image = buildMaterialShareOgImageUrl(req, token || 'unknown', {
    thumbUpdatedAt: payload.thumbUpdatedAt,
  })
  const pageUrl = token ? buildMaterialSharePageUrl(req, token) : buildMaterialSharePageUrl(req, '')

  const t = escapeHtmlAttr(title)
  const d = escapeHtmlAttr(desc || title)
  const img = escapeHtmlAttr(image)
  const url = escapeHtmlAttr(pageUrl)

  const metaBlock = `
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="description" content="${d}" />
    <meta property="og:title" content="${t}" />
    <meta property="og:description" content="${d}" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="${img}" />
    <meta property="og:image:width" content="${MATERIAL_SHARE_OG_WIDTH}" />
    <meta property="og:image:height" content="${MATERIAL_SHARE_OG_HEIGHT}" />
    <meta property="og:url" content="${url}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${t}" />
    <meta name="twitter:description" content="${d}" />
    <meta name="twitter:image" content="${img}" />
`

  let out = String(html)
    .replace(/<title>[^<]*<\/title>/i, `<title>${t}</title>`)
    .replace(/<meta\s+name=["']viewport["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']description["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']robots["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:title["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:description["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:type["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:image["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:image:width["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:image:height["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:url["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:card["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:title["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:description["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:image["'][^>]*>/gi, '')

  out = out.replace(/<head>/i, `<head>${metaBlock}`)
  return out
}