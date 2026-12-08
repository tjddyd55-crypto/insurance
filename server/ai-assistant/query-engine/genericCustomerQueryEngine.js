import { buildCustomerNextAgeDateSql } from '../../lib/customerNextAgeDateSql.js'
import {
  AI_SEMANTIC_DATA_CLASS,
  getAiSemanticField,
  getAiSemanticFieldByQueryKey,
} from '../../../shared/ai-assistant/semanticDataCatalog.js'
import {
  getCustomerGenericRelation,
} from '../../../shared/ai-assistant/customer-query/customerGenericRelationCatalog.js'
import { escapeIlikePattern } from '../../lib/customerConsultationListQuery.js'
import { buildCustomerBirthdayAnniversarySql } from '../../lib/customerBirthdayAnniversarySql.js'
import { getKstDateString } from '../../../shared/dateTimeKst.js'

const SAFE_OPERATOR_SET = new Set([
  'EQ',
  'CONTAINS',
  'STARTS_WITH',
  'ENDS_WITH',
  'IN',
  'GT',
  'GTE',
  'LT',
  'LTE',
  'BEFORE',
  'AFTER',
  'BETWEEN',
  'PERIOD',
  'IS_EMPTY',
  'IS_NOT_EMPTY',
  'IS_NULL',
  'IS_NOT_NULL',
  'INCLUDES',
  'EXCLUDES',
])

function fail(code, message, details = {}) {
  const error = new Error(message)
  error.code = code
  error.details = details
  throw error
}

function resolveSemanticField(inputField) {
  const raw = String(inputField ?? '').trim()
  if (!raw) {
    fail('SEMANTIC_FIELD_REQUIRED', '조회 필드가 필요합니다.')
  }
  const semantic = getAiSemanticField(raw) ?? getAiSemanticFieldByQueryKey(raw)
  if (!semantic) {
    fail('SEMANTIC_FIELD_UNKNOWN', `정의되지 않은 조회 필드입니다: ${raw}`, { field: raw })
  }
  if (semantic.dataClass !== AI_SEMANTIC_DATA_CLASS.USER_BUSINESS || !semantic.genericReadAllowed) {
    fail('SEMANTIC_FIELD_NOT_QUERYABLE', `AI 범용 조회 대상이 아닙니다: ${semantic.key}`, {
      semanticKey: semantic.key,
      dataClass: semantic.dataClass,
      semanticDomain: semantic.semanticDomain,
    })
  }
  const relation = getCustomerGenericRelation(semantic.storage.table)
  if (!relation) {
    fail('SEMANTIC_RELATION_NOT_DEFINED', `고객 기준 조회 관계가 정의되지 않았습니다: ${semantic.storage.table}`, {
      semanticKey: semantic.key,
      table: semantic.storage.table,
    })
  }
  return { semantic, relation }
}

function normalizeOperator(raw, semantic) {
  const op = String(raw ?? 'EQ').trim().toUpperCase()
  if (!SAFE_OPERATOR_SET.has(op)) {
    fail('SEMANTIC_OPERATOR_NOT_SUPPORTED', `지원하지 않는 연산자입니다: ${op}`, {
      semanticKey: semantic.key,
      operator: op,
    })
  }
  return op
}

function typeAllowedOperators(semantic) {
  if (semantic.query?.operators?.length) {
    const allowed = new Set(semantic.query.operators.map((op) => String(op).toUpperCase()))
    // Presence checks are implemented for all scalar types; catalog operator
    // lists sometimes omit them (e.g. businessNumber "정보가 있는").
    allowed.add('IS_EMPTY')
    allowed.add('IS_NOT_EMPTY')
    allowed.add('IS_NULL')
    allowed.add('IS_NOT_NULL')
    return allowed
  }
  switch (semantic.valueType) {
    case 'boolean':
      return new Set(['EQ', 'IS_NULL', 'IS_NOT_NULL'])
    case 'integer':
    case 'number':
      return new Set(['EQ', 'GT', 'GTE', 'LT', 'LTE', 'BETWEEN', 'IS_NULL', 'IS_NOT_NULL'])
    case 'date':
    case 'datetime':
      return new Set(['EQ', 'BEFORE', 'AFTER', 'BETWEEN', 'PERIOD', 'IS_NULL', 'IS_NOT_NULL'])
    case 'enum':
      return new Set(['EQ', 'IN', 'IS_NULL', 'IS_NOT_NULL'])
    case 'json':
      return new Set(['EQ', 'CONTAINS', 'IS_NULL', 'IS_NOT_NULL'])
    case 'relation':
    case 'string':
    case 'time':
    default:
      return new Set(['EQ', 'CONTAINS', 'STARTS_WITH', 'ENDS_WITH', 'IS_NULL', 'IS_NOT_NULL'])
  }
}

function assertOperatorAllowed(semantic, op) {
  const allowed = typeAllowedOperators(semantic)
  if (!allowed.has(op)) {
    fail('SEMANTIC_OPERATOR_NOT_ALLOWED', `${semantic.label}에 사용할 수 없는 조회 조건입니다: ${op}`, {
      semanticKey: semantic.key,
      operator: op,
      allowedOperators: [...allowed],
    })
  }
}

function makeParam(state, value) {
  const placeholder = `$${state.nextIndex}`
  state.nextIndex += 1
  state.params.push(value)
  return placeholder
}

function columnExpression(semantic, alias) {
  if (semantic.key === 'customer.nextAgeDate') return buildCustomerNextAgeDateSql(alias)
  const safeColumn = semantic.storage.column
  const base = `${alias}.${safeColumn}`
  if (semantic.valueType === 'json') {
    return `COALESCE(${base}::text, '')`
  }
  return base
}

function compileSpecialVirtualField(semantic, filter, ctx, state) {
  if (semantic.key === 'customer.vehicleProfile') {
    const op = normalizeOperator(filter.operator, semantic)
    assertOperatorAllowed(semantic, op)
    if (op !== 'IS_EMPTY' && op !== 'IS_NOT_EMPTY') {
      fail('SEMANTIC_OPERATOR_NOT_ALLOWED', '자동차 정보(종합)은 비어 있음/있음 조건만 지원합니다.', {
        semanticKey: semantic.key,
        operator: op,
      })
    }
    return compileVehicleProfilePredicate(op, ctx)
  }
  if (!['customer.company', 'customer.primaryInsurer', 'customer.labels'].includes(semantic.key)) {
    return null
  }
  const relation = getCustomerGenericRelation('customer_custom_fields')
  const alias = relation.alias
  const scope = renderScopePredicates(relation.scopePredicates, ctx)
  const common = [
    relation.customerPredicate,
    ...scope,
  ]

  if (semantic.key === 'customer.company' || semantic.key === 'customer.primaryInsurer') {
    const label = semantic.key === 'customer.company' ? '회사명' : '주력보험사'
    const labelPh = makeParam(state, label)
    common.push(`${alias}.label = ${labelPh}`)
    const op = normalizeOperator(filter.operator, semantic)
    assertOperatorAllowed(semantic, op)
    const valueSql = compileScalarPredicate(`${alias}.value`, semantic, op, filter, state)
    return `EXISTS (SELECT 1 FROM customer_custom_fields ${alias} WHERE ${[...common, valueSql].join(' AND ')})`
  }

  const op = normalizeOperator(filter.operator, semantic)
  if (op !== 'INCLUDES' && op !== 'EXCLUDES') {
    fail('SEMANTIC_OPERATOR_NOT_ALLOWED', '고객 라벨은 INCLUDES/EXCLUDES 조건만 사용할 수 있습니다.', {
      semanticKey: semantic.key,
      operator: op,
    })
  }
  const tagPh = makeParam(state, String(filter.value ?? '').trim())
  common.push(`${alias}.label = ${tagPh}`)
  const exists = `EXISTS (SELECT 1 FROM customer_custom_fields ${alias} WHERE ${common.join(' AND ')})`
  return op === 'EXCLUDES' ? `NOT ${exists}` : exists
}

function renderScopePredicates(predicates, ctx) {
  return (predicates ?? []).map((predicate) =>
    predicate
      .replaceAll('{{user}}', ctx.userPlaceholder)
      .replaceAll('{{ga}}', ctx.gaPlaceholder),
  )
}

function normalizePresenceOperator(op) {
  if (op === 'IS_EMPTY') return 'IS_NULL'
  if (op === 'IS_NOT_EMPTY') return 'IS_NOT_NULL'
  return op
}

function compileVehicleProfilePredicate(op, ctx) {
  const userPlace = ctx.userPlaceholder
  const gaPlace = ctx.gaPlaceholder
  const hasCarRecord = `EXISTS (
    SELECT 1
    FROM customer_cars gc_car_vp
    WHERE gc_car_vp.customer_id = c.id
      AND gc_car_vp.user_id = ${userPlace}::text
      AND gc_car_vp.ga_id = ${gaPlace}::integer
      AND (
        COALESCE(TRIM(gc_car_vp.car_number::text), '') <> ''
        OR COALESCE(TRIM(gc_car_vp.car_type::text), '') <> ''
        OR COALESCE(TRIM(gc_car_vp.car_model::text), '') <> ''
        OR COALESCE(TRIM(gc_car_vp.car_year::text), '') <> ''
        OR gc_car_vp.renewal_date IS NOT NULL
      )
  )`
  const legacyFilled = `(
    COALESCE(TRIM(c.car_number::text), '') <> ''
    OR COALESCE(TRIM(c.car_type::text), '') <> ''
    OR COALESCE(TRIM(c.car_model::text), '') <> ''
    OR COALESCE(TRIM(c.car_year::text), '') <> ''
    OR c.renewal_date IS NOT NULL
  )`
  const hasAnyVehicle = `(${hasCarRecord} OR ${legacyFilled})`
  const presence = normalizePresenceOperator(op)
  return presence === 'IS_NOT_NULL' ? hasAnyVehicle : `NOT ${hasAnyVehicle}`
}

function compileScalarPredicate(expr, semantic, op, filter, state) {
  const presence = normalizePresenceOperator(op)
  if (presence === 'IS_NULL') {
    return semantic.valueType === 'string' || semantic.valueType === 'json'
      ? `COALESCE(TRIM(${expr}::text), '') = ''`
      : `${expr} IS NULL`
  }
  if (presence === 'IS_NOT_NULL') {
    return semantic.valueType === 'string' || semantic.valueType === 'json'
      ? `COALESCE(TRIM(${expr}::text), '') <> ''`
      : `${expr} IS NOT NULL`
  }

  if (op === 'IN') {
    const values = (Array.isArray(filter.value) ? filter.value : [filter.value])
      .map((value) => String(value ?? '').toLowerCase())
    const ph = makeParam(state, values)
    return `LOWER(COALESCE(${expr}::text, '')) = ANY(${ph}::text[])`
  }

  if (op === 'BETWEEN' || op === 'PERIOD') {
    const p1 = makeParam(state, filter.value)
    const p2 = makeParam(state, filter.valueTo)
    if (semantic.valueType === 'date' || semantic.valueType === 'datetime') {
      return `${expr}::date >= ${p1}::date AND ${expr}::date <= ${p2}::date`
    }
    return `${expr}::numeric >= ${p1}::numeric AND ${expr}::numeric <= ${p2}::numeric`
  }

  if (['BEFORE', 'AFTER'].includes(op)) {
    const p = makeParam(state, filter.value)
    return op === 'BEFORE'
      ? `${expr}::date < ${p}::date`
      : `${expr}::date > ${p}::date`
  }

  if (['GT', 'GTE', 'LT', 'LTE'].includes(op)) {
    const p = makeParam(state, filter.value)
    const sqlOp = { GT: '>', GTE: '>=', LT: '<', LTE: '<=' }[op]
    return `${expr}::numeric ${sqlOp} ${p}::numeric`
  }

  if (semantic.valueType === 'boolean') {
    const p = makeParam(state, Boolean(filter.value))
    return `${expr} IS NOT DISTINCT FROM ${p}::boolean`
  }

  if (semantic.valueType === 'date' || semantic.valueType === 'datetime') {
    const p = makeParam(state, filter.value)
    return `${expr}::date = ${p}::date`
  }

  if (semantic.valueType === 'integer' || semantic.valueType === 'number') {
    const p = makeParam(state, filter.value)
    return `${expr}::numeric = ${p}::numeric`
  }

  const raw = String(filter.value ?? '')
  if (op === 'ENDS_WITH' && ['customer.phone', 'customer.ssn', 'customer.businessNumber'].includes(semantic.key)) {
    const digits = raw.replace(/\D/g, '')
    const p = makeParam(state, `%${escapeIlikePattern(digits)}`)
    return `regexp_replace(COALESCE(${expr}::text, ''), '[^0-9]', '', 'g') LIKE ${p} ESCAPE '\\'`
  }

  if (op === 'EQ') {
    const p = makeParam(state, raw)
    if (semantic.valueType === 'enum') {
      return `LOWER(TRIM(COALESCE(${expr}::text, ''))) = LOWER(${p}::text)`
    }
    return `${expr}::text = ${p}::text`
  }

  const pattern =
    op === 'STARTS_WITH'
      ? `${escapeIlikePattern(raw)}%`
      : op === 'ENDS_WITH'
        ? `%${escapeIlikePattern(raw)}`
        : `%${escapeIlikePattern(raw)}%`
  const p = makeParam(state, pattern)
  return `COALESCE(${expr}::text, '') ILIKE ${p} ESCAPE '\\'`
}

function compileInternationalAgePredicate(filter, state, todayYmd = getKstDateString()) {
  const op = String(filter.operator ?? '').toUpperCase()
  const todayPh = makeParam(state, todayYmd)
  const ageExpr = `DATE_PART('year', AGE(${todayPh}::date, c.birth_date))`
  const notNull = 'c.birth_date IS NOT NULL'
  if (op === 'BETWEEN') {
    const minPh = makeParam(state, filter.value)
    const maxPh = makeParam(state, filter.valueTo)
    return `${notNull} AND ${ageExpr} >= ${minPh}::numeric AND ${ageExpr} <= ${maxPh}::numeric`
  }
  if (op === 'EQ') {
    const p = makeParam(state, filter.value)
    return `${notNull} AND ${ageExpr} = ${p}::numeric`
  }
  if (['GT', 'GTE', 'LT', 'LTE'].includes(op)) {
    const p = makeParam(state, filter.value)
    const sqlOp = { GT: '>', GTE: '>=', LT: '<', LTE: '<=' }[op]
    return `${notNull} AND ${ageExpr} ${sqlOp} ${p}::numeric`
  }
  return fail('SEMANTIC_OPERATOR_NOT_ALLOWED', '만나이 조건의 연산자가 올바르지 않습니다.', {
    semanticKey: 'customer.internationalAge',
    operator: op,
  })
}

function compileOneSemanticFilter(filter, ctx, state) {
  const { semantic, relation } = resolveSemanticField(filter.semanticKey ?? filter.field)
  if (semantic.key === 'customer.medicalHistoryRecord') {
    fail('SEMANTIC_FIELD_NOT_QUERYABLE', '병력 기록 분류는 SQL 조건으로 직접 조회하지 않습니다.', {
      semanticKey: semantic.key,
    })
  }
  const special = compileSpecialVirtualField(semantic, filter, ctx, state)
  if (special) {
    return { fragment: special, semanticKey: semantic.key }
  }

  const op = normalizeOperator(filter.operator, semantic)
  assertOperatorAllowed(semantic, op)

  if (semantic.key === 'customer.birthdayAnniversary') {
    const built = buildCustomerBirthdayAnniversarySql(filter, {
      birthDateColumn: 'c.birth_date',
      paramStart: state.nextIndex,
    })
    state.nextIndex = built.nextIdx
    state.params.push(...built.params)
    return { fragment: built.fragment, semanticKey: semantic.key }
  }

  if (semantic.key === 'customer.internationalAge') {
    return {
      fragment: compileInternationalAgePredicate(filter, state),
      semanticKey: semantic.key,
    }
  }

  if (relation.direct) {
    if (semantic.key === 'customer.address' && (op === 'EQ' || op === 'CONTAINS')) {
      const raw = String(filter.value ?? '')
      const pattern = op === 'EQ' ? escapeIlikePattern(raw) : `%${escapeIlikePattern(raw)}%`
      const p = makeParam(state, pattern)
      return {
        fragment: `(
          c.address ILIKE ${p} ESCAPE '\\'
          OR c.address_sido ILIKE ${p} ESCAPE '\\'
          OR c.address_sigungu ILIKE ${p} ESCAPE '\\'
          OR c.address_eupmyeondong ILIKE ${p} ESCAPE '\\'
        )`,
        semanticKey: semantic.key,
      }
    }
    const expr = columnExpression(semantic, relation.alias)
    return {
      fragment: compileScalarPredicate(expr, semantic, op, filter, state),
      semanticKey: semantic.key,
    }
  }

  const alias = relation.alias
  const expr = columnExpression(semantic, alias)
  const predicate = compileScalarPredicate(expr, semantic, op, filter, state)
  const scope = renderScopePredicates(relation.scopePredicates, ctx)
  return {
    fragment: `EXISTS (
      SELECT 1
      FROM ${semantic.storage.table} ${alias}
      WHERE ${relation.customerPredicate}
        ${scope.length ? `AND ${scope.join(' AND ')}` : ''}
        AND ${predicate}
    )`,
    semanticKey: semantic.key,
  }
}

/**
 * Build safe customer-centric SQL predicates from semantic catalog definitions.
 * User text never becomes an identifier/table/column. Only catalog metadata does.
 */
function joinAndFragments(fragments) {
  if (!fragments.length) return null
  if (fragments.length === 1) return fragments[0]
  return `(${fragments.join(' AND ')})`
}

function compileFilterList(filters, ctx, state, semanticKeys) {
  const fragments = []
  for (const filter of filters ?? []) {
    const built = compileOneSemanticFilter(filter, ctx, state)
    fragments.push(built.fragment)
    semanticKeys.push(built.semanticKey)
  }
  return joinAndFragments(fragments)
}

export function buildGenericCustomerSemanticFilterSql(filters, ctx) {
  const state = {
    nextIndex: Number(ctx.paramStart) || 1,
    params: [],
  }
  const semanticKeys = []
  const joined = compileFilterList(filters, ctx, state, semanticKeys)
  return {
    whereFragments: joined ? [joined] : [],
    params: state.params,
    nextIdx: state.nextIndex,
    semanticKeys,
  }
}

/**
 * @param {{ filters?: object[]; anyOf?: { filters?: object[] }[] } | null} customerQueryAst
 */
export function buildGenericCustomerQueryFilterSql(customerQueryAst, ctx) {
  const state = {
    nextIndex: Number(ctx.paramStart) || 1,
    params: [],
  }
  const semanticKeys = []
  const topLevel = []
  const rootFilters = customerQueryAst?.filters ?? []
  const rootJoined = compileFilterList(rootFilters, ctx, state, semanticKeys)
  if (rootJoined) topLevel.push(rootJoined)

  const groups = Array.isArray(customerQueryAst?.anyOf) ? customerQueryAst.anyOf : []
  if (groups.length) {
    const orParts = []
    for (const group of groups) {
      const part = compileFilterList(group?.filters ?? [], ctx, state, semanticKeys)
      if (part) orParts.push(part)
    }
    if (orParts.length === 1) {
      topLevel.push(orParts[0])
    } else if (orParts.length > 1) {
      topLevel.push(`(${orParts.join(' OR ')})`)
    }
  }

  const predicate = topLevel.length === 1 ? topLevel[0] : topLevel.length > 1 ? `(${topLevel.join(' AND ')})` : null
  return {
    whereFragments: predicate ? [predicate] : [],
    params: state.params,
    nextIdx: state.nextIndex,
    semanticKeys,
  }
}
