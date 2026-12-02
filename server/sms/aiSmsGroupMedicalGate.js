import { isMedicalHistoryRecordFilter } from './classifyCustomerMedicalHistoryRecord.js'
import {
  isSmsAiGroupMedicalFilterEnabled,
  SMS_AI_GROUP_MEDICAL_FILTER_DISABLED_MESSAGE,
} from './smsAiGroupMedicalFilterConfig.js'

export const SMS_AI_GROUP_MEDICAL_OR_UNSUPPORTED_MESSAGE =
  "병력 미기재 조건은 다른 조건과 '그리고(AND)'로만 함께 사용할 수 있습니다."

export const SMS_AI_GROUP_MEDICAL_UNSUPPORTED_MESSAGE =
  '현재 지원하는 병력 조건은 기존 기록상 병력 미기재(NOT_RECORDED)만 가능합니다.'

function collectMedicalFilters(ast) {
  const root = (ast?.filters ?? []).filter(isMedicalHistoryRecordFilter)
  const inAnyOf = []
  for (const group of ast?.anyOf ?? []) {
    for (const filter of group?.filters ?? []) {
      if (isMedicalHistoryRecordFilter(filter)) {
        inAnyOf.push(filter)
      }
    }
  }
  return { root, inAnyOf }
}

function isNotRecordedMedicalFilter(filter) {
  const op = String(filter?.operator ?? '').toUpperCase()
  const val = String(filter?.value ?? '').trim().toUpperCase()
  return op === 'EQ' && val === 'NOT_RECORDED'
}

/**
 * 병력 미기재 조건의 플래그·배치·값을 검증한다. 검색 전에 호출한다.
 * @param {object} ast validateCustomerQueryAst 결과 ast
 * @param {object} [env]
 */
export function gateSmsAiGroupMedicalFilter(ast, env = process.env) {
  const { root, inAnyOf } = collectMedicalFilters(ast)
  const medicalRequested = root.length > 0 || inAnyOf.length > 0

  if (!medicalRequested) {
    return { ok: true, medicalFilter: null, shouldSearch: true }
  }

  if (!isSmsAiGroupMedicalFilterEnabled(env)) {
    return {
      ok: false,
      status: 403,
      code: 'MEDICAL_FILTER_DISABLED',
      message: SMS_AI_GROUP_MEDICAL_FILTER_DISABLED_MESSAGE,
      shouldSearch: false,
    }
  }

  if (inAnyOf.length > 0) {
    return {
      ok: false,
      status: 400,
      code: 'UNSUPPORTED_MEDICAL_OR',
      message: SMS_AI_GROUP_MEDICAL_OR_UNSUPPORTED_MESSAGE,
      shouldSearch: false,
    }
  }

  if (root.length > 1) {
    return {
      ok: false,
      status: 400,
      code: 'UNSUPPORTED_MEDICAL',
      message: SMS_AI_GROUP_MEDICAL_UNSUPPORTED_MESSAGE,
      shouldSearch: false,
    }
  }

  const medicalFilter = root[0]
  if (!isNotRecordedMedicalFilter(medicalFilter)) {
    return {
      ok: false,
      status: 400,
      code: 'UNSUPPORTED_MEDICAL',
      message: SMS_AI_GROUP_MEDICAL_UNSUPPORTED_MESSAGE,
      shouldSearch: false,
    }
  }

  return { ok: true, medicalFilter, shouldSearch: true }
}