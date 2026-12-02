import { formatKstDate, getKstDateString } from '../../shared/dateTimeKst.js'
import { renderSmsTemplateDetailed } from './smsMessageUtils.js'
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

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string; gaId?: number | null }} scope
 * @param {number} ruleId
 * @param {{ scheduledAt?: string; runType?: 'MANUAL' | 'SCHEDULED'; realSend?: boolean; force?: boolean }} options
 */
export async function runAiRecurringRuleOccurrence(executor, scope, ruleId, options = {}) {
  const rule = await getAiRecurringRuleById(executor, scope, ruleId)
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
    if (config.sendMode === 'confirm' && String(existingOcc.approval_status) === 'PENDING_APPROVAL') {
      return {
        skipped: false,
        pendingApproval: true,
        occurrenceId,
        messageBody: existingBody,
        keywords: existingOcc.keywords_used ?? [],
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

  const refs =
    config.generationMode === 'reference' || config.generationMode === 'mixed'
      ? selectReferenceMaterialsForGeneration(
          await listReferenceMaterialsForScope(executor, scope),
          {
            keywords: config.keywords,
            periodDays: config.referencePeriodDays,
            nowYmd: today,
          },
        )
      : []

  if (config.generationMode === 'reference' && refs.length === 0) {
    await updateAiRecurringOccurrence(executor, occurrenceId, {
      aiStatus: 'SKIPPED',
      failureReason: 'no_reference_material',
    })
    await touchRuleRunMeta(executor, ruleId, 'SKIPPED')
    return { skipped: true, reason: 'no_reference_material', occurrenceId }
  }

  const recentBodies = await listRecentAiRecurringBodies(executor, ruleId, 5)
  const gen = await generateAiRecurringMessageBody(
    {
      keywords: config.keywords,
      keywordMode: config.keywordMode,
      style: config.style,
      length: config.length,
      extraInstructions: config.extraInstructions,
      scheduledDateYmd: lockDate,
      occurrenceIndex,
      recentBodies,
      recentSummaries: recentBodies.map((b) => b.slice(0, 80)),
      referenceSnippets: refs.map((r) => ({
        insurer: r.insurer,
        product: r.product,
        topic: r.topic,
        text: r.normalizedText,
      })),
    },
    options.generationDeps ?? defaultSmsAiRecurringGenerationDeps,
  )

  if (!gen.ok) {
    await updateAiRecurringOccurrence(executor, occurrenceId, {
      aiStatus: 'FAILED',
      failureReason: gen.message ?? gen.code,
    })
    await touchRuleRunMeta(executor, ruleId, 'FAILED')
    return { skipped: false, failed: true, reason: gen.code, occurrenceId }
  }

  await updateAiRecurringOccurrence(executor, occurrenceId, {
    aiStatus: 'GENERATED',
    messageBody: gen.body,
    keywordsUsed: gen.selectedKeywords,
    referenceSourceIds: refs.map((r) => r.id),
  })

  if (config.sendMode === 'confirm') {
    await touchRuleRunMeta(executor, ruleId, 'PENDING_APPROVAL')
    return {
      skipped: false,
      pendingApproval: true,
      occurrenceId,
      messageBody: gen.body,
      keywords: gen.selectedKeywords,
    }
  }

  return executeAiRecurringSendPhase(executor, scope, rule, config, {
    occurrenceId,
    templateBody: gen.body,
    scheduledAt,
    triggerInstanceKey,
    lockDate,
    runType: options.runType ?? 'MANUAL',
    realSend: options.realSend,
    generationDeps: options.generationDeps,
    preflightDeps: options.preflightDeps,
  })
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
  const targets = await resolveAiRecurringTargetCustomers(executor, scope, config)
  const runMode = resolveAutomationRunMode({ realSend: ctx.realSend })
  const counts = { total: targets.customers.length, sendable: 0, excluded: 0, sent: 0, simulated: 0, failed: 0, skippedDuplicate: 0 }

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

  for (const customer of targets.sendable) {
    counts.sendable += 1
    const rendered = renderSmsTemplateDetailed(ctx.templateBody, { customerName: customer.name })
  const executionItem = {
      customerId: customer.customerId,
      phone: customer.phone ?? '',
      customerName: customer.name ?? '',
      referenceType: 'AI_RECURRING',
      referenceDate: ctx.lockDate,
      triggerInstanceKey: ctx.triggerInstanceKey,
      messageBody: rendered.messageBody,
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
      customerId: customer.customerId,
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
            customerId: customer.customerId,
            phone: String(customer.phone ?? ''),
            messageBody: rendered.messageBody,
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

  await updateAiRecurringOccurrence(executor, ctx.occurrenceId, { runId: run.id })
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