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
 * @param {string} raw
 */
function stripDangerousCss(raw) {
  let css = String(raw ?? '')
  css = css.replace(/@import\s+(?!['"]?https?:)/gi, '/* blocked */')
  css = css.replace(/@import\s+url\s*\(\s*['"]?(?!https?:)/gi, '/* blocked */')
  css = css.replace(/expression\s*\(/gi, '/* blocked */')
  css = css.replace(/javascript\s*:/gi, '/* blocked */')
  css = css.replace(/url\s*\(\s*['"]?javascript:/gi, 'url(about:blank')
  css = css.replace(/url\s*\(\s*['"]?data:text\/html/gi, 'url(about:blank')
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
 * @param {unknown} html
 * @param {{ linkMode?: 'blank' | 'same-document' }} [options]
 */
export function sanitizeMaterialShareHtml(html, options = {}) {
  const linkMode = options.linkMode === 'same-document' ? 'same-document' : 'blank'

  const styleBlocks = []
  const withStylePlaceholders = String(html ?? '').replace(
    /<style\b[^>]*>([\s\S]*?)<\/style>/gi,
    (_match, cssText) => {
      const index = styleBlocks.length
      styleBlocks.push(stripDangerousCss(cssText))
      return `<style data-ms-style-idx="${index}"></style>`
    },
  )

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
    allowedStyles: {
      '*': {
        color: [/^./],
        'background-color': [/^./],
        background: [/^./],
        'background-image': [/^./],
        border: [/^./],
        'border-radius': [/^./],
        margin: [/^./],
        padding: [/^./],
        display: [/^./],
        width: [/^./],
        height: [/^./],
        'max-width': [/^./],
        'min-width': [/^./],
        'max-height': [/^./],
        'min-height': [/^./],
        'font-size': [/^./],
        'font-weight': [/^./],
        'font-family': [/^./],
        'line-height': [/^./],
        'text-align': [/^./],
        'flex-direction': [/^./],
        'flex-wrap': [/^./],
        'justify-content': [/^./],
        'align-items': [/^./],
        flex: [/^./],
        gap: [/^./],
        grid: [/^./],
        'grid-template-columns': [/^./],
        'grid-column': [/^./],
        position: [/^./],
        top: [/^./],
        left: [/^./],
        right: [/^./],
        bottom: [/^./],
        overflow: [/^./],
        'box-sizing': [/^./],
        opacity: [/^./],
        transform: [/^./],
        transition: [/^./],
        'object-fit': [/^./],
        'vertical-align': [/^./],
        'white-space': [/^./],
        'word-break': [/^./],
        'list-style': [/^./],
        'text-decoration': [/^./],
        'box-shadow': [/^./],
        'z-index': [/^./],
        order: [/^./],
        visibility: [/^./],
        clip: [/^./],
      },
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
      a: (_tag, attribs) => {
        const href = String(attribs.href ?? '').trim()
        if (!isSafeUrl(href)) {
          return { tagName: 'span', attribs: {} }
        }
        if (linkMode === 'same-document') {
          return {
            tagName: 'a',
            attribs: {
              href: attribs.href,
              rel: 'nofollow',
            },
          }
        }
        return {
          tagName: 'a',
          attribs: {
            href: attribs.href,
            target: '_blank',
            rel: 'noopener noreferrer nofollow',
          },
        }
      },
      img: (_tag, attribs) => {
        const src = String(attribs.src ?? '').trim()
        if (!isSafeUrl(src)) {
          return { tagName: 'span', attribs: {} }
        }
        const next = { ...attribs }
        if (next.srcset) {
          next.srcset = sanitizeSrcset(next.srcset)
          if (!next.srcset) delete next.srcset
        }
        return { tagName: 'img', attribs: next }
      },
      source: (_tag, attribs) => {
        const src = String(attribs.src ?? '').trim()
        if (src && !isSafeUrl(src)) {
          return { tagName: 'span', attribs: {} }
        }
        const next = { ...attribs }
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
        if (attribs.style) next.style = stripDangerousCss(attribs.style)
        return { tagName: 'button', attribs: next }
      },
    },
  })

  for (let i = 0; i < styleBlocks.length; i += 1) {
    const re = new RegExp(
      `<style\\s+data-ms-style-idx="${i}"\\s*(?:\\/>|>\\s*</style>)`,
      'i',
    )
    cleaned = cleaned.replace(re, `<style>${styleBlocks[i]}</style>`)
  }

  return cleaned.replace(/\sstyle=(["'])([^"']*)\1/gi, (_m, q, styleVal) => {
    return ` style=${q}${stripDangerousCss(styleVal)}${q}`
  })
}

/** iframe 공개 HTML 라우트용 CSP */
export const MATERIAL_SHARE_HTML_CSP =
  "sandbox; default-src 'none'; img-src data: https:; media-src data: https:; style-src 'unsafe-inline' https:; font-src data: https:; script-src 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"