import { formatKstDate, getKstDateString } from '../../shared/dateTimeKst.js'
import { composeAdvertisementSmsMessage, renderSmsTemplateDetailed } from './smsMessageUtils.js'
import { partitionSmsCustomersBySendability } from './aiSmsGroupSendableSelection.js'
import { normalizeSmsPhone } from './smsPhone.js'
import { loadSmsRecipientCustomersByIds } from './smsRecipientSearchService.js'
import { getSmsSettings } from './smsSettingsService.js'
import {
  processSendableAutomationTarget,
  resolveAutomationRunMode,
} from './smsAutomationExecutionService.js'
import { sendAutomationSms } from './smsAutomationSenderAdapter.js'
import { buildTriggerInstanceKey } from './smsAutomationDedupe.js'
import {
  createAutomationRun,
  finalizeAutomationRun,
  hasAutomationSendDedupe,
  insertAutomationRunItem,
  tryInsertAutomationSendDedupe,
  tryAcquireSchedulerLock,
} from './smsAutomationRunRepository.js'
import { generateAiRecurringMessageBody } from './smsAiRecurringGenerationService.js'
import { defaultSmsAiRecurringGenerationDeps } from './smsAiRecurringOpenAiDeps.js'
import { assertAiRecurringSendPreflight } from './smsAiRecurringSendPreflight.js'
import { resolveAiRecurringTargetCustomers } from './smsAiRecurringTargetResolver.js'
import {
  getAiRecurringOccurrenceByKey,
  listRecentAiRecurringBodies,
  tryInsertAiRecurringOccurrence,
  updateAiRecurringOccurrence,
} from './smsAiRecurringOccurrenceRepository.js'
import { getAiRecurringRuleById } from './smsAiRecurringRuleService.js'
import { selectReferenceMaterialsForGeneration } from './smsAiReferenceMaterialSelect.js'
import { listReferenceMaterialsForScope } from './smsAiReferenceMaterialService.js'
import { buildSeoulScheduledIso, isAiRecurringDueNow } from './smsAiRecurringSchedule.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import { buildTargetAggregateForPrompt } from './smsAiRecurringTargetAggregate.js'
import { buildReferenceSnippetForAi, mapReferenceSourceMeta } from './smsAiReferenceMaterialSnippet.js'
import {
  assessGeneratedMessageCompliance,
} from './smsAiRecurringCompliance.js'
import { validateGeneratedSmsBody } from './smsAiRecurringContentPolicy.js'
import { buildReferenceCorpusForValidation } from './smsAiRecurringCompliance.js'
import { mutateAiRecurringRuleConfig } from './smsAiRecurringConfig.js'

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string; gaId?: number | null }} scope
 * @param {number} ruleId
 * @param {{ scheduledAt?: string; runType?: 'MANUAL' | 'SCHEDULED'; realSend?: boolean; force?: boolean }} options
 */
export async function runAiRecurringRuleOccurrence(executor, scope, ruleId, options = {}) {
  const rule = await getAiRecurringRuleById(executor, scope, ruleId, { includeInternal: true })
  if (!rule || !rule.aiRecurring) {
    const err = new Error('sms_ai_recurring_rule_not_found')
    err.status = 404
    err.publicMessage = 'AI 정기 자동문자 규칙을 찾을 수 없습니다.'
    throw err
  }
  if (!rule.isActive && !options.force) {
    return { skipped: true, reason: 'inactive' }
  }

  const config = rule.aiRecurring
  const today = getKstDateString()
  let scheduledAt = options.scheduledAt
  if (!scheduledAt) {
    const due = isAiRecurringDueNow(config, today, rule.sendTime)
    if (due.due) {
      scheduledAt = due.scheduledAt
    } else if (options.runType === 'MANUAL') {
      scheduledAt = buildSeoulScheduledIso(today, rule.sendTime)
      if (!scheduledAt) {
        return { skipped: true, reason: 'invalid_schedule' }
      }
    } else {
      return { skipped: true, reason: 'not_due' }
    }
  }

  const triggerInstanceKey = buildTriggerInstanceKey('AI_RECURRING', {
    ruleId,
    scheduledAt,
  })
  if (!triggerInstanceKey) {
    return { skipped: true, reason: 'invalid_trigger_key' }
  }

  const existingOcc = await getAiRecurringOccurrenceByKey(executor, ruleId, triggerInstanceKey)

  const occurrenceIndex = Number(config.occurrenceIndex ?? 0)
  const lockDate = formatKstDate(scheduledAt)
  const lockOk = await tryAcquireSchedulerLock(executor, {
    ruleId,
    runDate: lockDate,
    sendTime: rule.sendTime,
  })
  if (!lockOk && options.runType === 'SCHEDULED') {
    return { skipped: true, reason: 'scheduler_lock' }
  }

  const existingBody =
    existingOcc &&
    existingOcc.ai_status === 'GENERATED' &&
    String(existingOcc.message_body ?? '').trim()
      ? String(existingOcc.message_body)
      : null

  if (existingBody) {
    const occurrenceId = Number(existingOcc.id)
    if (existingOcc.run_id && !options.force) {
      const runStatus = await loadAutomationRunStatus(executor, Number(existingOcc.run_id))
      if (runStatus === 'COMPLETED') {
        return { skipped: true, reason: 'already_completed', occurrenceId, reusedBody: true }
      }
    }
    const approvalStatus = String(existingOcc.approval_status ?? '')
    if (approvalStatus === 'PENDING_APPROVAL') {
      return {
        skipped: false,
        pendingApproval: true,
        occurrenceId,
        messageBody: existingBody,
        keywords: existingOcc.keywords_used ?? [],
        reusedBody: true,
      }
    }
    if (approvalStatus === 'SENDING' || approvalStatus === 'REJECTED') {
      return {
        skipped: true,
        reason: approvalStatus === 'SENDING' ? 'approval_sending' : 'approval_rejected',
        occurrenceId,
        reusedBody: true,
      }
    }
    return executeAiRecurringSendPhase(executor, scope, rule, config, {
      occurrenceId,
      templateBody: existingBody,
      scheduledAt,
      triggerInstanceKey,
      lockDate,
      runType: options.runType ?? 'MANUAL',
      realSend: options.realSend,
      generationDeps: options.generationDeps,
      preflightDeps: options.preflightDeps,
      reusedBody: true,
      isPromotional: Boolean(existingOcc.review_reason),
    })
  }

  const insertOcc = await tryInsertAiRecurringOccurrence(executor, {
    tenantId: scope.tenantId,
    gaId: scope.gaId ?? null,
    userId: scope.userId,
    ruleId,
    scheduledAt,
    triggerInstanceKey,
    occurrenceIndex,
    aiStatus: 'PENDING',
    approvalStatus: config.sendMode === 'confirm' ? 'PENDING_APPROVAL' : 'NONE',
  })
  const occurrenceId = insertOcc.row ? Number(insertOcc.row.id) : Number(existingOcc?.id)
  if (!occurrenceId) {
    return { skipped: true, reason: 'occurrence_conflict' }
  }

  let targets
  try {
    targets = await resolveAiRecurringTargetCustomers(executor, scope, config, { todayYmd: lockDate })
  } catch (e) {
    const reason = String(e?.code ?? e?.message ?? 'target_resolve_failed')
    await updateAiRecurringOccurrence(executor, occurrenceId, {
      aiStatus: 'FAILED',
      failureReason: reason,
      executedAt: new Date().toISOString(),
    })
    await touchRuleRunMeta(executor, ruleId, 'FAILED')
    return { skipped: false, failed: true, reason, occurrenceId }
  }

  if (targets.blockedReason) {
    await updateAiRecurringOccurrence(executor, occurrenceId, {
      aiStatus: 'FAILED',
      failureReason: String(targets.blockedReason),
      occurrenceMeta: buildOccurrenceTargetMeta(targets, rule),
      executedAt: new Date().toISOString(),
    })
    await touchRuleRunMeta(executor, ruleId, 'FAILED')
    return { skipped: false, failed: true, reason: targets.blockedReason, occurrenceId }
  }

  const baseMeta = buildOccurrenceTargetMeta(targets, rule)

  if (targets.sendable.length === 0) {
    await updateAiRecurringOccurrence(executor, occurrenceId, {
      aiStatus: 'SKIPPED',
      failureReason: 'no_sendable_targets',
      occurrenceMeta: baseMeta,
      executedAt: new Date().toISOString(),
    })
    await touchRuleRunMeta(executor, ruleId, 'SKIPPED')
    return { skipped: true, reason: 'no_sendable_targets', occurrenceId }
  }

  const refs =
    config.generationMode === 'reference' || config.generationMode === 'mixed'
      ? selectReferenceMaterialsForGeneration(
          await listReferenceMaterialsForScope(executor, scope),
          {
            keywords: config.keywords,
            extraInstructions: config.extraInstructions,
            periodDays: config.referencePeriodDays,
            nowYmd: lockDate,
          },
        )
      : []

  if (config.generationMode === 'reference' && refs.length === 0) {
    await updateAiRecurringOccurrence(executor, occurrenceId, {
      aiStatus: 'SKIPPED',
      failureReason: 'no_reference_material',
      occurrenceMeta: baseMeta,
      executedAt: new Date().toISOString(),
    })
    await touchRuleRunMeta(executor, ruleId, 'SKIPPED')
    return { skipped: true, reason: 'no_reference_material', occurrenceId }
  }

  const referenceSources = refs.map((r) => mapReferenceSourceMeta(r))
  const referenceCorpus = buildReferenceCorpusForValidation(refs)
  const targetAggregateText = buildTargetAggregateForPrompt({
    targetType: config.targetType,
    groupId: targets.groupId,
    groupName: targets.groupName,
    groupType: targets.groupType,
    aiQuery: targets.aiQuery,
    sendable: targets.sendable,
    matchedCount: targets.matchedCount,
  })

  const pinnedBody = String(config.nextOccurrenceBody?.body ?? '').trim()
  let gen
  let usedPinnedBody = false
  if (pinnedBody) {
    const validatedPin = validateGeneratedSmsBody(pinnedBody, config.length, { referenceCorpus })
    if (!validatedPin.ok) {
      await updateAiRecurringOccurrence(executor, occurrenceId, {
        aiStatus: 'FAILED',
        failureReason: validatedPin.message ?? validatedPin.code,
        occurrenceMeta: baseMeta,
        executedAt: new Date().toISOString(),
      })
      await touchRuleRunMeta(executor, ruleId, 'FAILED')
      return { skipped: false, failed: true, reason: validatedPin.code, occurrenceId }
    }
    const compliancePin = assessGeneratedMessageCompliance(validatedPin.body, refs)
    gen = {
      ok: true,
      body: compliancePin.body,
      selectedKeywords: config.keywords?.slice(0, 3) ?? [],
    }
    usedPinnedBody = true
  } else {
    const recentBodies = await listRecentAiRecurringBodies(executor, ruleId, 5)
    gen = await generateAiRecurringMessageBody(
      {
        keywords: config.keywords,
        keywordMode: config.keywordMode,
        style: config.style,
        length: config.length,
        extraInstructions: config.extraInstructions,
        scheduledDateYmd: lockDate,
        sendTime: rule.sendTime,
        occurrenceIndex,
        recentBodies,
        recentSummaries: recentBodies.map((b) => b.slice(0, 80)),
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
  }

  if (!gen.ok) {
    await updateAiRecurringOccurrence(executor, occurrenceId, {
      aiStatus: 'FAILED',
      failureReason: gen.message ?? gen.code,
      occurrenceMeta: baseMeta,
      executedAt: new Date().toISOString(),
    })
    await touchRuleRunMeta(executor, ruleId, 'FAILED')
    return { skipped: false, failed: true, reason: gen.code, occurrenceId }
  }

  const compliance = assessGeneratedMessageCompliance(gen.body, refs)
  const needsApproval = config.sendMode === 'confirm' || compliance.requiresReview

  await updateAiRecurringOccurrence(executor, occurrenceId, {
    aiStatus: 'GENERATED',
    messageBody: compliance.body,
    keywordsUsed: gen.selectedKeywords,
    referenceSourceIds: refs.map((r) => r.id),
    referenceSources,
    approvalStatus: needsApproval ? 'PENDING_APPROVAL' : 'NONE',
    reviewReason: compliance.reviewReason,
    occurrenceMeta: {
      ...baseMeta,
      usedPinnedBody,
      referenceCount: refs.length,
    },
    executedAt: new Date().toISOString(),
  })

  if (usedPinnedBody) {
    await mutateAiRecurringRuleConfig(executor, scope, ruleId, (cfg) => {
      const next = { ...cfg }
      delete next.nextOccurrenceBody
      return next
    })
  }

  if (needsApproval) {
    await touchRuleRunMeta(executor, ruleId, 'PENDING_APPROVAL')
    return {
      skipped: false,
      pendingApproval: true,
      occurrenceId,
      messageBody: compliance.body,
      keywords: gen.selectedKeywords,
      reviewReason: compliance.reviewReason,
    }
  }

  return executeAiRecurringSendPhase(executor, scope, rule, config, {
    occurrenceId,
    templateBody: compliance.body,
    scheduledAt,
    triggerInstanceKey,
    lockDate,
    runType: options.runType ?? 'MANUAL',
    realSend: options.realSend,
    generationDeps: options.generationDeps,
    preflightDeps: options.preflightDeps,
    targets,
    isPromotional: compliance.isPromotional,
    referenceSources,
  })
}

function buildOccurrenceTargetMeta(targets, rule) {
  return {
    ruleName: String(rule.ruleName ?? ''),
    targetType: targets.targetType ?? null,
    targetGroup: targets.groupId
      ? { id: targets.groupId, name: targets.groupName ?? '', type: targets.groupType ?? null }
      : null,
    matchedCount: Number(targets.matchedCount ?? targets.customers?.length ?? 0),
    sendableCount: Number(targets.sendable?.length ?? 0),
    excludedCount: Number(targets.restricted?.length ?? 0),
  }
}

async function loadAutomationRunStatus(executor, runId) {
  const r = await systemQuery(
    executor,
    `SELECT status FROM sms_automation_runs WHERE id = $1 LIMIT 1`,
    [runId],
  )
  return r.rows[0]?.status ?? null
}

async function touchRuleRunMeta(executor, ruleId, status) {
  await systemQuery(
    executor,
    `
    UPDATE sms_automation_rules
    SET last_run_at = NOW(), last_run_status = $2, updated_at = NOW()
    WHERE id = $1
    `,
    [ruleId, status],
  )
}

/**
 * 승인 후 또는 auto 모드 발송 단계
 */
export async function executeAiRecurringSendPhase(executor, scope, rule, config, ctx) {
  const targets =
    ctx.targets ?? (await resolveAiRecurringTargetCustomers(executor, scope, config, { todayYmd: ctx.lockDate }))
  const runMode = resolveAutomationRunMode({ realSend: ctx.realSend })
  const counts = { total: targets.customers.length, sendable: 0, excluded: 0, sent: 0, simulated: 0, failed: 0, skippedDuplicate: 0 }
  const excludedReasons = new Map()
  let adDisplayName = null
  if (ctx.isPromotional) {
    const settings = await getSmsSettings(executor, scope)
    adDisplayName = String(settings.adDisplayName ?? '').trim()
  }

  await updateAiRecurringOccurrence(executor, ctx.occurrenceId, {
    executedAt: new Date().toISOString(),
    occurrenceMeta: {
      ...buildOccurrenceTargetMeta(targets, rule),
      ...(ctx.referenceSources ? { referenceSources: ctx.referenceSources } : {}),
    },
  })

  const preflight = await assertAiRecurringSendPreflight({
    executor,
    scope,
    runMode,
    sendableCount: targets.sendable.length,
    messageBody: ctx.templateBody,
    senderNumberId: config.senderNumberId,
    getBalance: ctx.preflightDeps?.getBalance,
  })
  if (!preflight.ok) {
    await updateAiRecurringOccurrence(executor, ctx.occurrenceId, {
      aiStatus: 'FAILED',
      failureReason: preflight.message,
    })
    await touchRuleRunMeta(executor, rule.id, 'FAILED')
    return {
      skipped: false,
      failed: true,
      reason: preflight.code,
      occurrenceId: ctx.occurrenceId,
      failureReason: preflight.message,
    }
  }

  const senderNumber = preflight.senderNumber

  const run = await createAutomationRun(executor, {
    tenantId: scope.tenantId,
    gaId: scope.gaId ?? null,
    userId: scope.userId,
    ruleId: rule.id,
    runType: ctx.runType ?? 'MANUAL',
    runMode,
    baseDate: ctx.lockDate,
    targetDate: ctx.lockDate,
    scheduledSendTime: rule.sendTime,
    summary: {
      total: targets.customers.length,
      sendable: targets.sendable.length,
      excluded: targets.restricted.length,
    },
  })

  for (const customer of targets.restricted) {
    counts.excluded += 1
    const reason = customer.blockedReason ?? 'restricted'
    excludedReasons.set(reason, (excludedReasons.get(reason) ?? 0) + 1)
    await insertAutomationRunItem(executor, {
      runId: run.id,
      tenantId: scope.tenantId,
      gaId: run.gaId,
      userId: scope.userId,
      ruleId: rule.id,
      triggerType: 'AI_RECURRING',
      item: {
        customerId: customer.customerId,
        phone: customer.phone ?? '',
        customerName: customer.name ?? '',
        referenceType: 'AI_RECURRING',
        referenceDate: ctx.lockDate,
        triggerInstanceKey: ctx.triggerInstanceKey,
        messageBody: ctx.templateBody,
        sendable: false,
        excludedReason: customer.blockedReason ?? 'restricted',
      },
      sendStatus: 'EXCLUDED',
    })
  }

  const freshLoaded = await loadSmsRecipientCustomersByIds(
    executor,
    scope,
    targets.sendable.map((c) => c.customerId),
  )
  const contractStatus = config.contractStatus ?? 'CONTRACTED'
  const freshPartition = partitionSmsCustomersBySendability(freshLoaded.filter(
    (customer) => contractStatus === 'ALL' || (customer.contractStatus ?? 'CONTRACTED') === contractStatus,
  ))
  const sendableById = new Map(freshPartition.sendable.map((c) => [c.customerId, c]))
  const freshById = new Map(freshLoaded.map((c) => [c.customerId, c]))

  const seenPhones = new Set()
  for (const customer of targets.sendable) {
    const latest = sendableById.get(customer.customerId)
    const phone = normalizeSmsPhone(latest?.phone)
    const duplicate = phone && seenPhones.has(phone)
    if (!latest || duplicate) {
      const stale = freshById.get(customer.customerId)
      const excludeReason = duplicate ? 'duplicate_phone' : stale?.blockedReason === 'customer_sms_opt_out'
        ? 'customer_sms_opt_out'
        : stale?.blockedReason ?? 'opt_out_or_blocked'
      counts.excluded += 1
      excludedReasons.set(excludeReason, (excludedReasons.get(excludeReason) ?? 0) + 1)
      await insertAutomationRunItem(executor, {
        runId: run.id,
        tenantId: scope.tenantId,
        gaId: run.gaId,
        userId: scope.userId,
        ruleId: rule.id,
        triggerType: 'AI_RECURRING',
        item: {
          customerId: customer.customerId,
          phone: customer.phone ?? '',
          customerName: customer.name ?? '',
          referenceType: 'AI_RECURRING',
          referenceDate: ctx.lockDate,
          triggerInstanceKey: ctx.triggerInstanceKey,
          messageBody: ctx.templateBody,
          sendable: false,
          excludedReason: excludeReason,
        },
        sendStatus: 'EXCLUDED',
      })
      continue
    }

    counts.sendable += 1
    if (phone) seenPhones.add(phone)
    const rendered = renderSmsTemplateDetailed(ctx.templateBody, { customerName: latest.name })
    let outboundBody = rendered.messageBody
    if (ctx.isPromotional) {
      const composed = composeAdvertisementSmsMessage({
        body: rendered.messageBody,
        adDisplayName,
      })
      if (!composed.ok) {
        counts.failed += 1
        continue
      }
      outboundBody = composed.message
    }
    const executionItem = {
      customerId: latest.customerId,
      phone: latest.phone ?? '',
      customerName: latest.name ?? '',
      referenceType: 'AI_RECURRING',
      referenceDate: ctx.lockDate,
      triggerInstanceKey: ctx.triggerInstanceKey,
      messageBody: outboundBody,
      sendable: true,
      excludedReason: null,
    }

    const runItem = await insertAutomationRunItem(executor, {
      runId: run.id,
      tenantId: scope.tenantId,
      gaId: run.gaId,
      userId: scope.userId,
      ruleId: rule.id,
      triggerType: 'AI_RECURRING',
      item: executionItem,
      sendStatus: runMode === 'REAL_SEND' ? 'FAILED' : 'SIMULATED',
    })

    const dedupeKey = {
      ruleId: rule.id,
      customerId: latest.customerId,
      triggerInstanceKey: ctx.triggerInstanceKey,
      referenceDate: ctx.lockDate,
    }

    const outcome = await processSendableAutomationTarget(runMode, {
      hasDedupe: () => hasAutomationSendDedupe(executor, dedupeKey),
      tryInsertDedupe: () =>
        tryInsertAutomationSendDedupe(executor, {
          tenantId: scope.tenantId,
          gaId: run.gaId,
          userId: scope.userId,
          ruleId: rule.id,
          customerId: dedupeKey.customerId,
          triggerInstanceKey: dedupeKey.triggerInstanceKey,
          referenceDate: dedupeKey.referenceDate,
          runItemId: runItem.id,
        }),
      sendSms: async () => {
        try {
          await sendAutomationSms(executor, scope, {
            customerId: latest.customerId,
            phone: String(latest.phone ?? ''),
            messageBody: outboundBody,
            senderNumber,
          })
          return { success: true }
        } catch (e) {
          return { success: false, errorMessage: String(e?.publicMessage ?? e?.message) }
        }
      },
    })

    await systemQuery(
      executor,
      `
      UPDATE sms_automation_run_items
      SET send_status = $2,
          send_result_code = $3,
          send_result_message = $4,
          sent_at = $5,
          updated_at = NOW()
      WHERE id = $1
      `,
      [
        runItem.id,
        outcome.sendStatus,
        outcome.sendResultCode ?? null,
        outcome.sendResultMessage ?? null,
        outcome.sentAt ?? null,
      ],
    )

    if (outcome.outcome === 'sent') counts.sent += 1
    if (outcome.outcome === 'simulated') counts.simulated += 1
    if (outcome.outcome === 'failed') counts.failed += 1
    if (outcome.outcome === 'skippedDuplicate') counts.skippedDuplicate += 1
  }

  const status =
    counts.failed > 0 && (counts.sent > 0 || counts.simulated > 0)
      ? 'PARTIAL_FAILED'
      : counts.failed > 0
        ? 'FAILED'
        : 'COMPLETED'

  await finalizeAutomationRun(executor, run.id, {
    status,
    successCount: counts.sent + counts.simulated,
    failedCount: counts.failed,
    skippedDuplicateCount: counts.skippedDuplicate,
    errorMessage: null,
  })

  await updateAiRecurringOccurrence(executor, ctx.occurrenceId, {
    runId: run.id,
    occurrenceMeta: {
      ...buildOccurrenceTargetMeta(targets, rule),
      excludedReasons: Object.fromEntries(excludedReasons.entries()),
      runMode,
      outcomeLabel: runMode === 'REAL_SEND' ? '발송 완료' : '시뮬레이션',
    },
  })
  await systemQuery(
    executor,
    `
    UPDATE sms_automation_rules
    SET ai_recurring_config = jsonb_set(
      COALESCE(ai_recurring_config, '{}'::jsonb),
      '{occurrenceIndex}',
      to_jsonb(($2)::int),
      true
    ),
    last_run_at = NOW(),
    last_run_status = $3,
    updated_at = NOW()
    WHERE id = $1
    `,
    [rule.id, (Number(config.occurrenceIndex ?? 0) || 0) + 1, status],
  )

  return {
    skipped: false,
    runId: run.id,
    status,
    counts,
    occurrenceId: ctx.occurrenceId,
  }
}