export type AiRecurringKeywordValidation =
  | { ok: true; keywords: string[] }
  | { ok: false; message: string }

/** 저장용 키워드 정규화·검증 (trim, 최소 1개, 대소문자 무시 중복 제거). */
export function validateAiRecurringKeywords(raw: string[]): AiRecurringKeywordValidation {
  const normalized: string[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const trimmed = String(entry ?? '').trim()
    if (!trimmed) {
      continue
    }
    const key = trimmed.toLocaleLowerCase('ko-KR')
    if (seen.has(key)) {
      return { ok: false, message: `중복 키워드: 「${trimmed}」` }
    }
    seen.add(key)
    normalized.push(trimmed)
  }
  if (normalized.length === 0) {
    return { ok: false, message: '문자 작성 키워드를 최소 1개 입력해 주세요.' }
  }
  return { ok: true, keywords: normalized }
}

export function ensureKeywordInputRows(keywords: string[]): string[] {
  return keywords.length ? keywords : ['']
}