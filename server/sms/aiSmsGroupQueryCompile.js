import { extractCustomerQueryFromIntent } from '../ai-assistant/customer-query/resolveCustomerQueryFromIntent.js'
import { getAiSemanticField, getAiSemanticFieldByQueryKey } from '../../shared/ai-assistant/semanticDataCatalog.js'
import { describeUnsupportedAiSmsConcept } from './formatAiSmsGroupConditions.js'
import { gateSmsAiGroupMedicalFilter } from './aiSmsGroupMedicalGate.js'
import { astHasSearchableConditions, stripMedicalHistoryFilters } from './aiSmsGroupQueryAst.js'
import {
  extractExistenceFilters,
  normalizeAiSmsGroupCustomerQuery,
} from './normalizeAiSmsGroupQuery.js'
import { searchSmsCustomersBySemanticQuery } from './semanticSmsCustomerSearch.js'
import { applyAiSmsGroupMedicalFilter } from './applyAiSmsGroupMedicalFilter.js'
import { isMedicalHistoryRecordFilter } from './classifyCustomerMedicalHistoryRecord.js'
import { isSmsAiGroupMedicalFilterEnabled } from './smsAiGroupMedicalFilterConfig.js'

/**
 * OpenAI 파싱 이후 결정론적 컴파일(미리보기·저장·동적 조회 공통).
 * @param {object | null} parsedCustomerQuery LLM customerQuery
 * @param {{ nlText?: string; todayYmd: string; env?: object; unsupportedField?: string | null; skipMedicalGate?: boolean }} options
 */
export function compileAiSmsGroupQuery(parsedCustomerQuery, options) {
  const nlText = String(options.nlText ?? '')
  const todayYmd = options.todayYmd
  const env = options.env ?? process.env

  const normalizedQuery = normalizeAiSmsGroupCustomerQuery(parsedCustomerQuery, {
    nlText,
    todayYmd,
  })
  const split = extractExistenceFilters(normalizedQuery)
  const rawQueryForValidation = split.customerQuery
    ? { ...split.customerQuery, anyOf: normalizedQuery?.anyOf ?? [] }
    : { logic: 'AND', filters: [], anyOf: normalizedQuery?.anyOf ?? [], sort: [], limit: 20 }
  const validated = extractCustomerQueryFromIntent({ customerQuery: rawQueryForValidation })
  if (!validated.ok) {
    const unsupported = options.unsupportedField ?? parsedCustomerQuery?.unsupportedField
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

  if (options.unsupportedField ?? parsedCustomerQuery?.unsupportedField) {
    const unsupported = options.unsupportedField ?? parsedCustomerQuery?.unsupportedField
    return {
      ok: false,
      code: 'UNSUPPORTED_FIELD',
      status: 400,
      message: describeUnsupportedAiSmsConcept(unsupported),
      unsupportedField: unsupported,
    }
  }

  const medicalFilterFromAst =
    (validated.ast.filters ?? []).find((f) => isMedicalHistoryRecordFilter(f)) ?? null

  let gatedMedical = null
  if (!options.skipMedicalGate) {
    const medicalGate = gateSmsAiGroupMedicalFilter(validated.ast, env)
    if (!medicalGate.ok) {
      return {
        ok: false,
        code: medicalGate.code,
        status: medicalGate.status,
        message: medicalGate.message,
      }
    }
    gatedMedical = medicalGate.medicalFilter
  } else if (medicalFilterFromAst && !isSmsAiGroupMedicalFilterEnabled(env)) {
    return {
      ok: false,
      code: 'MEDICAL_FILTER_DISABLED',
      status: 400,
      message: '저장된 병력 조건은 현재 운영 정책에서 사용할 수 없습니다. 그룹 조건을 다시 저장해 주세요.',
      blockedReason: 'medical_filter_disabled',
    }
  }

  const { ast: searchAst, medicalFilter } = stripMedicalHistoryFilters(
    validated.ast,
    options.skipMedicalGate ? medicalFilterFromAst : gatedMedical,
  )

  const resolvedMedical = medicalFilter
  const hasConditions = astHasSearchableConditions(searchAst) || Boolean(resolvedMedical)
  if (!hasConditions) {
    return {
      ok: false,
      code: 'NO_FILTERS',
      status: 400,
      message: '조건을 인식하지 못했습니다. 조건을 다시 입력해 주세요.',
    }
  }

  return {
    ok: true,
    validatedAst: validated.ast,
    searchAst,
    medicalFilter: resolvedMedical,
    normalizedQuery,
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} pool
 * @param {{ user: object }} authReq express Request 형태
 * @param {{ searchAst: object; medicalFilter?: object | null }} compiled
 * @param {{ tenantId: number; userId: string }} scope
 */
export async function searchAiSmsGroupCustomers(pool, authReq, compiled, scope) {
  const search = await searchSmsCustomersBySemanticQuery(pool, authReq, {
    customerQueryAst: compiled.searchAst,
    contractStatus: compiled.contractStatus,
  })
  if (search.blocked) {
    return {
      blocked: true,
      blockedReason: search.reason ?? 'access',
      customerIds: [],
      total: 0,
    }
  }

  let matchedCustomerIds = search.customerIds
  if (compiled.medicalFilter) {
    const partitioned = await applyAiSmsGroupMedicalFilter(pool, scope, search.customerIds)
    const allowed = new Set(partitioned.notRecordedIds)
    matchedCustomerIds = search.customerIds.filter((id) => allowed.has(id))
  }

  return {
    blocked: false,
    customerIds: matchedCustomerIds,
    total: compiled.medicalFilter ? matchedCustomerIds.length : search.total,
    semanticMatchCount: search.total,
    capped: Boolean(search.capped),
  }
}