import sanitizeHtml from 'sanitize-html'

const FORBIDDEN_TAGS = new Set([
  'script',
  'noscript',
  'iframe',
  'frame',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'textarea',
  'select',
  'base',
])

const ALLOWED_TAGS = [
  'html',
  'head',
  'body',
  'meta',
  'title',
  'style',
  'link',
  'p',
  'br',
  'div',
  'span',
  'header',
  'nav',
  'main',
  'section',
  'article',
  'aside',
  'footer',
  'figure',
  'figcaption',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'img',
  'picture',
  'source',
  'a',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'small',
  'sup',
  'sub',
  'mark',
  'abbr',
  'address',
  'blockquote',
  'hr',
  'pre',
  'code',
  'details',
  'summary',
  'label',
  'time',
  'button',
  'video',
  'audio',
  'track',
  'svg',
  'g',
  'path',
  'circle',
  'rect',
  'line',
  'polyline',
  'polygon',
  'ellipse',
  'defs',
  'lineargradient',
  'stop',
  'text',
  'use',
].filter((t) => !FORBIDDEN_TAGS.has(t))

const DANGEROUS_URL = /^(?:javascript|vbscript|data:text\/html)/i

const DANGEROUS_STYLE_DECL =
  /expression\s*\(|javascript\s*:|vbscript\s*:|data:text\/html|-moz-binding|behavior\s*:|@import\b/i

const GLOBAL_ATTRS = [
  'class',
  'id',
  'style',
  'title',
  'role',
  'align',
  'width',
  'height',
  'colspan',
  'rowspan',
  'lang',
  'dir',
  'aria-label',
  'aria-labelledby',
  'aria-describedby',
  'aria-hidden',
  'aria-expanded',
  'aria-controls',
  'aria-current',
  'aria-live',
  'aria-atomic',
  'aria-relevant',
  'aria-busy',
  'aria-disabled',
  'aria-selected',
  'aria-checked',
  'aria-pressed',
  'data-testid',
  'data-id',
  'data-name',
  'data-value',
  'data-label',
  'data-target',
  'data-type',
  'data-role',
  'data-section',
  'data-index',
  'data-key',
  'data-src',
  'data-href',
  'data-alt',
  'data-title',
  'data-content',
]

/**
 * @param {string} urlContent
 */
function isUnsafeCssUrlValue(urlContent) {
  const inner = String(urlContent ?? '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
  if (!inner) return false
  if (/^javascript:/i.test(inner)) return true
  if (/^vbscript:/i.test(inner)) return true
  if (/^data:text\/html/i.test(inner)) return true
  if (/^data:/i.test(inner) && !/^data:image\//i.test(inner)) return true
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(inner)
  if (!schemeMatch) return false
  const scheme = schemeMatch[1].toLowerCase()
  if (scheme === 'http' || scheme === 'https') return false
  if (scheme === 'data') return !/^data:image\//i.test(inner)
  return true
}

/**
 * @param {string} declaration
 */
function declarationHasUnsafeUrl(declaration) {
  let unsafe = false
  const decl = String(declaration ?? '')
  decl.replace(/url\s*\(\s*([^)]*)\)/gi, (_m, urlPart) => {
    if (isUnsafeCssUrlValue(urlPart)) unsafe = true
    return _m
  })
  return unsafe
}

/**
 * Sanitize a single inline style attribute value (declaration list).
 * @param {string} raw
 */
export function sanitizeMaterialShareInlineStyle(raw) {
  const input = String(raw ?? '')
  if (!input.trim()) return ''

  const declarations = input.split(';')
  const kept = []
  for (const chunk of declarations) {
    const part = chunk.trim()
    if (!part) continue
    if (DANGEROUS_STYLE_DECL.test(part)) continue
    if (declarationHasUnsafeUrl(part)) continue
    kept.push(part)
  }
  if (kept.length === 0) return ''
  const joined = kept.join(';')
  return input.trimEnd().endsWith(';') ? `${joined};` : joined
}

/**
 * @param {string} raw
 */
function escapeCssForStyleElementRestore(css) {
  return String(css ?? '').replace(/</g, '\\3c ')
}

function stripDangerousCssBlock(raw) {
  let css = String(raw ?? '')
  css = css.replace(/@import\s+(?!['"]?https?:)/gi, '/* blocked */')
  css = css.replace(/@import\s+url\s*\(\s*['"]?(?!https?:)/gi, '/* blocked */')
  css = css.replace(/expression\s*\(/gi, '/* blocked */')
  css = css.replace(/javascript\s*:/gi, '/* blocked */')
  css = css.replace(/url\s*\(\s*['"]?javascript:/gi, 'url(about:blank')
  css = css.replace(/url\s*\(\s*['"]?data:text\/html/gi, 'url(about:blank')
  css = css.replace(/-moz-binding\s*:/gi, '/* blocked */')
  css = css.replace(/behavior\s*:/gi, '/* blocked */')
  return css
}

/**
 * @param {string} url
 */
function isSafeUrl(url) {
  const u = String(url ?? '').trim()
  if (!u) return true
  if (DANGEROUS_URL.test(u)) return false
  if (/^data:text\/html/i.test(u)) return false
  return true
}

/**
 * @param {string} srcset
 */
function sanitizeSrcset(srcset) {
  const parts = String(srcset ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  const kept = []
  for (const part of parts) {
    const m = part.match(/^(\S+)(\s+.+)?$/)
    if (!m) continue
    const url = m[1]
    const descriptor = m[2] ?? ''
    if (!isSafeUrl(url)) continue
    if (/^data:/i.test(url) && !/^data:image\//i.test(url)) continue
    kept.push(`${url}${descriptor}`)
  }
  return kept.join(', ')
}

/**
 * @param {Record<string, string>} attribs
 * @returns {Record<string, string>}
 */
function withSanitizedInlineStyle(attribs) {
  if (attribs.style == null || attribs.style === '') return attribs
  const next = { ...attribs }
  const cleaned = sanitizeMaterialShareInlineStyle(next.style)
  if (cleaned) next.style = cleaned
  else delete next.style
  return next
}

/**
 * @param {unknown} html
 * @param {{ linkMode?: 'blank' | 'same-document' }} [options]
 */
/**
 * @param {string} html
 */
export function stripMaterialShareHtmlScriptsAndHandlers(html) {
  return String(html ?? '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/>/gi, '')
    .replace(/\s(on\w+)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
}

/**
 * @param {string} html
 */
function replaceStyleBlocksWithPlaceholders(html) {
  const styleBlocks = []
  let out = ''
  let i = 0
  const doc = String(html ?? '')
  while (i < doc.length) {
    const openMatch = doc.slice(i).match(/<style\b[^>]*>/i)
    if (!openMatch || openMatch.index == null) {
      out += doc.slice(i)
      break
    }
    const openStart = i + openMatch.index
    out += doc.slice(i, openStart)
    const openTag = openMatch[0]
    const cssStart = openStart + openTag.length
    let cursor = cssStart
    let inSingle = false
    let inDouble = false
    let inComment = false
    let closeStart = -1
    while (cursor < doc.length) {
      if (inComment) {
        if (doc.startsWith('*/', cursor)) {
          inComment = false
          cursor += 2
          continue
        }
        cursor += 1
        continue
      }
      if (!inSingle && !inDouble && doc.startsWith('/*', cursor)) {
        inComment = true
        cursor += 2
        continue
      }
      const ch = doc[cursor]
      if (!inDouble && ch === "'") {
        inSingle = !inSingle
        cursor += 1
        continue
      }
      if (!inSingle && ch === '"') {
        inDouble = !inDouble
        cursor += 1
        continue
      }
      if (!inSingle && !inDouble && /^<\/style\b/i.test(doc.slice(cursor))) {
        closeStart = cursor
        break
      }
      cursor += 1
    }
    if (closeStart < 0) {
      out += doc.slice(openStart)
      break
    }
    const cssText = doc.slice(cssStart, closeStart)
    const index = styleBlocks.length
    styleBlocks.push(stripDangerousCssBlock(cssText))
    out += `<style data-ms-style-idx="${index}"></style>`
    const closeEnd = doc.indexOf('>', closeStart)
    i = closeEnd >= 0 ? closeEnd + 1 : closeStart
  }
  return { html: out, styleBlocks }
}

export function sanitizeMaterialShareHtml(html, options = {}) {
  const linkMode = options.linkMode === 'same-document' ? 'same-document' : 'blank'

  const strippedScripts = stripMaterialShareHtmlScriptsAndHandlers(html)

  const { html: withStylePlaceholders, styleBlocks } = replaceStyleBlocksWithPlaceholders(strippedScripts)

  let cleaned = sanitizeHtml(withStylePlaceholders, {
    parseStyleAttributes: false,
    allowedTags: ALLOWED_TAGS,
    disallowedTagsMode: 'discard',
    allowVulnerableTags: true,
    nonTextTags: ['style', 'textarea'],
    allowedAttributes: {
      '*': GLOBAL_ATTRS,
      html: ['lang', 'dir'],
      body: ['class', 'id', 'style', 'role'],
      a: ['href', 'target', 'rel', 'title', 'hreflang'],
      img: ['src', 'alt', 'title', 'width', 'height', 'style', 'srcset', 'sizes', 'loading', 'decoding'],
      picture: ['class', 'id', 'style'],
      source: ['src', 'srcset', 'sizes', 'type', 'media'],
      video: ['src', 'poster', 'controls', 'width', 'height', 'preload', 'playsinline', 'muted', 'loop'],
      audio: ['src', 'controls', 'preload', 'muted', 'loop'],
      track: ['src', 'kind', 'srclang', 'label', 'default'],
      meta: ['name', 'content', 'charset', 'property'],
      link: ['rel', 'href', 'type', 'media', 'sizes', 'crossorigin'],
      style: ['data-ms-style-idx'],
      button: ['type', 'disabled', 'aria-label', 'title', 'class', 'id', 'style'],
      time: ['datetime'],
      abbr: ['title'],
      th: ['scope', 'headers', 'abbr', 'colspan', 'rowspan', 'width', 'height', 'align'],
      td: ['headers', 'colspan', 'rowspan', 'width', 'height', 'align'],
      col: ['span', 'width'],
      colgroup: ['span', 'width'],
      svg: ['viewBox', 'xmlns', 'width', 'height', 'fill', 'stroke', 'class', 'id', 'style', 'role', 'aria-hidden'],
      g: ['fill', 'stroke', 'class', 'id', 'style', 'transform'],
      path: ['d', 'fill', 'stroke', 'class', 'id', 'style'],
      circle: ['cx', 'cy', 'r', 'fill', 'stroke', 'class', 'id', 'style'],
      rect: ['x', 'y', 'width', 'height', 'rx', 'ry', 'fill', 'stroke', 'class', 'id', 'style'],
      line: ['x1', 'y1', 'x2', 'y2', 'stroke', 'class', 'id', 'style'],
      polyline: ['points', 'fill', 'stroke', 'class', 'id', 'style'],
      polygon: ['points', 'fill', 'stroke', 'class', 'id', 'style'],
      ellipse: ['cx', 'cy', 'rx', 'ry', 'fill', 'stroke', 'class', 'id', 'style'],
      defs: ['class', 'id'],
      lineargradient: ['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits'],
      stop: ['offset', 'stop-color', 'stop-opacity'],
      text: ['x', 'y', 'fill', 'class', 'id', 'style'],
      use: ['href', 'xlink:href', 'x', 'y', 'width', 'height'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'data'],
    allowedSchemesByTag: {
      img: ['http', 'https', 'data'],
      source: ['http', 'https', 'data'],
      a: ['http', 'https', 'mailto'],
      video: ['http', 'https', 'data'],
      audio: ['http', 'https', 'data'],
    },
    parser: {
      lowerCaseTags: true,
      lowerCaseAttributeNames: true,
    },
    exclusiveFilter(frame) {
      const tag = frame.tag
      if (tag === 'meta') {
        const httpEquiv = String(frame.attribs?.['http-equiv'] ?? '').toLowerCase()
        const content = String(frame.attribs?.content ?? '').toLowerCase()
        if (httpEquiv === 'refresh' || /url=/.test(content)) return true
      }
      if (tag === 'link') {
        const rel = String(frame.attribs?.rel ?? '').toLowerCase()
        if (
          rel.includes('import') ||
          rel.includes('modulepreload') ||
          rel.includes('preload') ||
          rel.includes('prefetch')
        ) {
          return true
        }
      }
      if (tag === 'button') {
        const type = String(frame.attribs?.type ?? 'submit').toLowerCase()
        if (type !== 'button') return true
      }
      if (tag === 'use') {
        const href = String(frame.attribs?.href ?? frame.attribs?.['xlink:href'] ?? '').trim()
        if (href && !href.startsWith('#')) return true
      }
      return false
    },
    transformTags: {
      '*': (tagName, attribs) => ({
        tagName,
        attribs: withSanitizedInlineStyle(attribs),
      }),
      a: (_tag, attribs) => {
        const base = withSanitizedInlineStyle(attribs)
        const href = String(base.href ?? '').trim()
        if (!isSafeUrl(href)) {
          return { tagName: 'span', attribs: {} }
        }
        if (linkMode === 'same-document') {
          return {
            tagName: 'a',
            attribs: {
              href: base.href,
              rel: 'nofollow',
            },
          }
        }
        return {
          tagName: 'a',
          attribs: {
            href: base.href,
            target: '_blank',
            rel: 'noopener noreferrer nofollow',
          },
        }
      },
      img: (_tag, attribs) => {
        const base = withSanitizedInlineStyle(attribs)
        const src = String(base.src ?? '').trim()
        if (!isSafeUrl(src)) {
          return { tagName: 'span', attribs: {} }
        }
        const next = { ...base }
        if (next.srcset) {
          next.srcset = sanitizeSrcset(next.srcset)
          if (!next.srcset) delete next.srcset
        }
        return { tagName: 'img', attribs: next }
      },
      source: (_tag, attribs) => {
        const base = withSanitizedInlineStyle(attribs)
        const src = String(base.src ?? '').trim()
        if (src && !isSafeUrl(src)) {
          return { tagName: 'span', attribs: {} }
        }
        const next = { ...base }
        if (next.srcset) {
          next.srcset = sanitizeSrcset(next.srcset)
          if (!next.srcset) delete next.srcset
        }
        return { tagName: 'source', attribs: next }
      },
      button: (_tag, attribs) => {
        const next = { type: 'button' }
        for (const key of ['disabled', 'class', 'id', 'title', 'aria-label']) {
          if (attribs[key] != null && attribs[key] !== '') next[key] = attribs[key]
        }
        if (attribs.style) next.style = sanitizeMaterialShareInlineStyle(attribs.style)
        return { tagName: 'button', attribs: next }
      },
    },
  })

  for (let i = 0; i < styleBlocks.length; i += 1) {
    const re = new RegExp(
      `<style\\s+data-ms-style-idx="${i}"\\s*(?:\\/>|>\\s*</style>)`,
      'i',
    )
    cleaned = cleaned.replace(re, `<style>${escapeCssForStyleElementRestore(styleBlocks[i])}</style>`)
  }

  return cleaned
}