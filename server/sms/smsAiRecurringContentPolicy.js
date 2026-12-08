/**
 * AI 생성 문자 본문 정제·금지 표현·형식 검증.
 */

import { buildSmsTemplateVariableMap } from './smsMessageUtils.js'

const ALLOWED_TEMPLATE_TOKENS = new Set(Object.keys(buildSmsTemplateVariableMap({})))

const FORBIDDEN_PATTERNS = [
  /보장합니다/,
  /지급\s*보장/,
  /가입\s*(가능|하실)/,
  /반드시\s*가입/,
  /100%\s*지급/,
  /진단\s*받으셨/,
  /치료\s*효과/,
  /공포/,
  /당장\s*가입/,
]

export function stripMarkdownAndPreamble(raw) {
  let text = String(raw ?? '').trim()
  text = text.replace(/^```[\s\S]*?```/gm, '').trim()
  text = text.replace(/^\s*#+\s*/gm, '')
  const lines = text.split('\n').map((l) => l.trim())
  const filtered = lines.filter((line) => {
    if (!line) {
      return true
    }
    if (/^(제목|설명|참고|note)\s*[:：]/i.test(line)) {
      return false
    }
    return true
  })
  return filtered.join('\n').trim()
}

export function findForbiddenContentViolations(text) {
  const body = String(text ?? '')
  const hits = []
  for (const re of FORBIDDEN_PATTERNS) {
    if (re.test(body)) {
      hits.push(re.source)
    }
  }
  return hits
}

/**
 * @param {string} text
 */
function findDisallowedContactPatterns(text) {
  const body = String(text ?? '')
  const violations = []
  if (/\d{6}-\d{7}/.test(body)) {
    violations.push('resident_id_pattern')
  }
  if (/\b01[016789]-?\d{3,4}-?\d{4}\b/.test(body)) {
    violations.push('phone_pattern')
  }
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(body)) {
    violations.push('email_pattern')
  }
  return violations
}

/**
 * @param {string} text
 */
function findInvalidTemplateTokens(text) {
  const used = [...String(text ?? '').matchAll(/\{([^}]+)\}/g)].map((m) => m[1])
  return used.filter((token) => !ALLOWED_TEMPLATE_TOKENS.has(token))
}

/**
 * @param {string} text
 * @param {string} referenceCorpus
 */
function findUncitedFinancialAmounts(text, referenceCorpus) {
  const body = String(text ?? '')
  const corpus = String(referenceCorpus ?? '').replace(/\s/g, '')
  const hits = body.match(/(?:\d[\d,]*\s*(?:원|만원|%))/g) ?? []
  const uncited = hits.filter((h) => !corpus.includes(String(h).replace(/\s/g, '')))
  return uncited
}

/**
 * @param {string} text
 * @param {string} referenceCorpus
 */
function findUncitedProductTokens(text, referenceCorpus) {
  const body = String(text ?? '')
  const corpusLower = String(referenceCorpus ?? '').toLowerCase()
  const productLike = [...body.matchAll(/([가-힣A-Za-z]{2,12})\s*보험/g)].map((m) => m[0])
  const uncited = productLike.filter((phrase) => !corpusLower.includes(String(phrase).toLowerCase()))
  return [...new Set(uncited)]
}

/**
 * @param {string} text
 * @param {'short' | 'normal' | 'long'} lengthPref
 * @param {{ referenceCorpus?: string }} [options]
 */
export function validateGeneratedSmsBody(text, lengthPref = 'normal', options = {}) {
  const cleaned = stripMarkdownAndPreamble(text)
  if (!cleaned) {
    return { ok: false, code: 'empty_body', message: '생성된 문자가 비어 있습니다.', body: '' }
  }
  const forbidden = findForbiddenContentViolations(cleaned)
  if (forbidden.length) {
    return { ok: false, code: 'forbidden_phrase', message: '금지 표현이 포함되어 있습니다.', body: cleaned, forbidden }
  }
  const invalidTokens = findInvalidTemplateTokens(cleaned)
  if (invalidTokens.length) {
    return {
      ok: false,
      code: 'invalid_template_token',
      message: '허용되지 않는 치환 토큰이 포함되어 있습니다.',
      body: cleaned,
      invalidTokens,
    }
  }
  const contactViolations = findDisallowedContactPatterns(cleaned)
  if (contactViolations.length) {
    return {
      ok: false,
      code: 'contact_in_body',
      message: '연락처·이메일 등은 시스템 변수만 사용할 수 있습니다.',
      body: cleaned,
      contactViolations,
    }
  }

  const referenceCorpus = String(options.referenceCorpus ?? '')
  const uncitedAmounts = findUncitedFinancialAmounts(cleaned, referenceCorpus)
  if (uncitedAmounts.length) {
    return {
      ok: false,
      code: 'uncited_amount',
      message: '참고자료에 없는 금액·비율 표현은 사용할 수 없습니다.',
      body: cleaned,
      uncitedAmounts,
    }
  }
  if (referenceCorpus) {
    const uncitedProducts = findUncitedProductTokens(cleaned, referenceCorpus)
    if (uncitedProducts.length) {
      return {
        ok: false,
        code: 'uncited_product',
        message: '참고자료에 없는 상품명은 사용할 수 없습니다.',
        body: cleaned,
        uncitedProducts,
      }
    }
  } else {
    const productMentions = findUncitedProductTokens(cleaned, '')
    if (productMentions.length) {
      return {
        ok: false,
        code: 'product_without_reference',
        message: '참고자료 없이 특정 상품명을 넣을 수 없습니다.',
        body: cleaned,
        uncitedProducts: productMentions,
      }
    }
    const amountsWithoutRef = findUncitedFinancialAmounts(cleaned, '')
    if (amountsWithoutRef.length) {
      return {
        ok: false,
        code: 'amount_without_reference',
        message: '참고자료 없이 금액·비율을 넣을 수 없습니다.',
        body: cleaned,
        uncitedAmounts: amountsWithoutRef,
      }
    }
  }

  const maxChars =
    lengthPref === 'short' ? 280 : lengthPref === 'long' ? 900 : 480
  if (cleaned.length > maxChars) {
    return { ok: false, code: 'too_long', message: '허용 길이를 초과했습니다.', body: cleaned }
  }
  return { ok: true, body: cleaned }
}

/** 프롬프트·로그에 고객 PII 가 섞이지 않았는지 검사 */
export function assertNoCustomerPiiInAiPayload(payload) {
  const s = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {})
  const violations = []
  if (/\d{6}-\d{7}/.test(s)) {
    violations.push('resident_id_pattern')
  }
  if (/\b01[016789]-?\d{3,4}-?\d{4}\b/.test(s)) {
    violations.push('phone_pattern')
  }
  return { ok: violations.length === 0, violations }
}