const PROMO_HINT = /(?:할인|이벤트|특가|한정|무료\s*체험|프로모션)/i

const PREMIUM_OR_COVERAGE_RE =
  /(?:보험료|월\s*\d|연\s*\d|\d[\d,]*\s*(?:원|만원)|보장\s*(?:금액|한도)|\d[\d,]*\s*%)/

const ELIGIBILITY_RE =
  /(?:가입\s*(?:조건|나이|연령|가능)|\d{1,2}\s*세\s*(?:이상|이하|부터)|만\s*\d{1,2}\s*세)/

const CLAIM_LIKELIHOOD_RE =
  /(?:보험금\s*(?:지급|수령|청구)\s*(?:가능|확률|될)|지급\s*가능성|청구\s*가능)/

/**
 * AI가 작성한 광고·수신거부 줄 제거 (발송 시 시스템이 조합)
 * @param {string} body
 */
export function stripAiAdvertisementLines(body) {
  const lines = String(body ?? '')
    .split('\n')
    .filter((line) => {
      const t = line.trim()
      if (!t) {
        return true
      }
      if (/^\(광고\)/.test(t)) {
        return false
      }
      if (/^무료\s*거부/i.test(t) || /^무료\s*수신\s*거부/i.test(t)) {
        return false
      }
      if (/^080\d{7,}/.test(t.replace(/\s/g, ''))) {
        return false
      }
      return true
    })
  return lines.join('\n').trim()
}

/**
 * @param {string} body
 * @param {Array<{ insurer?: string; product?: string; topic?: string; summary?: string; customerUsableInfo?: string; normalizedText?: string }>} refs
 */
export function buildReferenceCorpusForValidation(refs) {
  const parts = []
  for (const ref of refs ?? []) {
    parts.push(String(ref.insurer ?? ''))
    parts.push(String(ref.product ?? ''))
    parts.push(String(ref.topic ?? ''))
    parts.push(String(ref.summary ?? ''))
    parts.push(String(ref.customerUsableInfo ?? ''))
    parts.push(String(ref.normalizedText ?? ''))
  }
  return parts.join('\n')
}

/**
 * @param {string} body
 * @param {string} corpus
 */
function bodyMentionsReferenceProduct(body, corpus) {
  const products = [...String(corpus).matchAll(/([가-힣A-Za-z0-9]{2,20})\s*보험/g)].map((m) => m[1])
  const unique = [...new Set(products)].slice(0, 30)
  for (const token of unique) {
    if (token.length >= 2 && body.includes(token)) {
      return true
    }
  }
  return /[가-힣]{2,8}화재|[가-힣]{2,8}손해|[가-힣]{2,8}생명/.test(body)
}

/**
 * @param {string} body
 * @param {string} corpus
 */
function bodyHasUncitedMoneyAmount(body, corpus) {
  const moneyRe = /(?:\d[\d,]*\s*(?:원|만원|%))/g
  const hits = body.match(moneyRe) ?? []
  if (!hits.length) {
    return false
  }
  const corpusNorm = String(corpus).replace(/\s/g, '')
  return hits.some((h) => !corpusNorm.includes(String(h).replace(/\s/g, '')))
}

/**
 * @param {string} cleaned
 * @param {string} corpus
 * @param {Array<unknown>} refs
 * @returns {{ category: 'general' | 'product_guidance'; reasons: string[] }}
 */
export function classifyAiRecurringMessageCompliance(cleaned, refs = []) {
  const corpus = buildReferenceCorpusForValidation(refs)
  const reasons = []

  if (/(?:보험료|환급률|특약|보장|가입\s*한도|판매|상품).{0,20}(?:인상|상승|하락|축소|제한|종료|마감|변경|개정)|(?:인상|상승|하락|축소|제한|종료|마감|변경|개정).{0,20}(?:보험료|환급률|특약|보장|가입\s*한도|판매|상품)/.test(cleaned)) {
    reasons.push('insurance_terms_change_review')
  }
  if (PROMO_HINT.test(cleaned)) {
    reasons.push('promotional_language')
  }
  if (PREMIUM_OR_COVERAGE_RE.test(cleaned)) {
    reasons.push('premium_or_coverage_amount')
  }
  if (ELIGIBILITY_RE.test(cleaned)) {
    reasons.push('eligibility_condition')
  }
  if (CLAIM_LIKELIHOOD_RE.test(cleaned)) {
    reasons.push('claim_payment_likelihood')
  }
  if (refs.length > 0 && bodyMentionsReferenceProduct(cleaned, corpus)) {
    reasons.push('specific_insurer_product')
  } else if (refs.length > 0 && bodyHasUncitedMoneyAmount(cleaned, corpus)) {
    reasons.push('specific_premium_or_amount')
  }

  const productGuidanceReasons = new Set([
    'specific_insurer_product',
    'specific_premium_or_amount',
    'premium_or_coverage_amount',
    'eligibility_condition',
    'claim_payment_likelihood',
    'promotional_language',
  ])
  const isProductGuidance = reasons.some((r) => productGuidanceReasons.has(r))

  return {
    category: isProductGuidance ? 'product_guidance' : 'general',
    reasons,
  }
}

/**
 * @param {string} body
 * @param {Array<{ insurer?: string; product?: string; topic?: string; summary?: string; customerUsableInfo?: string; normalizedText?: string }>} refs
 */
export function assessGeneratedMessageCompliance(body, refs = []) {
  const cleaned = stripAiAdvertisementLines(body)
  const classified = classifyAiRecurringMessageCompliance(cleaned, refs)
  const requiresReview = classified.category === 'product_guidance'

  return {
    requiresReview,
    reviewReason: classified.reasons.length ? classified.reasons.join(',') : null,
    complianceCategory: classified.category,
    isPromotional: classified.category === 'product_guidance' || PROMO_HINT.test(cleaned),
    body: cleaned,
  }
}

export { PROMO_HINT }