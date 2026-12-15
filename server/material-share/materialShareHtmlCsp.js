import { createHash } from 'node:crypto'

import { MATERIAL_SHARE_HTML_FIT_SCRIPT } from './materialShareHtmlFitScript.js'

/** SHA-256 (base64) of {@link MATERIAL_SHARE_HTML_FIT_SCRIPT} for CSP script-src. */
export const MATERIAL_SHARE_HTML_FIT_SCRIPT_SHA256 = createHash('sha256')
  .update(MATERIAL_SHARE_HTML_FIT_SCRIPT, 'utf8')
  .digest('base64')

const CSP_SHARED_DIRECTIVES =
  "default-src 'none'; img-src data: https:; media-src data: https:; style-src 'unsafe-inline' https:; font-src data: https:; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'"

function scriptSrcWithFitHash() {
  return `script-src 'sha256-${MATERIAL_SHARE_HTML_FIT_SCRIPT_SHA256}'`
}

/** Sanitized HTML view in multi-file public iframe (frame-ancestors self). */
export function buildMaterialShareHtmlViewCsp({ frameAncestors = "'self'" } = {}) {
  return `sandbox allow-scripts; ${CSP_SHARED_DIRECTIVES}; ${scriptSrcWithFitHash()}; frame-ancestors ${frameAncestors}`
}

export const MATERIAL_SHARE_HTML_CSP = buildMaterialShareHtmlViewCsp({ frameAncestors: "'self'" })

/** Single-file public page at GET /m/:token (no embedding). */
export const MATERIAL_SHARE_STANDALONE_HTML_CSP = buildMaterialShareHtmlViewCsp({
  frameAncestors: "'none'",
})

/** Original download (?download=1) — no scripts. */
export const MATERIAL_SHARE_STANDALONE_HTML_DOWNLOAD_CSP =
  `sandbox; ${CSP_SHARED_DIRECTIVES}; script-src 'none'; frame-ancestors 'none'`