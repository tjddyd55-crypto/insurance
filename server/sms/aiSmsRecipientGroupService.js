import { validateCustomerQueryAst } from '../../shared/ai-assistant/customer-query/validateCustomerQuery.js'
import { extractCustomerQueryFromIntent } from '../ai-assistant/customer-query/resolveCustomerQueryFromIntent.js'
import { assertCustomerOwnedByScope } from './smsScope.js'
import { createSmsRecipientGroup } from './smsRecipientGroupService.js'
import { parseAiSmsGroupNaturalLanguage } from './parseAiSmsGroupNaturalLanguage.js'
import {
  buildDefaultAiSmsGroupName,
  describeUnsupportedAiSmsConcept,
  formatAiSmsGroupConditionLines,
} from './formatAiSmsGroupConditions.js'
import {
  createAiSmsGroupPreviewToken,
  rememberAiSmsGroupIdempotency,
  resolveAiSmsGroupIdempotency,
  verifyAiSmsGroupPreviewToken,
} from './aiSmsGroupPreviewToken.js'
import { searchSmsCustomersBySemanticQuery, summarizeSmsAiGroupCustomers } from './semanticSmsCustomerSearch.js'
import { loadSmsRecipientCustomersByIds } from './smsRecipientSearchService.js'
import {
  resolveAiSmsGroupSaveCustomerIds,
  sendableIdsForPreviewToken,
} from './aiSmsGroupSendableSelection.js'
import {
  extractExistenceFilters,
  normalizeAiSmsGroupCustomerQuery,
} from './normalizeAiSmsGroupQuery.js'
import { getKstDateString } from '../../shared/dateTimeKst.js'
import { getAiSemanticField, getAiSemanticFieldByQueryKey } from '../../shared/ai-assistant/semanticDataCatalog.js'
import { astHasSearchableConditions, stripMedicalHistoryFilters } from './aiSmsGroupQueryAst.js'
import { applyAiSmsGroupMedicalFilter } from './applyAiSmsGroupMedicalFilter.js'
import { isMedicalHistoryRecordFilter } from './classifyCustomerMedicalHistoryRecord.js'
import {
  isSmsAiGroupMedicalFilterEnabled,
  SMS_AI_GROUP_MEDICAL_FILTER_DISABLED_MESSAGE,
} from './smsAiGroupMedicalFilterConfig.js'

/**
 * @param {import('pg').Pool} pool
 * @param {import('express').Request} req
 * @param {{ text: string; env?: object }} input
 */
export async function previewSmsAiRecipientGroup(pool, req, input, scope) {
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

  const normalizedQuery = normalizeAiSmsGroupCustomerQuery(body.customerQuery, {
    nlText: input.text,
    todayYmd: getKstDateString(),
  })
  const split = extractExistenceFilters(normalizedQuery)
  const rawQueryForValidation = split.customerQuery
    ? { ...split.customerQuery, anyOf: normalizedQuery?.anyOf ?? [] }
    : { logic: 'AND', filters: [], anyOf: normalizedQuery?.anyOf ?? [], sort: [], limit: 20 }
  const validated = extractCustomerQueryFromIntent({ customerQuery: rawQueryForValidation })
  if (!validated.ok) {
    const unsupported = body.customerQuery?.unsupportedField
    return {
      ok: false,
      code: validated.code,
      status: 400,
      message: validated.message,
      unsupportedField: validated.field ?? unsupported ?? null,
    }
  }
  for (const filter of split.existence) {
    const key = String(filter.semanticKey ?? filter.field ?? '').trim()
    const semantic = getAiSemanticField(key) ?? getAiSemanticFieldByQueryKey(key)
    if (!semantic) {
      return {
        ok: false,
        code: 'UNKNOWN_FIELD',
        status: 400,
        message: '현재 고객정보에는 해당 조건으로 조회할 수 있는 항목이 없습니다.',
        unsupportedField: key || null,
      }
    }
    validated.ast.filters.push({
      field: semantic.key,
      semanticKey: semantic.key,
      originalField: key,
      operator: String(filter.operator).toUpperCase(),
      value: null,
      valueTo: null,
    })
  }

  if (body.customerQuery?.unsupportedField) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FIELD',
      status: 400,
      message: describeUnsupportedAiSmsConcept(body.customerQuery.unsupportedField),
      unsupportedField: body.customerQuery.unsupportedField,
    }
  }

  const medicalRequested =
    (validated.ast.filters ?? []).some(isMedicalHistoryRecordFilter) ||
    (validated.ast.anyOf ?? []).some((g) => (g.filters ?? []).some(isMedicalHistoryRecordFilter))
  if (medicalRequested && !isSmsAiGroupMedicalFilterEnabled(input.env ?? process.env)) {
    return {
      ok: false,
      code: 'MEDICAL_FILTER_DISABLED',
      status: 403,
      message: SMS_AI_GROUP_MEDICAL_FILTER_DISABLED_MESSAGE,
    }
  }

  const { ast: searchAst, medicalFilter } = stripMedicalHistoryFilters(validated.ast)
  const hasConditions = astHasSearchableConditions(searchAst) || Boolean(medicalFilter)
  if (!hasConditions) {
    return {
      ok: false,
      code: 'NO_FILTERS',
      status: 400,
      message: '조건을 인식하지 못했습니다. 조건을 다시 입력해 주세요.',
    }
  }

  const search = await searchSmsCustomersBySemanticQuery(pool, req, {
    customerQueryAst: searchAst,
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
  if (medicalFilter) {
    const partitioned = await applyAiSmsGroupMedicalFilter(pool, search.customerIds)
    medicalMeta = {
      classificationCounts: partitioned.medicalClassificationCounts,
      needsReviewCustomerIds: partitioned.needsReviewIds,
    }
    const allowed = new Set(partitioned.notRecordedIds)
    matchedCustomerIds = search.customerIds.filter((id) => allowed.has(id))
  }

  if (matchedCustomerIds.length === 0) {
    return {
      ok: true,
      status: 200,
      empty: true,
      appliedConditions: formatAiSmsGroupConditionLines(validated.ast, {
        ageBasisNote: body.ageBasisNote,
      }),
      medicalClassificationCounts: medicalMeta?.classificationCounts ?? null,
      needsReviewCount: medicalMeta?.needsReviewCustomerIds?.length ?? 0,
      needsReviewCustomers: [],
      totalCount: 0,
      sendableCount: 0,
      restrictedCount: 0,
      suggestedGroupName: buildDefaultAiSmsGroupName(validated.ast, body.suggestedGroupName),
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
  const preview = createAiSmsGroupPreviewToken(
    { userId: scope.userId, tenantId: scope.tenantId, customerIds: sendableCustomerIds },
    input.env,
  )

  return {
    ok: true,
    status: 200,
    empty: false,
    appliedConditions: formatAiSmsGroupConditionLines(validated.ast, {
      ageBasisNote: body.ageBasisNote,
    }),
    totalCount: medicalFilter ? matchedCustomerIds.length : search.total,
    semanticMatchCount: search.total,
    medicalClassificationCounts: medicalMeta?.classificationCounts ?? null,
    needsReviewCount: needsReviewCustomers.length,
    needsReviewCustomers,
    listedCount: summary.totalCount,
    sendableCount: summary.sendableCount,
    restrictedCount: summary.restrictedCount,
    suggestedGroupName: buildDefaultAiSmsGroupName(validated.ast, body.suggestedGroupName),
    customers: summary.customers,
    previewToken: preview.token,
    capped: Boolean(search.capped),
    cappedMessage: search.capped
      ? `조건에 맞는 고객 ${search.total}명 중 ${search.customerIds.length}명의 발송 여부를 확인했습니다.`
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

  const verified = verifyAiSmsGroupPreviewToken(input.previewToken, {
    userId: scope.userId,
    tenantId: scope.tenantId,
    customerIds,
  }, input.env)
  if (!verified.ok) {
    const err = new Error(verified.code)
    err.status = 400
    err.publicMessage = verified.message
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

  const row = await createSmsRecipientGroup(pool, scope, {
    name,
    description: String(input.description ?? 'AI 그룹 만들기로 생성').trim(),
    customerIds: decision.customerIds,
  })

  if (idempotencyKey) {
    rememberAiSmsGroupIdempotency(scope, idempotencyKey, row.id)
  }

  return { idempotent: false, group: row }
}