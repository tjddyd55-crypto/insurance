const STORAGE_KEY = 'sms_ai_group_recreate_prefill_name'

export function stashAiGroupRecreatePrefillName(name: string): void {
  const trimmed = String(name ?? '').trim()
  if (!trimmed || typeof sessionStorage === 'undefined') {
    return
  }
  sessionStorage.setItem(STORAGE_KEY, trimmed)
}

export function consumeAiGroupRecreatePrefillName(): string | null {
  if (typeof sessionStorage === 'undefined') {
    return null
  }
  const value = sessionStorage.getItem(STORAGE_KEY)
  if (value) {
    sessionStorage.removeItem(STORAGE_KEY)
    return value
  }
  return null
}