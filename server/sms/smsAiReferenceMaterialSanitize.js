import crypto from 'node:crypto'
import { normalizeSmsTextForSimilarity } from './smsAiRecurringTextSimilarity.js'

const PII_PATTERNS = [
  [/\d{6}-\d{7}/g, '[주민번호]'],
  [/\b01[016789]-?\d{3,4}-?\d{4}\b/g, '[연락처]'],
  [/\d{2,4}-\d{3,4}-\d{4}/g, '[전화]'],
  [/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[이메일]'],
  [/\d{3}-\d{2,6}-\d{2,8}/g, '[계좌]'],
  [/[가-힣]{2,4}(?:\s[가-힣]{1,3})?(?=\s*(?:님|고객|성함))/g, '[이름]'],
]

/** 내부 영업·시책 문장 — 해당 줄 전체 제거 */
const INTERNAL_LINE_PATTERN =
  /(?:수수료|시책|수당|시상|판매\s*수수료|내부\s*코드|인센티브|오버라이드|사내\s*공유|내부\s*영업|내부용|대외비)/i

/** 설계사 개인 연락처·직함이 섞인 줄 */
const PLANNER_CONTACT_LINE_PATTERN =
  /(?:설계사|FP|지점장|총무).{0,12}(?:연락|휴대|핸드폰|010)/i

function applyPiiAndLineSanitize(text) {
  let out = String(text ?? '').replace(/\r\n/g, '\n')
  for (const [re, repl] of PII_PATTERNS) {
    out = out.replace(re, repl)
  }
  const lines = out.split('\n').filter((line) => {
    const trimmed = line.trim()
    if (!trimmed) {
      return true
    }
    if (INTERNAL_LINE_PATTERN.test(trimmed)) {
      return false
    }
    if (PLANNER_CONTACT_LINE_PATTERN.test(trimmed)) {
      return false
    }
    return true
  })
  return lines.join('\n').trim()
}

export function sanitizeReferencePasteText(raw) {
  return applyPiiAndLineSanitize(raw)
}

/** summary·customer_usable_info 등 AI 파생 필드 저장 전 재정제 */
export function sanitizeReferenceDerivedText(raw) {
  return applyPiiAndLineSanitize(raw)
}

export function hashReferenceRaw(text) {
  return crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex')
}

export function hashReferenceNormalized(text) {
  return crypto.createHash('sha256').update(normalizeSmsTextForSimilarity(text), 'utf8').digest('hex')
}

/**
 * 결정적 분리: 빈 줄·구분선·[보험사] 헤더
 * @param {string} paste
 */
export function splitReferencePasteBlocks(paste) {
  const lines = String(paste ?? '').split('\n')
  const blocks = []
  let buf = []

  const flush = () => {
    const joined = buf.join('\n').trim()
    if (joined) {
      blocks.push(joined)
    }
    buf = []
  }

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) {
      flush()
      continue
    }
    if (/^[-=]{3,}$/.test(trimmed)) {
      flush()
      continue
    }
    if (/^\[.+\]$/.test(trimmed) && buf.length === 0) {
      buf.push(trimmed)
      continue
    }
    buf.push(line)
  }
  flush()
  return blocks
}