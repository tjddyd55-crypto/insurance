/**
 * AI 생성 문자 본문 정제·금지 표현·형식 검증.
 */

import { buildSmsTemplateVariableMap } from './smsMessageUtils.js'

const ALLOWED_TEMPLATE_TOKENS = new Set(Object.keys(buildSmsTemplateVariableMap({})))

const GENERIC_INSURANCE_CATEGORY_TERMS = [
  '암보험',
  '실손보험',
  '실비보험',
  '자동차보험',
  '운전자보험',
  '간병보험',
  '치매보험',
  '어린이보험',
  '태아보험',
  '종신보험',
  '정기보험',
  '연금보험',
  '저축보험',
  '건강보험',
  '화재보험',
  '여행자보험',
  '상해보험',
  '질병보험',
  '보험 만기',
  '상령일',
]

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

const INSURER_NAME_PATTERNS = [
  /[가-힣A-Za-z0-9]{2,20}(?:생명|화재|손해보험|손보|라이프|해상|손해)/g,
  /(?:삼성|현대|KB|DB|메리츠|흥국|한화|롯데|AIG|MG|NH|동양|푸본|하나|교보|미래에셋|농협|신한)/g,
]

const BRANDED_PRODUCT_PATTERNS = [
  /\(무\)[가-힣A-Za-z0-9]+보험/g,
  /무배당\s+[가-힣A-Za-z0-9\s]{2,24}보험/g,
  /["'「][^"'」]{2,30}보험["'」]/g,
]

function normalizeTerm(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase()
}

/**
 * @param {string[]} ruleKeywords
 */
function buildAllowedInsuranceTerms(ruleKeywords) {
  const allowed = new Set(GENERIC_INSURANCE_CATEGORY_TERMS.map(normalizeTerm))
  for (const keyword of ruleKeywords ?? []) {
    const trimmed = String(keyword ?? '').trim()
    if (!trimmed) {
      continue
    }
    allowed.add(normalizeTerm(trimmed))
    if (trimmed.includes('보험')) {
      allowed.add(normalizeTerm(trimmed))
    }
  }
  return allowed
}

function corpusContainsPhrase(corpusLower, phrase) {
  const normalized = normalizeTerm(phrase)
  if (!normalized) {
    return true
  }
  return corpusLower.includes(normalized)
}

/**
 * @param {string} text
 * @param {string} referenceCorpus
 * @param {Set<string>} allowedTerms
 */
function findBlockedInsuranceMentions(text, referenceCorpus, allowedTerms) {
  const body = String(text ?? '')
  const corpusLower = normalizeTerm(referenceCorpus)
  const violations = []

  for (const re of BRANDED_PRODUCT_PATTERNS) {
    for (const match of body.matchAll(re)) {
      const phrase = String(match[0] ?? '').trim()
      if (!phrase || corpusContainsPhrase(corpusLower, phrase)) {
        continue
      }
      violations.push(phrase)
    }
  }

  for (const re of INSURER_NAME_PATTERNS) {
    for (const match of body.matchAll(re)) {
      const phrase = String(match[0] ?? '').trim()
      if (!phrase || corpusContainsPhrase(corpusLower, phrase)) {
        continue
      }
      violations.push(phrase)
    }
  }

  const categoryLike = [...body.matchAll(/([가-힣A-Za-z0-9\s]{2,16}보험|보험\s*만기|상령일)/g)].map((m) =>
    String(m[0] ?? '').trim(),
  )
  for (const phrase of categoryLike) {
    const normalized = normalizeTerm(phrase)
    if (!normalized || allowedTerms.has(normalized) || corpusContainsPhrase(corpusLower, phrase)) {
      continue
    }
    if (INSURER_NAME_PATTERNS.some((re) => re.test(phrase))) {
      violations.push(phrase)
    }
  }

  return [...new Set(violations)]
}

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
 * @param {'short' | 'normal' | 'long'} lengthPref
 * @param {{ referenceCorpus?: string; ruleKeywords?: string[] }} [options]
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
  const allowedTerms = buildAllowedInsuranceTerms(options.ruleKeywords ?? [])
  const uncitedAmounts = findUncitedFinancialAmounts(cleaned, referenceCorpus)
  if (uncitedAmounts.length) {
    return {
      ok: false,
      code: referenceCorpus ? 'uncited_amount' : 'amount_without_reference',
      message: referenceCorpus
        ? '참고자료에 없는 금액·비율 표현은 사용할 수 없습니다.'
        : '참고자료 없이 금액·비율을 넣을 수 없습니다.',
      body: cleaned,
      uncitedAmounts,
    }
  }

  const blockedMentions = findBlockedInsuranceMentions(cleaned, referenceCorpus, allowedTerms)
  if (blockedMentions.length) {
    return {
      ok: false,
      code: referenceCorpus ? 'uncited_product' : 'product_without_reference',
      message: referenceCorpus
        ? '참고자료에 없는 상품명·보험사명은 사용할 수 없습니다.'
        : '참고자료 없이 특정 상품명·보험사명을 넣을 수 없습니다.',
      body: cleaned,
      uncitedProducts: blockedMentions,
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