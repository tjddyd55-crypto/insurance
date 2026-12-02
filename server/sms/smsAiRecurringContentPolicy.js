/**
 * AI 생성 문자 본문 정제·금지 표현·형식 검증.
 */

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
 * @param {'short' | 'normal' | 'long'} lengthPref
 */
export function validateGeneratedSmsBody(text, lengthPref = 'normal') {
  const cleaned = stripMarkdownAndPreamble(text)
  if (!cleaned) {
    return { ok: false, code: 'empty_body', message: '생성된 문자가 비어 있습니다.', body: '' }
  }
  const forbidden = findForbiddenContentViolations(cleaned)
  if (forbidden.length) {
    return { ok: false, code: 'forbidden_phrase', message: '금지 표현이 포함되어 있습니다.', body: cleaned, forbidden }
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