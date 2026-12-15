import sanitizeHtml from 'sanitize-html'

const FORBIDDEN_TAGS = [
  'script',
  'noscript',
  'iframe',
  'frame',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'base',
]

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
  'ul',
  'ol',
  'li',
  'img',
  'a',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'blockquote',
  'hr',
  'pre',
  'code',
]

const DANGEROUS_URL = /^(?:javascript|vbscript|data:text\/html)/i

/**
 * @param {unknown} html
 */
export function sanitizeMaterialShareHtml(html) {
  return sanitizeHtml(String(html ?? ''), {
    allowedTags: ALLOWED_TAGS.filter((t) => !FORBIDDEN_TAGS.includes(t)),
    disallowedTagsMode: 'discard',
    allowedAttributes: {
      '*': ['class', 'id', 'style', 'align', 'width', 'height', 'colspan', 'rowspan'],
      a: ['href', 'target', 'rel', 'title'],
      img: ['src', 'alt', 'title', 'width', 'height', 'style'],
      meta: ['name', 'content', 'charset'],
      link: ['rel', 'href', 'type'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'data'],
    allowedSchemesByTag: {
      img: ['http', 'https', 'data'],
      a: ['http', 'https', 'mailto'],
    },
    allowVulnerableTags: true,
    exclusiveFilter(frame) {
      const tag = frame.tag
      if (tag === 'meta') {
        const httpEquiv = String(frame.attribs?.['http-equiv'] ?? '').toLowerCase()
        const content = String(frame.attribs?.content ?? '').toLowerCase()
        if (httpEquiv === 'refresh' || /url=/.test(content)) return true
      }
      if (tag === 'link') {
        const rel = String(frame.attribs?.rel ?? '').toLowerCase()
        if (rel === 'import' || rel === 'preload' || rel === 'prefetch') return true
      }
      return false
    },
    transformTags: {
      a: (_tag, attribs) => {
        const href = String(attribs.href ?? '').trim()
        if (DANGEROUS_URL.test(href) || /^data:text\/html/i.test(href)) {
          return { tagName: 'span', attribs: {} }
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
        if (DANGEROUS_URL.test(src)) {
          return { tagName: 'span', attribs: {} }
        }
        return { tagName: 'img', attribs }
      },
    },
    parser: {
      lowerCaseTags: true,
    },
  })
}

export const MATERIAL_SHARE_HTML_CSP =
  "sandbox; default-src 'none'; img-src data: https:; media-src data: https:; style-src 'unsafe-inline' https:; font-src data: https:; script-src 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"