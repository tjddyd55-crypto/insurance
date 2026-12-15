import { loadConfirmedRetrySources } from './smsRetryPolicy.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import {
  getSangnyeongDday,
  kstTodayCalendarDate,
  normalizeCustomerGender,
  resolveCustomerInsuranceMetrics,
} from '../../shared/customerInsuranceMetrics.js'
import { assertSmsRealSendAllowed } from './smsModuleConfig.js'
import { loadSmsAgentProfile, formatKstDateLabel } from './smsAgentProfile.js'
import { composeAdvertisementSmsMessage, renderSmsTemplate, renderSmsTemplateDetailed, resolveMessageType } from './smsMessageUtils.js'
import { isValidKoreanMobilePhone, normalizeSenderNumber, normalizeSmsPhone } from './smsPhone.js'
import { resolveSmsProvider } from './smsProviderFactory.js'
import {
  evaluateMarketingSmsRecipientSkip,
  resolveMarketingSmsSkipAtSend,
} from './smsMarketingSendability.js'
import { assertOwnedSenderNumber, assertCustomerOwnedByScope, loadOptOutPhoneSet } from './smsScope.js'
import { loadDecryptedAligoCredentials } from './smsSettingsService.js'

/**
 * @typedef {Object} CampaignTargetInput
 * @property {number[]} [customerIds]
 * @property {{ search?: string; tag?: string }} [filter]
 */

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {CampaignTargetInput} input
 */
async function loadCampaignTargetCustomers(executor, scope, input) {
  if (Array.isArray(input.customerIds)) {
    const r = await systemQuery(
      executor,
      `
      SELECT c.id, c.name, c.phone, c.gender, c.ssn, c.insurance_age, c.next_age_date, c.birth_date, c.sms_opt_out
      FROM customers c
      INNER JOIN users u ON u.id = c.user_id
      INNER JOIN tenants t ON t.legacy_ga_id = u.ga_id
      WHERE c.user_id = $1
        AND t.id = $2
        AND c.id = ANY($3::int[])
        AND c.deleted_at IS NULL
      `,
      [scope.userId, scope.tenantId, input.customerIds],
    )
    return r.rows
  }
  const search = String(input.filter?.search ?? '').trim()
  const values = [scope.userId, scope.tenantId]
  let searchSql = ''
  if (search) {
    values.push(`%${search}%`)
    searchSql = ` AND (c.name ILIKE $3 OR c.phone ILIKE $3)`
  }
  const r = await systemQuery(
    executor,
    `
    SELECT c.id, c.name, c.phone, c.gender, c.ssn, c.insurance_age, c.next_age_date, c.birth_date, c.sms_opt_out
    FROM customers c
    INNER JOIN users u ON u.id = c.user_id
    INNER JOIN tenants t ON t.legacy_ga_id = u.ga_id
    WHERE c.user_id = $1 AND t.id = $2
      AND c.deleted_at IS NULL AND c.contract_status = 'CONTRACTED'
    ${searchSql}
    ORDER BY c.id ASC
    LIMIT 5000
    `,
    values,
  )
  return r.rows
}

function buildRecipientSnapshot(row, today = kstTodayCalendarDate()) {
  const metrics = resolveCustomerInsuranceMetrics(row, today)
  const gender = normalizeCustomerGender(row.gender)
  const sangnyeongDday = metrics.maturityYmd ? getSangnyeongDday(metrics.maturityYmd, today) : null
  let birthDateSnapshot = metrics.birthDateYmd || null
  if (!birthDateSnapshot && row.birth_date) {
    const d = row.birth_date instanceof Date ? row.birth_date : new Date(row.birth_date)
    if (!Number.isNaN(d.getTime())) {
      birthDateSnapshot = d.toISOString().slice(0, 10)
    }
  }
  return {
    customerNameSnapshot: String(row.name ?? ''),
    phoneSnapshot: normalizeSmsPhone(row.phone) || '',
    genderSnapshot: gender ?? '',
    birthDateSnapshot,
    insuranceAgeSnapshot: metrics.insuranceAge,
    sangnyeongDdaySnapshot: sangnyeongDday,
  }
}

async function insertSmsRecipientRow(
  executor,
  {
    tenantId,
    campaignId,
    row,
    message,
    status,
    skipReason = null,
    snapshot,
    retrySourceRecipientId = null,
  },
) {
  await systemQuery(
    executor,
    `
    INSERT INTO sms_recipients (
      tenant_id, campaign_id, customer_id, phone, customer_name, message, status, skip_reason,
      customer_name_snapshot, phone_snapshot, gender_snapshot, birth_date_snapshot,
      insurance_age_snapshot, sangnyeong_dday_snapshot, retry_source_recipient_id
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
    `,
    [
      tenantId,
      campaignId,
      Number(row.id),
      snapshot.phoneSnapshot || normalizeSmsPhone(row.phone) || '',
      snapshot.customerNameSnapshot,
      message,
      status,
      skipReason,
      snapshot.customerNameSnapshot,
      snapshot.phoneSnapshot,
      snapshot.genderSnapshot,
      snapshot.birthDateSnapshot,
      snapshot.insuranceAgeSnapshot,
      snapshot.sangnyeongDdaySnapshot,
      retrySourceRecipientId,
    ],
  )
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {{
 *   senderNumber: string;
 *   message: string;
 *   messageType?: 'info' | 'ad';
 *   customerIds?: number[];
 *   filter?: { search?: string };
 *   title?: string;
 * }} input
 */
export async function previewSmsCampaign(executor, scope, input) {
  const senderNumber = normalizeSenderNumber(input.senderNumber)
  const messageTemplate = String(input.message ?? '').trim()
  if (!senderNumber) {
    const err = new Error('sms_sender_invalid')
    err.status = 400
    err.publicMessage = '발신번호를 선택해 주세요.'
    throw err
  }
  if (!messageTemplate) {
    const err = new Error('sms_message_empty')
    err.status = 400
    err.publicMessage = '메시지를 입력해 주세요.'
    throw err
  }
  await assertOwnedSenderNumber(executor, {
    tenantId: scope.tenantId,
    userId: scope.userId,
    senderNumber,
    requireVerified: true,
  })

  const messageType = input.messageType === 'ad' ? 'ad' : 'info'
  let adDisplayName = ''
  if (messageType === 'ad') {
    const creds = await loadDecryptedAligoCredentials(executor, scope)
    adDisplayName = String(creds.adDisplayName ?? '').trim()
    if (!adDisplayName) {
      const err = new Error('sms_ad_display_name_required')
      err.status = 400
      err.publicMessage = '광고 표시명을 문자 설정에서 입력해 주세요.'
      throw err
    }
  }

  if (input.retryCampaignId != null) await loadConfirmedRetrySources(executor, scope, input.retryCampaignId, input.customerIds)
  const customers = await loadCampaignTargetCustomers(executor, scope, input)
  const agent = await loadSmsAgentProfile(executor, scope.userId)
  const referenceDate = input.scheduledAt
    ? formatKstDateLabel(input.scheduledAt)
    : formatKstDateLabel(new Date())
  const templateContext = {
    agentName: agent.agentName,
    agentPhone: agent.agentPhone,
    referenceDate,
    dDayLabel: '당일',
  }
  const skipCounts = {
    no_phone: 0,
    invalid_phone: 0,
    duplicate_phone: 0,
    opt_out: 0,
    customer_sms_opt_out: 0,
    variable_missing: 0,
  }
  /** @type {Array<{ customerId: number; customerName: string; phone: string; sampleMessage: string }>} */
  const sendable = []
  const seenPhones = new Set()
  const allPhones = customers.map((row) => normalizeSmsPhone(row.phone)).filter(Boolean)
  const optOutSet = await loadOptOutPhoneSet(executor, { tenantId: scope.tenantId, phones: allPhones })

  for (const row of customers) {
    const eligibility = evaluateMarketingSmsRecipientSkip({
      phone: row.phone,
      customer: row,
      optOutPhoneSet: optOutSet,
    })
    const phone = eligibility.phone
    if (eligibility.skipReason === 'no_phone') {
      skipCounts.no_phone += 1
      continue
    }
    if (eligibility.skipReason === 'invalid_phone') {
      skipCounts.invalid_phone += 1
      continue
    }
    if (seenPhones.has(phone)) {
      skipCounts.duplicate_phone += 1
      continue
    }
    if (eligibility.skipReason === 'customer_sms_opt_out') {
      skipCounts.customer_sms_opt_out += 1
      continue
    }
    if (eligibility.skipReason === 'opt_out') {
      skipCounts.opt_out += 1
      continue
    }
    const customerName = String(row.name ?? '').trim()
    const rendered = renderSmsTemplateDetailed(messageTemplate, {
      customerName,
      ...templateContext,
    })
    if (rendered.missingVariables.length > 0) {
      skipCounts.variable_missing = (skipCounts.variable_missing ?? 0) + 1
      continue
    }
    const renderedBody = rendered.messageBody
    seenPhones.add(phone)
    let sampleMessage = renderedBody
    if (messageType === 'ad') {
      const composed = composeAdvertisementSmsMessage({
        body: renderedBody,
        adDisplayName,
      })
      sampleMessage = composed.ok ? composed.message : renderedBody
    }
    sendable.push({
      customerId: Number(row.id),
      customerName,
      phone,
      sampleMessage,
    })
  }

  const transportCounts = { SMS: 0, LMS: 0 }
  for (const recipient of sendable) transportCounts[resolveMessageType(recipient.sampleMessage)] += 1
  const previewTypeSource = sendable.find((r) => resolveMessageType(r.sampleMessage) === 'LMS')?.sampleMessage ?? sendable[0]?.sampleMessage ?? messageTemplate

  return {
    senderNumber,
    messageTypeDetected: resolveMessageType(previewTypeSource),
    transportCounts,
    sendableCount: sendable.length,
    skippedCount: Object.values(skipCounts).reduce((a, b) => a + b, 0),
    skipReasonCounts: skipCounts,
    samples: sendable.slice(0, 5),
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {{
 *   title?: string;
 *   senderNumber: string;
 *   message: string;
 *   messageType?: 'info' | 'ad';
 *   customerIds?: number[];
 *   filter?: { search?: string };
 *   scheduledAt?: string | null;
 * }} input
 */
export async function createSmsCampaign(executor, scope, input) {
  const preview = await previewSmsCampaign(executor, scope, input)
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null
  if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
    const err = new Error('sms_schedule_invalid')
    err.status = 400
    err.publicMessage = '예약 시간 형식이 올바르지 않습니다.'
    throw err
  }
  if (scheduledAt && scheduledAt.getTime() <= Date.now()) {
    const err = new Error('sms_schedule_past')
    err.status = 400
    err.publicMessage = '예약 시간은 현재보다 이후여야 합니다.'
    throw err
  }

  const retrySources = input.retryCampaignId != null ? await loadConfirmedRetrySources(executor, scope, input.retryCampaignId, input.customerIds) : null
  const customers = await loadCampaignTargetCustomers(executor, scope, input)
  if (preview.sendableCount === 0) { const err = new Error('sms_no_sendable'); err.status = 400; err.publicMessage = '발송 가능한 고객이 없습니다.'; throw err }
  const messageTemplate = String(input.message ?? '').trim()
  const messageType = input.messageType === 'ad' ? 'ad' : 'info'
  const title = String(input.title ?? '').trim() || '단체문자'
  const status = scheduledAt ? 'scheduled' : 'draft'
  const agent = await loadSmsAgentProfile(executor, scope.userId)
  const referenceDate = scheduledAt ? formatKstDateLabel(scheduledAt) : formatKstDateLabel(new Date())
  const templateContext = {
    agentName: agent.agentName,
    agentPhone: agent.agentPhone,
    referenceDate,
    dDayLabel: '당일',
  }

  const campaignIns = await systemQuery(
    executor,
    `
    INSERT INTO sms_campaigns (
      tenant_id, user_id, title, message, message_type, sender_number,
      target_count, success_count, fail_count, skipped_count, status, scheduled_at, preview_validated_at
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 0, $8, $9, $10, NOW())
    RETURNING id
    `,
    [
      scope.tenantId,
      scope.userId,
      title,
      messageTemplate,
      messageType,
      preview.senderNumber,
      preview.sendableCount,
      preview.skippedCount,
      status,
      scheduledAt,
    ],
  )
  const campaignId = Number(campaignIns.rows[0].id)

  const seenPhones = new Set()
  const optOutSet = await loadOptOutPhoneSet(executor, {
    tenantId: scope.tenantId,
    phones: customers.map((c) => normalizeSmsPhone(c.phone)).filter(Boolean),
  })

  for (const row of customers) {
    const eligibility = evaluateMarketingSmsRecipientSkip({
      phone: row.phone,
      customer: row,
      optOutPhoneSet: optOutSet,
    })
    const phone = eligibility.phone
    const snapshot = buildRecipientSnapshot(row)
    let skipReason = eligibility.skipReason
    if (!skipReason && seenPhones.has(phone)) {
      skipReason = 'duplicate_phone'
    }
    const rendered = renderSmsTemplateDetailed(messageTemplate, {
      customerName: snapshot.customerNameSnapshot,
      ...templateContext,
    })
    const renderedMessage = rendered.messageBody
    if (!skipReason && rendered.missingVariables.length > 0) {
      skipReason = 'variable_missing'
    }
    if (skipReason) {
      await insertSmsRecipientRow(executor, {
        tenantId: scope.tenantId,
        campaignId,
        row,
        message: renderedMessage,
        status: 'skipped',
        skipReason,
        snapshot,
      })
      continue
    }
    seenPhones.add(phone)
    await insertSmsRecipientRow(executor, {
      tenantId: scope.tenantId,
      campaignId,
      row,
      message: renderedMessage,
      status: 'pending',
      snapshot,
      retrySourceRecipientId: retrySources?.get(Number(row.id)) ?? null,
    })
  }

  return { campaignId, status, scheduledAt, preview }
}

export async function getSmsCampaign(executor, scope, campaignId) {
  const r = await systemQuery(
    executor,
    `
    SELECT id, title, message, message_type, sender_number, target_count, success_count,
           fail_count, skipped_count, status, scheduled_at, sent_at, created_at, updated_at
    FROM sms_campaigns
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3
    LIMIT 1
    `,
    [campaignId, scope.tenantId, scope.userId],
  )
  if (r.rowCount === 0) {
    const err = new Error('sms_campaign_not_found')
    err.status = 404
    throw err
  }
  const row = r.rows[0]
  return {
    id: Number(row.id),
    title: String(row.title ?? ''),
    message: String(row.message ?? ''),
    messageType: String(row.message_type),
    senderNumber: String(row.sender_number),
    targetCount: Number(row.target_count ?? 0),
    successCount: Number(row.success_count ?? 0),
    failCount: Number(row.fail_count ?? 0),
    skippedCount: Number(row.skipped_count ?? 0),
    status: String(row.status),
    scheduledAt: row.scheduled_at ?? null,
    sentAt: row.sent_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Read-only progress from persisted recipient results, scoped to the owner. */
export async function getSmsCampaignProgress(executor, scope, campaignId) {
  const result = await systemQuery(executor, `
    SELECT c.id, c.status, c.target_count, c.skipped_count,
      COUNT(r.id)::int AS recipient_count,
      COUNT(r.id) FILTER (WHERE r.status = 'success')::int AS accepted_count,
      COUNT(r.id) FILTER (WHERE r.status = 'failed')::int AS failed_count,
      COUNT(r.id) FILTER (WHERE r.status = 'skipped')::int AS excluded_count
    FROM sms_campaigns c
    LEFT JOIN sms_recipients r ON r.campaign_id = c.id AND r.tenant_id = c.tenant_id
    WHERE c.id = $1 AND c.tenant_id = $2 AND c.user_id = $3
    GROUP BY c.id, c.status, c.target_count, c.skipped_count
  `, [campaignId, scope.tenantId, scope.userId])
  if (!result.rowCount) {
    const err = new Error('sms_campaign_not_found')
    err.status = 404
    throw err
  }
  const row = result.rows[0]
  const acceptedCount = Number(row.accepted_count)
  const failedCount = Number(row.failed_count)
  const excludedCount = Number(row.excluded_count)
  const totalCount = Math.max(Number(row.recipient_count), Number(row.target_count), acceptedCount + failedCount + excludedCount)
  const processedCount = acceptedCount + failedCount + excludedCount
  return { id: Number(row.id), status: String(row.status), totalCount, processedCount,
    acceptedCount, failedCount, excludedCount, pendingCount: totalCount - processedCount }
}

export async function listSmsCampaigns(executor, scope, { limit = 50, offset = 0 } = {}) {
  const r = await systemQuery(
    executor,
    `
    SELECT id, title, message, message_type, sender_number, target_count, success_count,
           fail_count, skipped_count, status, scheduled_at, sent_at, created_at, updated_at
    FROM sms_campaigns
    WHERE tenant_id = $1 AND user_id = $2
    ORDER BY created_at DESC
    LIMIT $3 OFFSET $4
    `,
    [scope.tenantId, scope.userId, Math.min(limit, 200), Math.max(offset, 0)],
  )
  return r.rows.map((row) => ({
    id: Number(row.id),
    title: String(row.title ?? ''),
    message: String(row.message ?? ''),
    messageType: String(row.message_type),
    senderNumber: String(row.sender_number),
    targetCount: Number(row.target_count ?? 0),
    successCount: Number(row.success_count ?? 0),
    failCount: Number(row.fail_count ?? 0),
    skippedCount: Number(row.skipped_count ?? 0),
    status: String(row.status),
    scheduledAt: row.scheduled_at ?? null,
    sentAt: row.sent_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

export async function cancelSmsCampaign(executor, scope, campaignId) {
  const r = await systemQuery(
    executor,
    `
    UPDATE sms_campaigns
    SET status = 'canceled', updated_at = NOW()
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND status IN ('draft', 'scheduled')
    RETURNING id, status
    `,
    [campaignId, scope.tenantId, scope.userId],
  )
  if (r.rowCount === 0) {
    const err = new Error('sms_campaign_cancel_not_allowed')
    err.status = 400
    err.publicMessage = '취소할 수 없는 캠페인입니다.'
    throw err
  }
  return { id: Number(r.rows[0].id), status: String(r.rows[0].status) }
}

export async function sendSmsCampaignNow(executor, scope, campaignId, input = {}) {
  assertSmsRealSendAllowed()

  if (!input.scheduledRun && input.previewConfirmed !== true) {
    const err = new Error('sms_campaign_preview_required')
    err.status = 400
    err.publicMessage = '단체문자 발송 전 미리보기 확인이 필요합니다.'
    throw err
  }

  const campaign = await getSmsCampaign(executor, scope, campaignId)
  if (campaign.status === 'canceled') {
    const err = new Error('sms_campaign_canceled')
    err.status = 400
    err.publicMessage = '취소된 캠페인은 발송할 수 없습니다.'
    throw err
  }
  if (campaign.status === 'scheduled') {
    const err = new Error('sms_campaign_scheduled')
    err.status = 400
    err.publicMessage =
      '예약 캠페인은 자동 발송 worker 준비 전입니다. 저장된 예약 캠페인은 발송 전 취소할 수 있습니다.'
    throw err
  }
  if (['sending', 'completed'].includes(campaign.status)) {
    const err = new Error('sms_campaign_already_sent')
    err.status = 400
    err.publicMessage = '이미 발송 중이거나 완료된 캠페인입니다.'
    throw err
  }

  const lock = await systemQuery(
    executor,
    `
    UPDATE sms_campaigns
    SET status = 'sending', updated_at = NOW()
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND status = 'draft'
    RETURNING id, preview_validated_at
    `,
    [campaignId, scope.tenantId, scope.userId],
  )
  if (lock.rowCount === 0) {
    const err = new Error('sms_campaign_send_locked')
    err.status = 409
    err.publicMessage = '캠페인을 발송할 수 없습니다. 이미 처리 중이거나 미리보기 검증이 없습니다.'
    throw err
  }
  if (!lock.rows[0]?.preview_validated_at) {
    const err = new Error('sms_campaign_preview_missing')
    err.status = 400
    err.publicMessage = '미리보기 검증 없이 생성된 캠페인은 발송할 수 없습니다.'
    throw err
  }

  await assertOwnedSenderNumber(executor, {
    tenantId: scope.tenantId,
    userId: scope.userId,
    senderNumber: campaign.senderNumber,
    requireVerified: true,
  })
  const creds = await loadDecryptedAligoCredentials(executor, scope)
  const provider = resolveSmsProvider()

  const pending = await systemQuery(
    executor,
    `
    SELECT id, phone, message, customer_id, retry_source_recipient_id
    FROM sms_recipients
    WHERE campaign_id = $1 AND tenant_id = $2 AND status = 'pending'
    ORDER BY id ASC
    `,
    [campaignId, scope.tenantId],
  )

  const optOutSet = await loadOptOutPhoneSet(executor, {
    tenantId: scope.tenantId,
    phones: pending.rows.map((row) => normalizeSmsPhone(row.phone)).filter(Boolean),
  })

  let successCount = 0
  let failCount = 0
  let skippedDuringSend = 0

  for (const row of pending.rows) {
    const phone = normalizeSmsPhone(row.phone)
    if (!phone || !isValidKoreanMobilePhone(phone)) {
      skippedDuringSend += 1
      await systemQuery(
        executor,
        `UPDATE sms_recipients SET status = 'skipped', skip_reason = 'invalid_phone' WHERE id = $1 AND status = 'pending'`,
        [row.id],
      )
      continue
    }
    const sendSkip = await resolveMarketingSmsSkipAtSend(executor, scope, {
      phone,
      customerId: row.customer_id,
      optOutPhoneSet: optOutSet,
    })
    if (!sendSkip.sendable) {
      skippedDuringSend += 1
      await systemQuery(
        executor,
        `UPDATE sms_recipients SET status = 'skipped', skip_reason = $2 WHERE id = $1 AND status = 'pending'`,
        [row.id, sendSkip.skipReason ?? 'opt_out'],
      )
      continue
    }
    if (row.customer_id != null) {
      try {
        await assertCustomerOwnedByScope(executor, {
          tenantId: scope.tenantId,
          userId: scope.userId,
          customerId: Number(row.customer_id),
        })
      } catch {
        skippedDuringSend += 1
        await systemQuery(
          executor,
          `UPDATE sms_recipients SET status = 'skipped', skip_reason = 'customer_scope' WHERE id = $1 AND status = 'pending'`,
          [row.id],
        )
        continue
      }
    }

    let messageToSend = String(row.message)
    if (campaign.messageType === 'ad') {
      const composed = composeAdvertisementSmsMessage({
        body: messageToSend,
        adDisplayName: creds.adDisplayName,
      })
      if (!composed.ok) {
        failCount += 1
        await systemQuery(
          executor,
          `
          UPDATE sms_recipients
          SET status = 'failed', fail_reason = $2
          WHERE id = $1 AND status = 'pending'
          `,
          [row.id, composed.publicMessage],
        )
        continue
      }
      messageToSend = composed.message
    }

    if (row.retry_source_recipient_id != null) {
      const claim = await systemQuery(executor, `UPDATE sms_recipients SET retry_claimed_at = NOW() WHERE id = $1 AND tenant_id = $2 AND status = 'failed' AND provider_message_id IS NULL AND retry_claimed_at IS NULL AND COALESCE(fail_reason, '') !~* '(network|timeout|통신|시간 초과|응답 없음)' RETURNING id`, [row.retry_source_recipient_id, scope.tenantId])
      if (!claim.rowCount) {
        skippedDuringSend += 1
        await systemQuery(executor, `UPDATE sms_recipients SET status = 'skipped', skip_reason = 'retry_already_claimed' WHERE id = $1 AND status = 'pending'`, [row.id])
        continue
      }
    }
    const sendResult = await provider.send({
      to: phone,
      from: campaign.senderNumber,
      message: messageToSend,
      messageType: resolveMessageType(messageToSend),
      providerUserId: creds.providerUserId,
      apiKey: creds.apiKey,
      requestId: `campaign:${campaignId}:recipient:${row.id}`,
    })
    if (sendResult.success) {
      successCount += 1
      await systemQuery(
        executor,
        `
        UPDATE sms_recipients
        SET status = 'success', provider_message_id = $2, sent_at = NOW(), transport_type = $3
        WHERE id = $1 AND status = 'pending'
        `,
        [row.id, sendResult.providerMessageId ?? null, resolveMessageType(messageToSend)],
      )
    } else {
      failCount += 1
      await systemQuery(
        executor,
        `
        UPDATE sms_recipients
        SET status = 'failed', fail_reason = $2, transport_type = $3, provider_rejection_confirmed = $4
        WHERE id = $1 AND status = 'pending'
        `,
        [row.id, `${sendResult.errorMessage ?? '발송 실패'}${sendResult.errorCode ? ` (${sendResult.errorCode})` : ''}`, resolveMessageType(messageToSend), sendResult.rejectionConfirmed === true],
      )
    }
  }

  const finalStatus = failCount > 0 && successCount === 0 ? 'failed' : 'completed'
  await systemQuery(
    executor,
    `
    UPDATE sms_campaigns
    SET success_count = $2,
        fail_count = $3,
        skipped_count = skipped_count + $4,
        status = $5,
        sent_at = NOW(),
        updated_at = NOW()
    WHERE id = $1
    `,
    [campaignId, successCount, failCount, skippedDuringSend, finalStatus],
  )

  return getSmsCampaign(executor, scope, campaignId)
}
