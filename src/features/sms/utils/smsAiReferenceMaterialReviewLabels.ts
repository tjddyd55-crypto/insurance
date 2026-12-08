const NEEDS_REVIEW_LABELS: Record<string, string> = {
  instruction_like_text: 'AI 지시문으로 보이는 문구 포함',
}

export function formatSmsAiReferenceNeedsReviewReason(code: string | null | undefined): string {
  if (!code) return ''
  const key = code.trim()
  return NEEDS_REVIEW_LABELS[key] ?? key
}