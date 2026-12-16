import { escapeHtmlAttr } from '../lib/customerInviteRegistrationPublic.js'
import { getMaterialShareObjectBuffer } from './materialShareR2.js'
import { loadMaterialShareSettings } from './materialShareSettings.js'
import {
  buildMaterialShareOgImageUrlForShare,
  buildMaterialSharePageUrl,
  MATERIAL_SHARE_FALLBACK_TITLE,
} from './materialSharePublicMeta.js'
import { MATERIAL_SHARE_OG_HEIGHT, MATERIAL_SHARE_OG_WIDTH } from './materialShareOgImage.js'
import {
  resolvePublicMaterialShare,
  resolvePublicMaterialFile,
} from './materialShareService.js'
import { buildMaterialShareContentDisposition } from './materialShareFilename.js'
import {
  MATERIAL_SHARE_STANDALONE_HTML_CSP,
  MATERIAL_SHARE_STANDALONE_HTML_DOWNLOAD_CSP,
} from './materialShareHtmlCsp.js'
import { prepareMaterialShareHtmlForView } from './materialShareHtmlView.js'

export { MATERIAL_SHARE_STANDALONE_HTML_CSP, MATERIAL_SHARE_STANDALONE_HTML_DOWNLOAD_CSP }

const OG_TWITTER_META_RE =
  /<meta\s+(?:property=["']og:[^"']+["']|name=["'](?:twitter:[^"']+|description)["'])\s*[^>]*\/?>/gi

/**
 * @param {{ html: string, title: string, description: string, ogImageUrl: string, pageUrl: string }} input
 */
export function buildStandaloneHtmlPage({ html, title, description, ogImageUrl, pageUrl }) {
  const materialTitle = String(title ?? '').trim() || MATERIAL_SHARE_FALLBACK_TITLE
  const desc = String(description ?? '').trim().slice(0, 500)
  const d = escapeHtmlAttr(desc || materialTitle)
  const t = escapeHtmlAttr(materialTitle)
  const img = escapeHtmlAttr(ogImageUrl)
  const url = escapeHtmlAttr(pageUrl)

  const injectedMeta = `
<meta charset="utf-8">
<meta name="robots" content="noindex, nofollow">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:type" content="website">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="${MATERIAL_SHARE_OG_WIDTH}">
<meta property="og:image:height" content="${MATERIAL_SHARE_OG_HEIGHT}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${img}">
`

  let doc = String(html ?? '').trim()
  if (!/<!DOCTYPE\s+html/i.test(doc)) {
    doc = `<!DOCTYPE html>\n${doc}`
  }

  doc = doc.replace(OG_TWITTER_META_RE, '')
  doc = doc.replace(/\s*target\s*=\s*["']_blank["']/gi, '')

  const hasTitle = /<title[^>]*>[^<]*<\/title>/i.test(doc)

  if (/<head[\s>]/i.test(doc)) {
    doc = doc.replace(/<meta\s+charset\s*=\s*[^>]+>/gi, '')
    doc = doc.replace(/<head([^>]*)>/i, (_m, attrs) => {
      const titleTag = hasTitle ? '' : `<title>${t}</title>`
      return `<head${attrs}>${injectedMeta}${titleTag}`
    })
  } else if (/<html[\s>]/i.test(doc)) {
    const titleTag = hasTitle ? '' : `<title>${t}</title>`
    doc = doc.replace(
      /<html([^>]*)>/i,
      `<html$1><head>${injectedMeta}${titleTag}</head>`,
    )
  } else {
    doc = `<!DOCTYPE html><html lang="ko"><head>${injectedMeta}<title>${t}</title></head><body>${doc}</body></html>`
  }

  if (!/<title[^>]*>[^<]*<\/title>/i.test(doc)) {
    doc = doc.replace(/<head([^>]*)>/i, `<head$1><title>${t}</title>`)
  }

  return doc
}

/**
 * @param {import('express').Response} res
 */
export function applyStandaloneMaterialShareHtmlHeaders(res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Content-Security-Policy', MATERIAL_SHARE_STANDALONE_HTML_CSP)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  res.setHeader('Cache-Control', 'no-cache')
  res.removeHeader('Set-Cookie')
}

/**
 * @param {import('express').Request} req
 */
export function isMaterialShareStandaloneDownloadRequest(req) {
  const raw = req.query?.download
  return raw === '1' || raw === 1
}

/**
 * @param {import('express').Response} res
 * @param {string} originalName
 */
export function applyStandaloneMaterialShareHtmlDownloadHeaders(res, originalName) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Content-Security-Policy', MATERIAL_SHARE_STANDALONE_HTML_DOWNLOAD_CSP)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader(
    'Content-Disposition',
    buildMaterialShareContentDisposition('attachment', originalName),
  )
  res.removeHeader('Set-Cookie')
}

/**
 * HTML 단일 파일 공유면 본문 HTML을 직접 응답. 불가/오류면 false (SPA 폴백).
 * @param {import('pg').Pool} pool
 * @param {string} token
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @returns {Promise<boolean>}
 */
export async function tryServeStandaloneMaterialShareHtml(pool, token, req, res) {
  try {
    const resolved = await resolvePublicMaterialShare(pool, token, {
      recordView: true,
      req,
    })
    if (resolved.status !== 'ok') return false
    if (resolved.files.length !== 1) return false
    const only = resolved.files[0]
    if (only.kind !== 'html') return false

    const fileId = Number(only.id)
    if (!Number.isInteger(fileId) || fileId <= 0) return false

    const fileResolved = await resolvePublicMaterialFile(pool, token, fileId)
    if (fileResolved.status !== 'ok' || fileResolved.file.kind !== 'html') return false

    const settings = await loadMaterialShareSettings(pool)
    const buf = await getMaterialShareObjectBuffer(fileResolved.file.storage_key, {
      maxBytes: settings.maxFileBytes,
    })
    const allowDownload = Boolean(resolved.material.allow_download)
    if (isMaterialShareStandaloneDownloadRequest(req) && allowDownload) {
      const originalName = String(fileResolved.file.original_name ?? 'document.html')
      applyStandaloneMaterialShareHtmlDownloadHeaders(res, originalName)
      res.status(200).send(buf)
      return true
    }
    const prepared = prepareMaterialShareHtmlForView(buf.toString('utf8'), {
      linkMode: 'same-document',
    })
    const shareToken = resolved.material.share_token
    const body = buildStandaloneHtmlPage({
      html: prepared.html,
      title: resolved.material.title,
      description: resolved.material.description,
      ogImageUrl: buildMaterialShareOgImageUrlForShare(req, resolved.material, resolved.files),
      pageUrl: buildMaterialSharePageUrl(req, shareToken),
    })
    applyStandaloneMaterialShareHtmlHeaders(res)
    res.status(200).send(body)
    return true
  } catch {
    return false
  }
}