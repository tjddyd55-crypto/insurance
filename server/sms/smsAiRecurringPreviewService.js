import { estimateSmsByteLength, resolveMessageType } from './smsMessageUtils.js'
import { generateAiRecurringMessageBody } from './smsAiRecurringGenerationService.js'
import { getAiRecurringRuleById } from './smsAiRecurringRuleService.js'
import { listReferenceMaterialsForScope } from './smsAiReferenceMaterialService.js'
import { selectReferenceMaterialsForGeneration } from './smsAiReferenceMaterialSelect.js'
import { getKstDateString } from '../../shared/dateTimeKst.js'
import { defaultSmsAiRecurringGenerationDeps } from './smsAiRecurringOpenAiDeps.js'
import { resolveAiRecurringTargetCustomers } from './smsAiRecurringTargetResolver.js'
import { buildReferenceSnippetForAi, mapReferenceSourceMeta } from './smsAiReferenceMaterialSnippet.js'
import { buildTargetAggregateForPrompt } from './smsAiRecurringTargetAggregate.js'
import { validateGeneratedSmsBody } from './smsAiRecurringContentPolicy.js'
import { buildReferenceCorpusForValidation } from './smsAiRecurringCompliance.js'
import { estimateAiRecurringSendCost } from './smsAiRecurringCostEstimate.js'
import {
  buildPreviewCacheEntry,
  readPreviewCache,
} from './smsAiRecurringPreviewCache.js'
import { mutateAiRecurringRuleConfig, normalizeAiRecurringConfig } from './smsAiRecurringConfig.js'

/**
 * 미리보기 — 실제 발송 없음
 */
export async function previewAiRecurringMessage(executor, scope, ruleId, options = {}) {
  const rule = await getAiRecurringRuleById(executor, scope, ruleId)
  if (!rule) {
    const err = new Error('sms_ai_recurring_rule_not_found')
    err.status = 404
    err.publicMessage = 'AI 정기 자동문자 규칙을 찾을 수 없습니다.'
    throw err
  }
  const hasDraft = options.draftConfig != null
  const draft = options.draftConfig
  const config = hasDraft ? { ...normalizeAiRecurringConfig({ ...rule.aiRecurring, ...draft, referencePeriodDays: draft.referencePeriodDays === null ? 'all' : (draft.referencePeriodDays ?? rule.aiRecurring.referencePeriodDays ?? 30) }), occurrenceIndex: rule.aiRecurring.occurrenceIndex ?? 0 } : rule.aiRecurring
  const today = options.baseDate ?? getKstDateString()

  let targets = {
    sendable: [],
    restricted: [],
    customers: [],
    matchedCount: 0,
    groupId: null,
    groupName: null,
    groupType: null,
    aiQuery: null,
    targetType: config.targetType,
    blockedReason: null,
  }
  /** @type {{ code: string; message: string } | null} */
  let targetError = null
  try {
    targets = await resolveAiRecurringTargetCustomers(executor, scope, config, { todayYmd: today })
  } catch (error) {
    const err = /** @type {Error & { code?: string; publicMessage?: string; status?: number }} */ (error)
    targetError = {
      code: String(err.code ?? err.message ?? 'sms_ai_recurring_target_resolve_failed'),
      message: String(err.publicMessage ?? err.message ?? '발송 대상을 조회하지 못했습니다.'),
    }
  }

  const targetCounts = {
    matched: Number(targets.matchedCount ?? 0),
    sendable: targets.sendable?.length ?? 0,
    excluded: targets.restricted?.length ?? 0,
  }

  const refs =
    config.generationMode === 'reference' || config.generationMode === 'mixed'
      ? selectReferenceMaterialsForGeneration(await listReferenceMaterialsForScope(executor, scope), {
          keywords: config.keywords,
          extraInstructions: config.extraInstructions,
          periodDays: config.referencePeriodDays,
          nowYmd: today,
        })
      : []
  const referenceSources = refs.map((r) => mapReferenceSourceMeta(r))
  const referenceCorpus = buildReferenceCorpusForValidation(refs)

  const manualBody = String(options.messageBody ?? '').trim()
  if (manualBody) {
    const validated = validateGeneratedSmsBody(manualBody, config.length, {
      referenceCorpus,
      ruleKeywords: config.keywords,
    })
    const body = validated.ok ? validated.body : manualBody
    const bytes = estimateSmsByteLength(body)
    const messageType = resolveMessageType(body)
    const cost = estimateAiRecurringSendCost(body, {
      sendable: targetCounts.sendable,
      excluded: targetCounts.excluded,
    })
    if (!hasDraft && options.pinNextOccurrenceBody === true && validated.ok) {
      await pinNextOccurrenceBody(executor, scope, ruleId, body)
    }
    return {
      ok: validated.ok,
      previewOnly: true,
      messageBody: body,
      keywords: config.keywords?.slice(0, 5) ?? [],
      messageType,
      byteLength: bytes,
      charCount: body.length,
      referenceSources,
      targetCounts,
      targetError,
      estimatedSendUnits: cost.estimatedSendUnits,
      estimatedPrice: cost.estimatedPrice,
      costNote: cost.costNote,
      generationError: validated.ok ? null : validated.message,
      validationOnly: true,
      disclaimer: '미리보기는 발송되지 않습니다. 본문만 수정·검증한 결과입니다.',
    }
  }

  const cacheConfig = { ...config, referenceFingerprint: JSON.stringify(refs.map((r) => [r.id, r.updatedAt, r.status, buildReferenceSnippetForAi(r)])) }
  const cached = hasDraft || options.regenerate === true ? null : readPreviewCache(cacheConfig, today, config.previewCache)
  if (cached) {
    const bytes = estimateSmsByteLength(cached.messageBody)
    const messageType = resolveMessageType(cached.messageBody)
    const cost = estimateAiRecurringSendCost(cached.messageBody, {
      sendable: targetCounts.sendable,
      excluded: targetCounts.excluded,
    })
    return {
      ok: true,
      previewOnly: true,
      cached: true,
      messageBody: cached.messageBody,
      keywords: cached.keywords ?? [],
      messageType,
      byteLength: bytes,
      charCount: cached.messageBody.length,
      referenceSources: cached.referenceSources ?? referenceSources,
      targetCounts,
      targetError,
      estimatedSendUnits: cost.estimatedSendUnits,
      estimatedPrice: cost.estimatedPrice,
      costNote: cost.costNote,
      generationError: null,
      disclaimer: '캐시된 미리보기입니다. regenerate=true 로 다시 생성할 수 있습니다.',
    }
  }

  const targetAggregateText = buildTargetAggregateForPrompt({
    targetType: config.targetType,
    groupId: targets.groupId,
    groupName: targets.groupName,
    groupType: targets.groupType,
    aiQuery: targets.aiQuery,
    sendable: targets.sendable ?? [],
    matchedCount: targets.matchedCount,
  })

  const gen = await generateAiRecurringMessageBody(
    {
      keywords: config.keywords,
      keywordMode: config.keywordMode,
      style: config.style,
      length: config.length,
      extraInstructions: config.extraInstructions,
      scheduledDateYmd: today,
        sendTime: config.sendTime,
      occurrenceIndex: config.occurrenceIndex ?? 0,
      recentBodies: [],
      targetAggregateText,
      referenceSnippets: refs.map((r) => ({
        insurer: r.insurer,
        product: r.product,
        topic: r.topic,
        text: buildReferenceSnippetForAi(r),
      })),
    },
    options.generationDeps ?? defaultSmsAiRecurringGenerationDeps,
  )

  const body = gen.ok ? gen.body : ''
  const bytes = estimateSmsByteLength(body)
  const messageType = resolveMessageType(body)
  const cost = estimateAiRecurringSendCost(body, {
    sendable: targetCounts.sendable,
    excluded: targetCounts.excluded,
  })

  if (gen.ok && !hasDraft) {
    await mutateAiRecurringRuleConfig(executor, scope, ruleId, (cfg) => ({
      ...cfg,
      previewCache: buildPreviewCacheEntry({
        config: { ...cfg, referenceFingerprint: cacheConfig.referenceFingerprint },
        dateYmd: today,
        messageBody: body,
        keywords: gen.selectedKeywords ?? [],
        referenceSources,
      }),
    }))
  }

  return {
    ok: gen.ok,
    previewOnly: true,
    messageBody: body,
    keywords: gen.selectedKeywords ?? [],
    messageType,
    byteLength: bytes,
    referenceSources,
    targetCounts,
    targetError,
    generationError: gen.ok ? null : gen.message,
    charCount: body.length,
    estimatedSendUnits: cost.estimatedSendUnits,
    estimatedPrice: cost.estimatedPrice,
    costNote: cost.costNote,
    disclaimer:
      '미리보기는 예시이며 실제 회차마다 새로 생성됩니다. 미리보기로는 발송되지 않습니다.',
  }
}

export async function pinNextOccurrenceBody(executor, scope, ruleId, body) {
  const trimmed = String(body ?? '').trim()
  if (!trimmed) {
    const err = new Error('sms_ai_recurring_pin_empty')
    err.status = 400
    err.publicMessage = '고정할 본문이 비어 있습니다.'
    throw err
  }
  await mutateAiRecurringRuleConfig(executor, scope, ruleId, (cfg) => ({
    ...cfg,
    nextOccurrenceBody: { body: trimmed, pinnedAt: new Date().toISOString() },
  }))
  return { pinned: true }
}