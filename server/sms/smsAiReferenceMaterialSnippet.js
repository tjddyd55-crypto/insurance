import { sanitizeReferenceDerivedText } from './smsAiReferenceMaterialSanitize.js'

/**
 * @param {{
 *   summary?: string | null;
 *   customerUsableInfo?: string | null;
 *   normalizedText?: string | null;
 * }} row
 */
export function buildReferenceSnippetForAi(row) {
  const summary = sanitizeReferenceDerivedText(String(row.summary ?? '').trim())
  const usable = sanitizeReferenceDerivedText(String(row.customerUsableInfo ?? '').trim())
  const combined = [summary, usable].filter(Boolean).join('\n')
  if (combined) {
    return combined.slice(0, 800)
  }
  return sanitizeReferenceDerivedText(String(row.normalizedText ?? '').slice(0, 400))
}

/**
 * @param {{ id: number; insurer: string; product: string; topic: string; category?: string | null }} row
 */
export function mapReferenceSourceMeta(row) {
  return {
    id: row.id,
    insurer: row.insurer,
    product: row.product,
    topic: row.topic,
    category: row.category ?? null,
  }
}