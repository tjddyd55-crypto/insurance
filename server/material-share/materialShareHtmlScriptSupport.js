const VIEWPORT_FIT_MAX_LEN = 2000

const FORBIDDEN_IN_VIEWPORT_FIT =
  /\b(fetch\s*\(|XMLHttpRequest|WebSocket|document\.write|\.innerHTML|\.outerHTML|\blocation\b|\bcookie\b|localStorage|sessionStorage|\beval\s*\(|\bnew\s+Function\s*\(|import\s*\(|require\s*\()/i

const WIDTH_FIT_SIGNAL =
  /(?:style\s*\.\s*zoom|zoom\s*[:=]|transform\s*:\s*scale|transform\s*:\s*scaleX|clientWidth|innerWidth|offsetWidth|documentElement\.clientWidth|screen\.width|visualViewport\.width)/i

const STYLE_MUTATION_SIGNAL =
  /(?:\.style\s*\.\s*(?:zoom|transform|width|transformOrigin)\s*=|\.style\s*\.\s*setProperty\s*\(\s*['"](?:zoom|transform|width|transform-origin)['"])/i

const DISALLOWED_VIEWPORT_FIT_TOKENS =
  /\b(innerText|outerText|textContent|createElement|appendChild|removeChild|insertBefore|replaceChild|setTimeout|setInterval|requestAnimationFrame|open\s*\(|alert\s*\(|confirm\s*\()/i

const ALLOWED_ADD_EVENT_LISTENER =
  /^addEventListener\s*\(\s*['"](resize|orientationchange|load|DOMContentLoaded)['"]/i

const SCRIPT_TAG_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
const SCRIPT_SRC_RE = /\bsrc\s*=\s*["']([^"']+)["']/i
const ON_ATTR_RE = /\s(on\w+)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi

/**
 * @param {string} scriptBody
 */
function stripJsCommentsAndWhitespace(scriptBody) {
  let src = String(scriptBody ?? '')
  src = src.replace(/\/\*[\s\S]*?\*\//g, '')
  src = src.replace(/(^|[^:\\])\/\/.*$/gm, '$1')
  src = src.replace(/\s+/g, ' ')
  return src.trim()
}

/**
 * @param {string} compact
 */
function stripStringLiterals(compact) {
  return compact
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
}

/**
 * @param {string} compact
 */
function validateViewportFitGrammar(compact) {
  if (!STYLE_MUTATION_SIGNAL.test(compact)) return false
  if (DISALLOWED_VIEWPORT_FIT_TOKENS.test(compact)) return false

  const listeners = compact.match(/addEventListener\s*\([^)]*\)/gi) ?? []
  for (const call of listeners) {
    if (!ALLOWED_ADD_EVENT_LISTENER.test(call)) return false
  }

  const declaredFns = new Set()
  const fnDeclRe = /function\s+([a-zA-Z_$][\w$]*)\s*\(/g
  let fnMatch
  while ((fnMatch = fnDeclRe.exec(compact)) !== null) {
    declaredFns.add(fnMatch[1])
  }

  const callMatches = stripStringLiterals(compact).match(/\b([a-zA-Z_$][\w$]*)\s*\(/g) ?? []
  const allowedCallRoots = new Set([
    'function',
    'addEventListener',
    'parseFloat',
    'parseInt',
    'isNaN',
    'Math',
    'String',
    'Number',
    'toFixed',
    'toPrecision',
    'setProperty',
    'getComputedStyle',
    'getBoundingClientRect',
    'querySelector',
    'querySelectorAll',
    'getElementById',
    'getElementsByClassName',
    'getElementsByTagName',
    'round',
    'min',
    'max',
    'abs',
    'floor',
    'ceil',
    'pow',
    'sqrt',
  ])
  for (const m of callMatches) {
    const name = m.replace(/\s*\($/, '')
    if (allowedCallRoots.has(name) || declaredFns.has(name)) continue
    if (name === 'if' || name === 'for' || name === 'while') continue
    return false
  }

  return true
}

/**
 * @param {string} scriptBody
 */
export function isViewportFitOnlyScript(scriptBody) {
  const body = String(scriptBody ?? '').trim()
  if (!body || body.length >= VIEWPORT_FIT_MAX_LEN) return false
  if (FORBIDDEN_IN_VIEWPORT_FIT.test(body)) return false
  if (!WIDTH_FIT_SIGNAL.test(body)) return false

  const compact = stripJsCommentsAndWhitespace(body)
  if (!compact) return false
  return validateViewportFitGrammar(compact)
}

/**
 * @param {string} rawHtml
 * @returns {'none' | 'viewport-fit' | 'limited'}
 */
export function analyzeMaterialShareHtmlScriptSupport(rawHtml) {
  const html = String(rawHtml ?? '')
  let hasAnyScript = false
  let allViewportFit = true
  let m

  SCRIPT_TAG_RE.lastIndex = 0
  while ((m = SCRIPT_TAG_RE.exec(html)) !== null) {
    hasAnyScript = true
    const attrs = m[1] ?? ''
    if (SCRIPT_SRC_RE.test(attrs)) {
      return 'limited'
    }
    const body = m[2] ?? ''
    if (!isViewportFitOnlyScript(body)) {
      allViewportFit = false
    }
  }

  ON_ATTR_RE.lastIndex = 0
  if (ON_ATTR_RE.test(html)) {
    return 'limited'
  }

  if (!hasAnyScript) return 'none'
  if (allViewportFit) return 'viewport-fit'
  return 'limited'
}

export const MATERIAL_SHARE_HTML_SUPPORT_NOTICE_HTML = `<div id="onefc-ms-support-notice" class="onefc-ms-support-notice" role="status">
<p class="onefc-ms-support-notice__text">이 자료의 일부 동적 기능은 보안 정책상 실행되지 않습니다. 화면 표시는 ONE FC가 자동으로 맞춥니다.</p>
<button type="button" class="onefc-ms-support-notice__close" data-onefc-notice-close="1" aria-label="닫기">×</button>
</div>
<style>
.onefc-ms-support-notice{position:fixed;left:0;right:0;bottom:0;z-index:2147483646;display:flex;align-items:center;gap:12px;padding:10px 14px;background:#f8fafc;border-top:1px solid #e2e8f0;color:#334155;font:14px/1.4 system-ui,-apple-system,sans-serif;box-sizing:border-box;}
.onefc-ms-support-notice__text{margin:0;flex:1;}
.onefc-ms-support-notice__close{flex-shrink:0;border:1px solid #cbd5e1;background:#fff;border-radius:6px;width:32px;height:32px;font-size:20px;line-height:1;cursor:pointer;color:#475569;padding:0;}
.onefc-ms-support-notice__close:hover{background:#f1f5f9;}
</style>`