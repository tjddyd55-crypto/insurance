import {
  isStoreReviewOutboundMessagingBlocked,
  STORE_REVIEW_OUTBOUND_BLOCK_MESSAGE,
} from './lib/storeReviewIdentity.js'
import {
  cancelSmsCampaign,
  createSmsCampaign,
  getSmsCampaign,
  getSmsCampaignProgress,
  listSmsCampaigns,
  previewSmsCampaign,
  sendSmsCampaignNow,
} from './sms/smsCampaignService.js'
import { listSmsCampaignHistory, listSmsCampaignRecipients, sendSingleSms } from './sms/smsSendService.js'
import { resolveSmsAuthContext } from './sms/smsScope.js'
import {
  createSmsSender,
  deleteSmsSender,
  getSmsBalance,
  listSmsSenders,
  patchSmsSender,
  testSmsSend,
} from './sms/smsSenderService.js'
import {
  deleteAligoSmsSettings,
  getSmsSettings,
  upsertAligoSmsSettings,
} from './sms/smsSettingsService.js'
import {
  addSmsOptOut,
  createSmsTemplate,
  deleteSmsTemplate,
  listSmsOptOuts,
  listSmsTemplates,
  removeSmsOptOut,
  updateSmsTemplate,
} from './sms/smsTemplateService.js'
import {
  archiveSmsRecipientGroup,
  createSmsRecipientGroup,
  listSmsRecipientGroups,
  loadSmsRecipientGroupMembers,
  updateSmsRecipientGroup,
} from './sms/smsRecipientGroupService.js'
import { listSmsDeviceContactLabels, searchSmsRecipientCustomers } from './sms/smsRecipientSearchService.js'
import {
  createSmsAiRecipientGroup,
  previewSmsAiRecipientGroup,
} from './sms/aiSmsRecipientGroupService.js'
import { assertSmsModuleFeatureEnabled, assertSmsRealSendAllowed } from './sms/smsModuleConfig.js'
import {
  createScheduledMessage,
  deleteScheduledMessage,
  listScheduledMessageRuns,
  listScheduledMessages,
  queueDueScheduledMessages,
  runScheduledMessageNow,
  updateScheduledMessage,
} from './sms/smsScheduledMessageService.js'
import {
  createAutomationRule,
  deleteAutomationRule,
  listAutomationRules,
  updateAutomationRule,
} from './sms/smsAutomationRuleService.js'
import { previewAutomationRule } from './sms/smsAutomationPreviewService.js'
import {
  getAutomationRunSummaryDetail,
  listAutomationRunSummaries,
  runAutomationRule,
} from './sms/smsAutomationExecutionService.js'
import {
  createAiRecurringRule,
  deleteAiRecurringRule,
  listAiRecurringRules,
  updateAiRecurringRule,
} from './sms/smsAiRecurringRuleService.js'
import { previewAiRecurringMessage } from './sms/smsAiRecurringPreviewService.js'
import { runAiRecurringRuleOccurrence } from './sms/smsAiRecurringExecutionService.js'
import { approveAndSendAiRecurringOccurrence } from './sms/smsAiRecurringApproveService.js'
import { listAiRecurringOccurrencesForRule } from './sms/smsAiRecurringOccurrenceHistoryService.js'
import {
  ingestReferencePaste,
  listReferenceMaterialsForScope,
  softDeleteReferenceMaterial,
  updateReferenceMaterialFields,
  updateReferenceMaterialStatus,
} from './sms/smsAiReferenceMaterialService.js'

function smsApiError(res, err) {
  const status = Number(err?.status ?? 500)
  const code = String(err?.message ?? 'sms_error')
  const genericMessage =
    status >= 500 && (code.includes('credential') || code.includes('decrypt') || code.includes('secret'))
      ? '문자 기능 처리 중 오류가 발생했습니다.'
      : err?.publicMessage ?? (status >= 500 ? '문자 기능 처리 중 오류가 발생했습니다.' : code)
  res.status(status).json({
    success: false,
    message: genericMessage,
    code,
  })
}

function ensureSmsModuleEnabled(req, res, next) {
  try {
    assertSmsModuleFeatureEnabled()
    next()
  } catch (e) {
    if (e?.status) {
      smsApiError(res, e)
      return
    }
    next(e)
  }
}

function ensureSmsRealSendEnabled(req, res, next) {
  try {
    assertSmsRealSendAllowed()
    next()
  } catch (e) {
    if (e?.status) {
      smsApiError(res, e)
      return
    }
    next(e)
  }
}

function ensureScheduleRunnerSecret(req, res, next) {
  const secret = String(process.env.SMS_SCHEDULE_RUNNER_SECRET ?? '').trim()
  if (!secret) {
    res.status(503).json({
      success: false,
      message: '예약 실행기 secret(SMS_SCHEDULE_RUNNER_SECRET)이 설정되지 않았습니다.',
      code: 'sms_schedule_runner_not_configured',
    })
    return
  }
  const provided = String(req.headers['x-sms-schedule-secret'] ?? req.body?.secret ?? '').trim()
  if (provided !== secret) {
    res.status(401).json({
      success: false,
      message: '예약 실행기 인증에 실패했습니다.',
      code: 'sms_schedule_runner_unauthorized',
    })
    return
  }
  next()
}

/**
 * @param {import('express').Router} apiRouter
 * @param {{ pool: import('pg').Pool; requireAuth: Function; handleDbError: Function }} ctx
 */
export function registerSmsModuleApi(apiRouter, ctx) {
  const { pool, requireAuth, handleDbError } = ctx

  apiRouter.get('/sms/settings', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const settings = await getSmsSettings(pool, scope)
      res.json({ success: true, data: settings })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/settings/aligo', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const settings = await upsertAligoSmsSettings(pool, scope, {
        aligoUserId: body.aligo_user_id ?? body.aligoUserId,
        apiKey: body.api_key ?? body.apiKey,
        defaultSender: body.default_sender ?? body.defaultSender,
        adDisplayName: body.ad_display_name ?? body.adDisplayName,
      })
      res.json({ success: true, data: settings })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/sms/settings/aligo', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const settings = await upsertAligoSmsSettings(pool, scope, {
        aligoUserId: body.aligo_user_id ?? body.aligoUserId ?? '',
        apiKey: body.api_key ?? body.apiKey,
        defaultSender: body.default_sender ?? body.defaultSender,
        adDisplayName: body.ad_display_name ?? body.adDisplayName,
      })
      res.json({ success: true, data: settings })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/sms/settings/aligo', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const settings = await deleteAligoSmsSettings(pool, scope)
      res.json({ success: true, data: settings })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/senders', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const rows = await listSmsSenders(pool, scope)
      res.json({ success: true, data: rows })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/senders', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const row = await createSmsSender(pool, scope, {
        senderNumber: body.sender_number ?? body.senderNumber,
        label: body.label,
        isDefault: body.is_default ?? body.isDefault,
      })
      res.json({ success: true, data: row })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/sms/senders/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const senderId = Number(req.params.id)
      const body = req.body ?? {}
      const row = await patchSmsSender(
        pool,
        { ...scope, senderId },
        {
          label: body.label,
          isDefault: body.is_default ?? body.isDefault,
          status: body.status,
        },
      )
      res.json({ success: true, data: row })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/sms/senders/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const senderId = Number(req.params.id)
      const result = await deleteSmsSender(pool, { ...scope, senderId })
      res.json({ success: true, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/senders/:id/test', requireAuth, ensureSmsModuleEnabled, ensureSmsRealSendEnabled, async (req, res) => {
    try {
      if (isStoreReviewOutboundMessagingBlocked(req.user)) {
        smsApiError(res, { status: 403, publicMessage: STORE_REVIEW_OUTBOUND_BLOCK_MESSAGE })
        return
      }
      const scope = await resolveSmsAuthContext(pool, req)
      const senderId = Number(req.params.id)
      const senders = await listSmsSenders(pool, scope)
      const sender = senders.find((s) => s.id === senderId)
      if (!sender) {
        res.status(404).json({ success: false, message: '발신번호를 찾을 수 없습니다.' })
        return
      }
      const body = req.body ?? {}
      const result = await testSmsSend(pool, scope, {
        senderNumber: sender.senderNumber,
        receiver: body.receiver ?? body.test_receiver ?? body.testReceiver,
        message: body.message ?? 'CRM 문자 연동 테스트입니다.',
      })
      res.json({ success: result.success, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/test-send', requireAuth, ensureSmsModuleEnabled, ensureSmsRealSendEnabled, async (req, res) => {
    try {
      if (isStoreReviewOutboundMessagingBlocked(req.user)) {
        smsApiError(res, { status: 403, publicMessage: STORE_REVIEW_OUTBOUND_BLOCK_MESSAGE })
        return
      }
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const result = await testSmsSend(pool, scope, {
        senderNumber: body.sender_number ?? body.senderNumber,
        receiver: body.receiver,
        message: body.message,
      })
      res.json({ success: result.success, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/balance', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const result = await getSmsBalance(pool, scope)
      res.json({ success: result.success, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/send', requireAuth, ensureSmsModuleEnabled, ensureSmsRealSendEnabled, async (req, res) => {
    try {
      if (isStoreReviewOutboundMessagingBlocked(req.user)) {
        smsApiError(res, { status: 403, publicMessage: STORE_REVIEW_OUTBOUND_BLOCK_MESSAGE })
        return
      }
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const result = await sendSingleSms(pool, scope, {
        senderNumber: body.sender_number ?? body.senderNumber,
        receiver: body.receiver,
        message: body.message,
        customerId: body.customer_id ?? body.customerId,
        messageType: body.message_type ?? body.messageType,
      })
      res.json({ success: result.success, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/campaigns', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const rows = await listSmsCampaigns(pool, scope, {
        limit: Number(req.query.limit ?? 50),
        offset: Number(req.query.offset ?? 0),
      })
      res.json({ success: true, data: rows })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/campaigns/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const row = await getSmsCampaign(pool, scope, Number(req.params.id))
      res.json({ success: true, data: row })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/campaigns/:id/progress', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const row = await getSmsCampaignProgress(pool, scope, Number(req.params.id))
      res.set('Cache-Control', 'no-store')
      res.json({ success: true, data: row })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/campaigns/:id/recipients', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const rows = await listSmsCampaignRecipients(pool, scope, Number(req.params.id))
      res.json({ success: true, data: rows })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/campaigns/preview', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const preview = await previewSmsCampaign(pool, scope, {
        senderNumber: body.sender_number ?? body.senderNumber,
        message: body.message,
        messageType: body.message_type ?? body.messageType,
        customerIds: body.customer_ids ?? body.customerIds,
        retryCampaignId: body.retry_campaign_id ?? body.retryCampaignId,
        filter: body.filter,
      })
      res.json({ success: true, data: preview })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/campaigns', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const created = await createSmsCampaign(pool, scope, {
        title: body.title,
        senderNumber: body.sender_number ?? body.senderNumber,
        message: body.message,
        messageType: body.message_type ?? body.messageType,
        customerIds: body.customer_ids ?? body.customerIds,
        retryCampaignId: body.retry_campaign_id ?? body.retryCampaignId,
        filter: body.filter,
        scheduledAt: body.scheduled_at ?? body.scheduledAt ?? null,
      })
      res.json({ success: true, data: created })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/campaigns/:id/send', requireAuth, ensureSmsModuleEnabled, ensureSmsRealSendEnabled, async (req, res) => {
    try {
      if (isStoreReviewOutboundMessagingBlocked(req.user)) {
        smsApiError(res, { status: 403, publicMessage: STORE_REVIEW_OUTBOUND_BLOCK_MESSAGE })
        return
      }
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const result = await sendSmsCampaignNow(pool, scope, Number(req.params.id), {
        previewConfirmed: body.preview_confirmed === true || body.previewConfirmed === true,
      })
      res.json({ success: true, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/campaigns/:id/cancel', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const result = await cancelSmsCampaign(pool, scope, Number(req.params.id))
      res.json({ success: true, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/history', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const rows = await listSmsCampaignHistory(pool, {
        tenantId: scope.tenantId,
        userId: scope.userId,
        limit: Number(req.query.limit ?? 50),
        offset: Number(req.query.offset ?? 0),
      })
      res.json({ success: true, data: rows })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/templates', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const rows = await listSmsTemplates(pool, scope)
      res.json({ success: true, data: rows })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/templates', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const row = await createSmsTemplate(pool, scope, {
        title: body.title,
        message: body.message,
        messageType: body.message_type ?? body.messageType,
      })
      res.status(201).json({ success: true, data: row })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/sms/templates/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const row = await updateSmsTemplate(pool, scope, Number(req.params.id), {
        title: body.title,
        message: body.message,
        messageType: body.message_type ?? body.messageType,
      })
      res.json({ success: true, data: row })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/sms/templates/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const result = await deleteSmsTemplate(pool, scope, Number(req.params.id))
      res.json({ success: true, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/opt-outs', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const rows = await listSmsOptOuts(pool, scope)
      res.json({ success: true, data: rows })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/opt-outs', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const row = await addSmsOptOut(pool, scope, {
        phone: body.phone,
        reason: body.reason,
      })
      res.status(201).json({ success: true, data: row })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/sms/opt-outs/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const result = await removeSmsOptOut(pool, scope, Number(req.params.id))
      res.json({ success: true, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/recipients/device-contact-labels', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const labels = await listSmsDeviceContactLabels(pool, scope)
      res.set('Cache-Control', 'no-store').json({ success: true, data: { labels } })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/recipients/customers', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const q = req.query ?? {}
      const data = await searchSmsRecipientCustomers(pool, scope, {
        search: q.search ?? q.keyword ?? q.q,
        gender: q.gender,
        sangnyeongDays: q.sangnyeongDays ?? q.sangnyeong_days,
        insuranceAgeFrom: q.insuranceAgeFrom ?? q.insurance_age_from,
        insuranceAgeTo: q.insuranceAgeTo ?? q.insurance_age_to,
        includeBlocked: q.includeBlocked ?? q.include_blocked,
        contractStatus: q.contractStatus,
        deviceContactLabel: q.deviceContactLabel,
      })
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/recipient-groups/ai/preview', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const text = String(req.body?.text ?? req.body?.query ?? '').trim()
      const result = await previewSmsAiRecipientGroup(
        pool,
        req,
        { text, contractStatus: req.body?.contractStatus, env: process.env },
        scope,
      )
      if (!result.ok) {
        res.status(result.status ?? 400).json({
          success: false,
          message: result.message,
          code: result.code,
          clarificationQuestion: result.clarificationQuestion ?? null,
          unsupportedField: result.unsupportedField ?? null,
        })
        return
      }
      res.json({ success: true, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/recipient-groups/ai/create', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const customerIds = Array.isArray(body.customerIds) ? body.customerIds : body.customer_ids
      const created = await createSmsAiRecipientGroup(pool, scope, {
        name: body.name,
        description: body.description,
        customerIds,
        previewToken: body.previewToken ?? body.preview_token,
        idempotencyKey: body.idempotencyKey ?? body.idempotency_key,
        env: process.env,
      })
      if (created.idempotent) {
        res.json({
          success: true,
          data: { idempotent: true, groupId: created.groupId },
        })
        return
      }
      res.status(201).json({ success: true, data: { idempotent: false, group: created.group } })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/recipient-groups', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const typeFilter = String(req.query?.type ?? '').trim()
      const rows = await listSmsRecipientGroups(pool, scope, {
        type: typeFilter || undefined,
        env: process.env,
      })
      res.json({ success: true, data: rows })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/recipient-groups', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const row = await createSmsRecipientGroup(pool, scope, {
        name: body.name,
        description: body.description,
        customerIds: body.customerIds ?? body.customer_ids,
      })
      res.status(201).json({ success: true, data: row })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/sms/recipient-groups/:groupId', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const body = req.body ?? {}
      const row = await updateSmsRecipientGroup(pool, scope, Number(req.params.groupId), {
        name: body.name,
        description: body.description,
        customerIds: body.customerIds ?? body.customer_ids,
      })
      res.json({ success: true, data: row })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/sms/recipient-groups/:groupId', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const result = await archiveSmsRecipientGroup(pool, scope, Number(req.params.groupId))
      res.json({ success: true, data: result })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/recipient-groups/:groupId/members', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const data = await loadSmsRecipientGroupMembers(pool, scope, Number(req.params.groupId))
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/scheduled', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const data = await listScheduledMessages(pool, scope)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/scheduled/:id/runs', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isSafeInteger(id) || id < 1) {
        res.status(400).json({ success: false, message: '잘못된 예약 ID입니다.', code: 'sms_scheduled_invalid_id' })
        return
      }
      const data = await listScheduledMessageRuns(pool, scope, id)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/scheduled', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const data = await createScheduledMessage(pool, scope, req.body ?? {})
      res.status(201).json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/sms/scheduled/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 예약 ID입니다.', code: 'sms_scheduled_invalid_id' })
        return
      }
      const data = await deleteScheduledMessage(pool, scope, id)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/sms/scheduled/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 예약 ID입니다.', code: 'sms_scheduled_invalid_id' })
        return
      }
      const data = await updateScheduledMessage(pool, scope, id, req.body ?? {})
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/scheduled/:id/run-now', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 예약 ID입니다.', code: 'sms_scheduled_invalid_id' })
        return
      }
      const data = await runScheduledMessageNow(pool, scope, id)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/scheduled/run-due', ensureScheduleRunnerSecret, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const data = await queueDueScheduledMessages(pool)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/automation-rules', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const data = await listAutomationRules(pool, scope)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/automation-rules', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const data = await createAutomationRule(pool, scope, req.body ?? {})
      res.status(201).json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/sms/automation-rules/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 규칙 ID입니다.', code: 'sms_automation_invalid_id' })
        return
      }
      const data = await updateAutomationRule(pool, scope, id, req.body ?? {})
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/sms/automation-rules/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 규칙 ID입니다.', code: 'sms_automation_invalid_id' })
        return
      }
      const data = await deleteAutomationRule(pool, scope, id)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/automation-rules/:id/preview', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 규칙 ID입니다.', code: 'sms_automation_invalid_id' })
        return
      }
      const data = await previewAutomationRule(pool, scope, id, {
        baseDate: req.body?.baseDate ?? req.body?.base_date ?? null,
      })
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/automation-rules/:id/run', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 규칙 ID입니다.', code: 'sms_automation_invalid_id' })
        return
      }
      const body = req.body ?? {}
      const data = await runAutomationRule(pool, scope, id, {
        baseDate: body.baseDate ?? body.base_date ?? null,
        realSend: body.realSend === true || body.real_send === true,
        runType: 'MANUAL',
      })
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/automation-runs', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const data = await listAutomationRunSummaries(pool, scope, {
        ruleId: req.query.ruleId ?? req.query.rule_id,
        dateFrom: req.query.dateFrom ?? req.query.date_from,
        dateTo: req.query.dateTo ?? req.query.date_to,
        status: req.query.status,
        limit: req.query.limit,
        offset: req.query.offset,
      })
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/ai-recurring-rules', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const data = await listAiRecurringRules(pool, scope)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/ai-recurring-rules', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const data = await createAiRecurringRule(pool, scope, req.body ?? {})
      res.status(201).json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/sms/ai-recurring-rules/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 규칙 ID입니다.', code: 'sms_ai_recurring_invalid_id' })
        return
      }
      const data = await updateAiRecurringRule(pool, scope, id, req.body ?? {})
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/sms/ai-recurring-rules/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 규칙 ID입니다.', code: 'sms_ai_recurring_invalid_id' })
        return
      }
      const data = await deleteAiRecurringRule(pool, scope, id)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/ai-recurring-rules/:id/preview', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 규칙 ID입니다.', code: 'sms_ai_recurring_invalid_id' })
        return
      }
      const data = await previewAiRecurringMessage(pool, scope, id, {
        baseDate: req.body?.baseDate,
        regenerate: req.body?.regenerate === true,
        draftConfig: req.body?.draftConfig,
        messageBody: req.body?.messageBody,
        pinNextOccurrenceBody: req.body?.pinNextOccurrenceBody === true,
      })
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/ai-recurring-rules/:id/run', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 규칙 ID입니다.', code: 'sms_ai_recurring_invalid_id' })
        return
      }
      const data = await runAiRecurringRuleOccurrence(pool, scope, id, {
        realSend: req.body?.realSend === true,
        runType: 'MANUAL',
        force: req.body?.force === true,
      })
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/ai-recurring-rules/:id/occurrences', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, message: '잘못된 규칙 ID입니다.', code: 'sms_ai_recurring_invalid_id' })
        return
      }
      const data = await listAiRecurringOccurrencesForRule(pool, scope, id)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/ai-recurring-occurrences/:id/approve-send', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const occurrenceId = Number(req.params.id)
      const messageBody = String(req.body?.messageBody ?? '').trim()
      if (!Number.isInteger(occurrenceId) || occurrenceId <= 0 || !messageBody) {
        res.status(400).json({ success: false, message: '승인 발송 정보가 올바르지 않습니다.', code: 'sms_ai_recurring_approve_invalid' })
        return
      }
      const data = await approveAndSendAiRecurringOccurrence(pool, scope, occurrenceId, {
        messageBody,
        realSend: req.body?.realSend === true,
        length: req.body?.length,
      })
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/ai-reference-materials', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const data = await listReferenceMaterialsForScope(pool, scope, {
        status: req.query.status,
        search: req.query.search,
      })
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/sms/ai-reference-materials/ingest', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const paste = String(req.body?.pasteText ?? req.body?.text ?? '')
      const data = await ingestReferencePaste(pool, scope, paste)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/sms/ai-reference-materials/:id/status', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      const data = await updateReferenceMaterialStatus(pool, scope, id, String(req.body?.status ?? ''))
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/sms/ai-reference-materials/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      const body = req.body ?? {}
      const data = await updateReferenceMaterialFields(pool, scope, id, {
        insurer: body.insurer,
        product: body.product,
        topic: body.topic,
        category: body.category,
        keywords: body.keywords,
        summary: body.summary,
        customerUsableInfo: body.customerUsableInfo ?? body.customer_usable_info,
        effectiveFrom: body.effectiveFrom ?? body.effective_from,
        effectiveTo: body.effectiveTo ?? body.effective_to,
      })
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/sms/ai-reference-materials/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const id = Number(req.params.id)
      const data = await softDeleteReferenceMaterial(pool, scope, id)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/sms/automation-runs/:id', requireAuth, ensureSmsModuleEnabled, async (req, res) => {
    try {
      const scope = await resolveSmsAuthContext(pool, req)
      const runId = Number(req.params.id)
      if (!Number.isInteger(runId) || runId <= 0) {
        res.status(400).json({ success: false, message: '잘못된 실행 ID입니다.', code: 'sms_automation_run_invalid_id' })
        return
      }
      const data = await getAutomationRunSummaryDetail(pool, scope, runId)
      res.json({ success: true, data })
    } catch (e) {
      if (e?.status) {
        smsApiError(res, e)
        return
      }
      handleDbError(e, req, res)
    }
  })
}
