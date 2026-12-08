import crypto from 'node:crypto'
import { normalizeSmsTextForSimilarity } from './smsAiRecurringTextSimilarity.js'

const DATE_TOKEN_PATTERNS = [
  /\d{4}-\d{2}-\d{2}/g,
  /\d{4}\.\d{2}\.\d{2}/g,
  /\d{4}년\s*\d{1,2}월\s*\d{1,2}일/g,
]

/** 내부 영업·시책 문장 — 해당 줄 전체 제거 */
const INTERNAL_LINE_PATTERN =
  /(?:수수료|시책|수당|시상|판매\s*수수료|내부\s*코드|인센티브|오버라이드|사내\s*공유|내부\s*영업|내부용|대외비)/i

/** 설계사 개인 연락처·직함이 섞인 줄 */
const PLANNER_CONTACT_LINE_PATTERN =
  /(?:설계사|FP|지점장|총무).{0,12}(?:연락|휴대|핸드폰|010)/i

const PERSON_CONTEXT_NAME_PATTERNS = [
  /[가-힣]{2,4}\s+설계사/g,
  /설계사\s+[가-힣]{2,4}/g,
  /담당자\s*[:：]\s*[가-힣]{2,4}/g,
  /고객\s+[가-힣]{2,4}님/g,
]

function maskRanges(text, ranges, replacement) {
  if (ranges.length === 0) {
    return text
  }
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  let cursor = 0
  let out = ''
  for (const range of sorted) {
    out += text.slice(cursor, range.start) + replacement
    cursor = range.end
  }
  out += text.slice(cursor)
  return out
}

function collectDateRanges(text) {
  /** @type {Array<{ start: number; end: number }>} */
  const ranges = []
  for (const re of DATE_TOKEN_PATTERNS) {
    for (const match of text.matchAll(re)) {
      const start = match.index ?? -1
      if (start < 0) {
        continue
      }
      ranges.push({ start, end: start + String(match[0]).length })
    }
  }
  return ranges
}

function overlapsDate(ranges, start, end) {
  return ranges.some((range) => start < range.end && end > range.start)
}

function maskAccountLikeNumbers(text) {
  const dateRanges = collectDateRanges(text)
  const re = /\d{3,4}-\d{2,6}-\d{2,8}/g
  /** @type {Array<{ start: number; end: number }>} */
  const accountRanges = []
  for (const match of text.matchAll(re)) {
    const raw = String(match[0] ?? '')
    const start = match.index ?? -1
    if (start < 0) {
      continue
    }
    const end = start + raw.length
    if (overlapsDate(dateRanges, start, end)) {
      continue
    }
    const parts = raw.split('-')
    if (parts.length !== 3) {
      continue
    }
    const middleDigits = parts[1].replace(/\D/g, '')
    if (middleDigits.length < 3) {
      continue
    }
    if (/^\d{4}$/.test(parts[0]) && /^\d{2}$/.test(parts[1]) && /^\d{2}$/.test(parts[2])) {
      continue
    }
    accountRanges.push({ start, end })
  }
  return maskRanges(text, accountRanges, '[계좌]')
}

function maskPersonNamesInContext(text) {
  /** @type {Array<{ start: number; end: number }>} */
  const ranges = []
  for (const re of PERSON_CONTEXT_NAME_PATTERNS) {
    for (const match of text.matchAll(re)) {
      const full = String(match[0] ?? '')
      const start = match.index ?? -1
      if (start < 0) {
        continue
      }
      const nameMatch = full.match(/([가-힣]{2,4})(?=님)|([가-힣]{2,4})(?=\s+설계사)|(?<=설계사\s+)([가-힣]{2,4})|(?<=담당자\s*[:：]\s*)([가-힣]{2,4})|(?<=고객\s+)([가-힣]{2,4})(?=님)/)
      const name = nameMatch?.[1] ?? nameMatch?.[2] ?? nameMatch?.[3] ?? nameMatch?.[4] ?? nameMatch?.[5]
      if (!name) {
        continue
      }
      const nameStart = full.indexOf(name)
      if (nameStart < 0) {
        continue
      }
      ranges.push({ start: start + nameStart, end: start + nameStart + name.length })
    }
  }
  return maskRanges(text, ranges, '[이름]')
}

function applyPiiAndLineSanitize(text) {
  let out = String(text ?? '').replace(/\r\n/g, '\n')
  out = out.replace(/\d{6}-\d{7}/g, '[주민번호]')
  out = out.replace(/\b01[016789]-?\d{3,4}-?\d{4}\b/g, '[연락처]')
  out = out.replace(/\d{2,4}-\d{3,4}-\d{4}/g, '[전화]')
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[이메일]')
  out = maskAccountLikeNumbers(out)
  out = maskPersonNamesInContext(out)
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