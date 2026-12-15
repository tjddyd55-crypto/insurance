import { MATERIAL_SHARE_HTML_FIT_SCRIPT } from './materialShareHtmlFitScript.js'
import { sanitizeMaterialShareHtml } from './materialShareHtmlSanitizer.js'
import {
  MATERIAL_SHARE_HTML_SUPPORT_NOTICE_HTML,
  analyzeMaterialShareHtmlScriptSupport,
} from './materialShareHtmlScriptSupport.js'

const FIT_SCRIPT_TAG = `<script>${MATERIAL_SHARE_HTML_FIT_SCRIPT}</script>`

/**
 * @param {string} html
 * @param {string} fragment
 */
function injectBeforeBodyClose(html, fragment) {
  const doc = String(html ?? '')
  if (/<\/body>/i.test(doc)) {
    return doc.replace(/<\/body>/i, `${fragment}</body>`)
  }
  if (/<\/html>/i.test(doc)) {
    return doc.replace(/<\/html>/i, `${fragment}</html>`)
  }
  return `${doc}${fragment}`
}

/**
 * @param {string} sanitizedHtml
 */
function assertSanitizedHasNoScriptElements(sanitizedHtml) {
  const withoutStyleBlocks = String(sanitizedHtml ?? '').replace(
    /<style\b[^>]*>[\s\S]*?<\/style>/gi,
    '',
  )
  const prior = withoutStyleBlocks.match(/<script\b/gi)
  if (prior && prior.length > 0) {
    throw new Error(`sanitized HTML must not contain script elements, found ${prior.length}`)
  }
}

/**
 * @param {string} sanitizedHtml
 * @param {{ injectSupportNotice?: boolean }} [opts]
 */
export function injectMaterialShareHtmlPlatformAssets(sanitizedHtml, opts = {}) {
  let doc = String(sanitizedHtml ?? '')
  assertSanitizedHasNoScriptElements(doc)
  if (opts.injectSupportNotice) {
    doc = injectBeforeBodyClose(doc, MATERIAL_SHARE_HTML_SUPPORT_NOTICE_HTML)
  }
  doc = injectBeforeBodyClose(doc, FIT_SCRIPT_TAG)
  return doc
}

/**
 * @param {string} rawHtml
 * @param {{ linkMode?: 'blank' | 'same-document' }} [sanitizeOptions]
 */
export function prepareMaterialShareHtmlForView(rawHtml, sanitizeOptions = {}) {
  const raw = String(rawHtml ?? '')
  const htmlScriptSupport = analyzeMaterialShareHtmlScriptSupport(raw)
  const sanitized = sanitizeMaterialShareHtml(raw, sanitizeOptions)
  const html = injectMaterialShareHtmlPlatformAssets(sanitized, {
    injectSupportNotice: htmlScriptSupport === 'limited',
  })
  return { html, htmlScriptSupport }
}