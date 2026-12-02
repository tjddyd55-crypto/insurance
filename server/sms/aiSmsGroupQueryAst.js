import { isMedicalHistoryRecordFilter } from './classifyCustomerMedicalHistoryRecord.js'

export function stripMedicalHistoryFilters(ast) {
  if (!ast) {
    return { ast: { logic: 'AND', filters: [], anyOf: [], sort: [], limit: 20 }, medicalFilter: null }
  }
  const medicalFilter =
    (ast.filters ?? []).find((f) => isMedicalHistoryRecordFilter(f)) ?? null
  const filters = (ast.filters ?? []).filter((f) => !isMedicalHistoryRecordFilter(f))
  const anyOf = (ast.anyOf ?? []).map((group) => ({
    ...group,
    filters: (group.filters ?? []).filter((f) => !isMedicalHistoryRecordFilter(f)),
  }))
  return {
    ast: {
      ...ast,
      filters,
      anyOf,
    },
    medicalFilter,
  }
}

export function astHasSearchableConditions(ast) {
  const filterCount = (ast?.filters ?? []).length
  const anyOfCount = (ast?.anyOf ?? []).some((g) => (g.filters ?? []).length > 0)
  return filterCount > 0 || anyOfCount
}