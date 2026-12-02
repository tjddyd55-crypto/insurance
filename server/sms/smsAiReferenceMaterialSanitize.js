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
  /(?:수수료|시책|수당|내부\s*코드|인센티브|오버라이드|사내\s*공유|내부\s*영업|내부용)/i

export function sanitizeReferencePasteText(raw) {
  let text = String(raw ?? '').replace(/\r\n/g, '\n')
  for (const [re, repl] of PII_PATTERNS) {
    text = text.replace(re, repl)
  }
  const lines = text.split('\n').filter((line) => {
    const trimmed = line.trim()
    if (!trimmed) {
      return true
    }
    return !INTERNAL_LINE_PATTERN.test(trimmed)
  })
  text = lines.join('\n')
  return text.trim()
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