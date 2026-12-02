import { isMedicalHistoryRecordFilter } from './classifyCustomerMedicalHistoryRecord.js'

/** 루트 AND filters 에서만 병력 조건을 분리한다( anyOf 는 gate 에서 먼저 거절 ). */
export function stripMedicalHistoryFilters(ast, medicalFilter = null) {
  if (!ast) {
    return { ast: { logic: 'AND', filters: [], anyOf: [], sort: [], limit: 20 }, medicalFilter: null }
  }
  const resolvedMedical =
    medicalFilter ??
    (ast.filters ?? []).find((f) => isMedicalHistoryRecordFilter(f)) ??
    null
  const filters = (ast.filters ?? []).filter((f) => !isMedicalHistoryRecordFilter(f))
  return {
    ast: {
      ...ast,
      filters,
      anyOf: ast.anyOf ?? [],
    },
    medicalFilter: resolvedMedical,
  }
}

export function astHasSearchableConditions(ast) {
  const filterCount = (ast?.filters ?? []).length
  const anyOfCount = (ast?.anyOf ?? []).some((g) => (g.filters ?? []).length > 0)
  return filterCount > 0 || anyOfCount
}