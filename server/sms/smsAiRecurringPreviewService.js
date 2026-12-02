import { estimateSmsByteLength, resolveMessageType } from './smsMessageUtils.js'
import { generateAiRecurringMessageBody } from './smsAiRecurringGenerationService.js'
import { getAiRecurringRuleById } from './smsAiRecurringRuleService.js'
import { listReferenceMaterialsForScope } from './smsAiReferenceMaterialService.js'
import { selectReferenceMaterialsForGeneration } from './smsAiReferenceMaterialSelect.js'
import { getKstDateString } from '../../shared/dateTimeKst.js'
import { defaultSmsAiRecurringGenerationDeps } from './smsAiRecurringOpenAiDeps.js'

/**
 * 미리보기 — 실제 발송 없음, dry-run 생성
 */
export async function previewAiRecurringMessage(executor, scope, ruleId, options = {}) {
  const rule = await getAiRecurringRuleById(executor, scope, ruleId)
  if (!rule) {
    const err = new Error('sms_ai_recurring_rule_not_found')
    err.status = 404
    err.publicMessage = 'AI 정기 자동문자 규칙을 찾을 수 없습니다.'
    throw err
  }
  const config = rule.aiRecurring
  const today = options.baseDate ?? getKstDateString()

  const refs =
    config.generationMode === 'reference' || config.generationMode === 'mixed'
      ? selectReferenceMaterialsForGeneration(await listReferenceMaterialsForScope(executor, scope), {
          keywords: config.keywords,
          periodDays: config.referencePeriodDays,
          nowYmd: today,
        })
      : []

  const gen = await generateAiRecurringMessageBody(
    {
      keywords: config.keywords,
      keywordMode: config.keywordMode,
      style: config.style,
      length: config.length,
      extraInstructions: config.extraInstructions,
      scheduledDateYmd: today,
      occurrenceIndex: config.occurrenceIndex ?? 0,
      recentBodies: [],
      referenceSnippets: refs.map((r) => ({
        insurer: r.insurer,
        product: r.product,
        topic: r.topic,
        text: r.normalizedText,
      })),
    },
    options.generationDeps ?? defaultSmsAiRecurringGenerationDeps,
  )

  const body = gen.ok ? gen.body : String(rule.messageBody ?? '')
  const bytes = estimateSmsByteLength(body)
  const messageType = resolveMessageType(body)

  return {
    ok: gen.ok,
    previewOnly: true,
    messageBody: body,
    keywords: gen.selectedKeywords ?? [],
    messageType,
    byteLength: bytes,
    referenceSources: refs.map((r) => ({
      id: r.id,
      insurer: r.insurer,
      product: r.product,
      topic: r.topic,
    })),
    generationError: gen.ok ? null : gen.message,
    charCount: body.length,
    estimatedCostUnits: 1,
    disclaimer:
      '미리보기는 예시이며 실제 회차마다 새로 생성됩니다. 미리보기로는 발송되지 않습니다.',
  }
}