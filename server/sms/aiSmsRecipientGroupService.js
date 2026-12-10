import { assertCustomerOwnedByScope } from './smsScope.js'
import { createSmsRecipientGroup } from './smsRecipientGroupService.js'
import { parseAiSmsGroupNaturalLanguage } from './parseAiSmsGroupNaturalLanguage.js'
import {
  buildDefaultAiSmsGroupName,
  formatAiSmsGroupConditionLines,
} from './formatAiSmsGroupConditions.js'
import {
  createAiSmsGroupPreviewToken,
  rememberAiSmsGroupIdempotency,
  resolveAiSmsGroupIdempotency,
  verifyAiSmsGroupPreviewToken,
} from './aiSmsGroupPreviewToken.js'
import { searchSmsCustomersBySemanticQuery, summarizeSmsAiGroupCustomers } from './semanticSmsCustomerSearch.js'
import { applyAiSmsGroupMedicalFilter } from './applyAiSmsGroupMedicalFilter.js'
import { loadSmsRecipientCustomersByIds } from './smsRecipientSearchService.js'
import {
  resolveAiSmsGroupSaveCustomerIds,
  sendableIdsForPreviewToken,
} from './aiSmsGroupSendableSelection.js'
import { getKstDateString } from '../../shared/dateTimeKst.js'
import { compileAiSmsGroupQuery } from './aiSmsGroupQueryCompile.js'
import { convertAbsoluteDatesToRelativeForStorage } from './aiSmsGroupRelativeDates.js'
import { SMS_AI_GROUP_CREATION_DESCRIPTION } from './aiSmsGroupConstants.js'

/**
 * @param {import('pg').Pool} pool
 * @param {import('express').Request} req
 * @param {{ text: string; env?: object }} input
 */
export async function previewSmsAiRecipientGroup(pool, req, input, scope) {
  const contractStatus = input.contractStatus ?? 'CONTRACTED'
  if (!['CONTRACTED', 'UNCONTRACTED', 'ALL'].includes(contractStatus)) {
    return { ok: false, code: 'INVALID_CONTRACT_STATUS', status: 400, message: '고객 계약 구분이 올바르지 않습니다.' }
  }
  const parsed = await parseAiSmsGroupNaturalLanguage({ text: input.text, env: input.env })
  if (!parsed.ok) {
    return {
      ok: false,
      code: parsed.code,
      message: parsed.message,
      status: parsed.status ?? 400,
    }
  }

  const body = parsed.parsed
  if (body.requiresClarification) {
    return {
      ok: false,
      code: 'CLARIFICATION_REQUIRED',
      status: 409,
      message: String(body.clarificationQuestion ?? '조건을 조금 더 구체적으로 말씀해 주세요.'),
      clarificationQuestion: body.clarificationQuestion ?? null,
    }
  }

  const todayYmd = getKstDateString()
  const compiled = compileAiSmsGroupQuery(body.customerQuery, {
    nlText: input.text,
    todayYmd,
    env: input.env ?? process.env,
    unsupportedField: body.customerQuery?.unsupportedField ?? null,
  })
  if (!compiled.ok) {
    return {
      ok: false,
      code: compiled.code,
      status: compiled.status ?? 400,
      message: compiled.message,
      unsupportedField: compiled.unsupportedField ?? null,
    }
  }

  const search = await searchSmsCustomersBySemanticQuery(pool, req, {
    customerQueryAst: compiled.searchAst,
    contractStatus,
  })
  if (search.blocked) {
    return {
      ok: false,
      code: 'ACCESS_DENIED',
      status: 403,
      message: '고객 조회 권한이 없습니다.',
    }
  }

  let matchedCustomerIds = search.customerIds
  let medicalMeta = null
  if (compiled.medicalFilter) {
    const partitioned = await applyAiSmsGroupMedicalFilter(pool, scope, search.customerIds)
    medicalMeta = {
      classificationCounts: partitioned.medicalClassificationCounts,
      needsReviewCustomerIds: partitioned.needsReviewIds,
    }
    const allowed = new Set(partitioned.notRecordedIds)
    matchedCustomerIds = search.customerIds.filter((id) => allowed.has(id))
  }

  const appliedConditions = formatAiSmsGroupConditionLines(compiled.validatedAst, {
    ageBasisNote: body.ageBasisNote,
  })

  appliedConditions.push({ CONTRACTED: '계약고객', UNCONTRACTED: '미계약고객', ALL: '계약·미계약 전체' }[contractStatus])

  if (matchedCustomerIds.length === 0) {
    return {
      ok: true,
      status: 200,
      empty: true,
      appliedConditions,
      medicalClassificationCounts: medicalMeta?.classificationCounts ?? null,
      needsReviewCount: medicalMeta?.needsReviewCustomerIds?.length ?? 0,
      needsReviewCustomers: [],
      totalCount: 0,
      sendableCount: 0,
      restrictedCount: 0,
      suggestedGroupName: buildDefaultAiSmsGroupName(compiled.validatedAst, body.suggestedGroupName),
      customers: [],
      previewToken: null,
      capped: false,
    }
  }

  const summary = await summarizeSmsAiGroupCustomers(pool, scope, matchedCustomerIds)
  let needsReviewCustomers = []
  if (medicalMeta?.needsReviewCustomerIds?.length) {
    needsReviewCustomers = await loadSmsRecipientCustomersByIds(pool, scope, medicalMeta.needsReviewCustomerIds)
  }
  const sendableCustomerIds = sendableIdsForPreviewToken(summary.customers)

  const storageCustomerQuery = convertAbsoluteDatesToRelativeForStorage(
    compiled.searchAst,
    input.text,
    todayYmd,
  )
  const querySavePayload = {
    sourceText: input.text,
    parsedAtYmd: todayYmd,
    ageBasisNote: body.ageBasisNote ?? null,
    appliedConditions,
    aiQuery: {
      version: 1,
      parsedAtYmd: todayYmd,
      customerQuery: storageCustomerQuery,
      contractStatus,
      medicalFilter: compiled.medicalFilter ?? null,
      ageBasisNote: body.ageBasisNote ?? null,
    },
  }

  const preview = createAiSmsGroupPreviewToken(
    {
      userId: scope.userId,
      tenantId: scope.tenantId,
      customerIds: sendableCustomerIds,
      querySavePayload,
    },
    input.env,
  )

  return {
    ok: true,
    status: 200,
    empty: false,
    appliedConditions,
    totalCount: compiled.medicalFilter ? matchedCustomerIds.length : search.total,
    semanticMatchCount: search.total,
    medicalClassificationCounts: medicalMeta?.classificationCounts ?? null,
    needsReviewCount: needsReviewCustomers.length,
    needsReviewCustomers,
    listedCount: summary.totalCount,
    sendableCount: summary.sendableCount,
    restrictedCount: summary.restrictedCount,
    suggestedGroupName: buildDefaultAiSmsGroupName(compiled.validatedAst, body.suggestedGroupName),
    customers: summary.customers,
    previewToken: preview.token,
    capped: Boolean(search.capped),
    cappedMessage: search.capped
      ? `조건에 맞는 고객 ${search.total}명 중 ${matchedCustomerIds.length}명의 발송 여부를 확인했습니다.`
      : null,
    parserUsage: parsed.usage ?? null,
  }
}

function aiGroupSaveRejectionMessage(code) {
  if (code === 'SMS_AI_GROUP_RESTRICTED') {
    return '발송 제한 고객은 그룹에 넣을 수 없습니다. 조건을 다시 분석해 주세요.'
  }
  if (code === 'SMS_AI_GROUP_NOT_ACCESSIBLE') {
    return '선택한 고객을 확인할 수 없습니다. 조건을 다시 분석해 주세요.'
  }
  return '그룹에 넣을 고객이 없습니다. 조건을 확인해 주세요.'
}

/**
 * @param {import('pg').Pool} pool
 * @param {{ tenantId: number; userId: string }} scope
 * @param {{ name: string; description?: string; customerIds: number[]; previewToken: string; idempotencyKey?: string; env?: object }} input
 */
export async function createSmsAiRecipientGroup(pool, scope, input) {
  const name = String(input.name ?? '').trim()
  if (!name) {
    const err = new Error('sms_ai_group_name_required')
    err.status = 400
    err.publicMessage = '그룹명을 입력해 주세요.'
    throw err
  }

  const idempotencyKey = String(input.idempotencyKey ?? '').trim()
  const priorId = resolveAiSmsGroupIdempotency(scope, idempotencyKey)
  if (priorId != null) {
    return { idempotent: true, groupId: priorId }
  }

  const customerIds = [...new Set((input.customerIds ?? []).map((id) => Number(id)).filter((id) => id > 0))]
  if (customerIds.length === 0) {
    const err = new Error('sms_ai_group_empty')
    err.status = 400
    err.publicMessage = '그룹에 넣을 고객이 없습니다. 조건을 확인해 주세요.'
    throw err
  }

  const verified = verifyAiSmsGroupPreviewToken(
    input.previewToken,
    {
      userId: scope.userId,
      tenantId: scope.tenantId,
      customerIds,
    },
    input.env,
  )
  if (!verified.ok) {
    const err = new Error(verified.code)
    err.status = 400
    err.publicMessage = verified.message
    throw err
  }

  const savePayload = verified.querySavePayload
  if (!savePayload?.aiQuery?.customerQuery) {
    const err = new Error('preview_query_missing')
    err.status = 400
    err.publicMessage = '미리보기 조건이 만료되었습니다. 조건을 다시 분석해 주세요.'
    throw err
  }

  for (const customerId of customerIds) {
    await assertCustomerOwnedByScope(pool, {
      tenantId: scope.tenantId,
      userId: scope.userId,
      customerId,
    })
  }

  const loaded = await loadSmsRecipientCustomersByIds(pool, scope, customerIds)
  const eligibleById = new Map(loaded.map((customer) => [customer.customerId, customer]))
  const decision = resolveAiSmsGroupSaveCustomerIds({ requestedIds: customerIds, eligibleById })
  if (!decision.ok) {
    const err = new Error(decision.code.toLowerCase())
    err.status = 400
    err.publicMessage = aiGroupSaveRejectionMessage(decision.code)
    throw err
  }

  const nowIso = new Date().toISOString()
  const row = await createSmsRecipientGroup(
    pool,
    scope,
    {
      name,
      description: String(input.description ?? SMS_AI_GROUP_CREATION_DESCRIPTION).trim(),
      customerIds: decision.customerIds,
    },
    {
      groupType: 'AI',
      aiFields: {
        sourceText: savePayload.sourceText ?? null,
        aiQuery: savePayload.aiQuery,
        appliedConditions: savePayload.appliedConditions ?? null,
        querySavedAt: nowIso,
        membersRefreshedAt: nowIso,
      },
    },
  )

  if (idempotencyKey) {
    rememberAiSmsGroupIdempotency(scope, idempotencyKey, row.id)
  }

  return { idempotent: false, group: row }
}