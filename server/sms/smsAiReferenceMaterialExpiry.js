import { normalizeDateOrNull } from './smsAutomationRunRepository.js'

/**
 * @param {{
 *   category?: string | null;
 *   effectiveTo?: string | null;
 *   effectiveToEstimate?: string | null;
 *   conflict?: boolean;
 *   instructionRisk?: boolean;
 * }} input
 * @param {string} [nowYmd]
 */
export function resolveReferenceMaterialStatusOnIngest(input, nowYmd) {
  if (input.instructionRisk || input.conflict) {
    return {
      status: 'needs_review',
      needsReviewReason: input.instructionRisk ? 'instruction_like_paste' : 'conflicting_info',
    }
  }

  const effectiveTo = normalizeDateOrNull(input.effectiveTo ?? input.effectiveToEstimate)
  const today = String(nowYmd ?? '').slice(0, 10)
  if (String(input.category ?? '') === 'sales_end') {
    return { status: 'expired', needsReviewReason: null }
  }
  if (effectiveTo && today && effectiveTo < today) {
    return { status: 'expired', needsReviewReason: null }
  }

  return { status: 'available', needsReviewReason: null }
}