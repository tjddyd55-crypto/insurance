import { coerceMappingTarget, CUSTOMER_EXCEL_STANDARD_KEYS, labelForStandardKey } from './columnSsot.js'
import {
  buildDeterministicColumnMap,
  hasMinimalCustomerIdentity,
} from './headerAliases.js'

/**
 * @param {string[]} headers
 * @param {ColumnMapping[]} deterministic
 * @param {ColumnMapping[]} aiMap
 * @returns {ColumnMapping[]}
 */
export function mergeColumnMappings(headers, deterministic, aiMap) {
  const detByIndex = new Map(deterministic.map((d) => [d.index, d]))
  const merged = deterministic.map((d) => ({ ...d }))
  const usedTargets = new Set(
    deterministic.map((c) => c.target).filter((t) => t !== 'memo' && t !== 'ignore'),
  )
  const coveredIndexes = new Set(deterministic.map((d) => d.index))

  for (const ai of aiMap) {
    if (coveredIndexes.has(ai.index)) {
      continue
    }
    let target = ai.target
    if (target !== 'ignore' && target !== 'memo' && usedTargets.has(target)) {
      target = 'memo'
    }
    if (target !== 'ignore' && target !== 'memo') {
      usedTargets.add(target)
    }
    const source = String(ai.source ?? headers[ai.index] ?? '').trim() || headers[ai.index] || `col${ai.index}`
    merged.push({ index: ai.index, source, target, notes: ai.notes })
    coveredIndexes.add(ai.index)
  }

  merged.sort((a, b) => a.index - b.index)
  return merged
}
import { maskRowForAi } from './masking.js'
import { cellToString, isEmptyPlaceholder, normalizeFieldByKey } from './normalizeValues.js'

const CAR_KEYS = new Set(['carNumber', 'carModel', 'carYear', 'renewalDate', 'carType', 'insuranceCompany'])

export function recordHasCarDetails(record) {
  return (
    Boolean(record.carNumber?.trim()) ||
    Boolean(record.carModel?.trim()) ||
    Boolean(record.carYear?.trim()) ||
    Boolean(record.renewalDate?.trim()) ||
    Boolean(record.carType?.trim())
  )
}

/**
 * @typedef {{ index: number, source: string, target: string, notes?: string }} ColumnMapping
 */

/**
 * @param {unknown} parsed
 * @returns {ColumnMapping[]}
 */
export function parseAiColumnMapping(parsed, headers) {
  const columns = Array.isArray(parsed?.columns) ? parsed.columns : []
  const out = []
  const used = new Set()
  for (const item of columns) {
    const index = Number(item?.index)
    if (!Number.isInteger(index) || index < 0 || index >= headers.length) {
      continue
    }
    const target = coerceMappingTarget(item?.target)
    if (target !== 'ignore' && target !== 'memo' && used.has(target)) {
      continue
    }
    if (target !== 'ignore' && target !== 'memo') {
      used.add(target)
    }
    const source = String(item?.sourceHeader ?? headers[index] ?? '').trim() || headers[index] || `col${index}`
    out.push({ index, source, target, notes: String(item?.notes ?? '').slice(0, 200) })
  }
  return out
}

export const TABULAR_MAPPING_JSON_SCHEMA = {
  name: 'customer_excel_column_mapping',
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      columns: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            index: { type: 'integer' },
            sourceHeader: { type: 'string' },
            target: { type: 'string' },
          },
          required: ['index', 'sourceHeader', 'target'],
        },
      },
    },
    required: ['columns'],
  },
}

/**
 * @param {string} sheetName
 * @param {string[]} headers
 * @param {unknown[][]} sampleRows
 */
export function buildTabularMappingPrompt(sheetName, headers, sampleRows) {
  const allowed = [...CUSTOMER_EXCEL_STANDARD_KEYS, 'memo', 'ignore'].join(', ')
  const aliasHints = buildDeterministicColumnMap(headers)
  const sampleMasked = sampleRows.slice(0, 5).map((row) => maskRowForAi(row, aliasHints))
  return JSON.stringify({
    sheetName,
    task: 'Map each source column index to exactly one target key. Never rewrite cell values.',
    allowedTargets: allowed,
    headers,
    sampleRowsMasked: sampleMasked,
  })
}

/**
 * @param {string[]} headers
 * @param {unknown[][]} dataRows
 * @param {ColumnMapping[]} columnMap
 */
/**
 * Deterministic map + unmapped non-empty headers as memo (no AI).
 * @param {string[]} headers
 * @param {ColumnMapping[]} [deterministicMap]
 */
export function buildColumnMapWithoutAi(headers, deterministicMap) {
  const deterministic = deterministicMap ?? buildDeterministicColumnMap(headers)
  const mappedIndexes = new Set(deterministic.map((d) => d.index))
  const merged = deterministic.map((d) => ({ ...d }))
  headers.forEach((h, index) => {
    const source = String(h ?? '').trim()
    if (!source || mappedIndexes.has(index)) {
      return
    }
    merged.push({ index, source, target: 'memo' })
    mappedIndexes.add(index)
  })
  merged.sort((a, b) => a.index - b.index)
  return merged
}

export function transformTabularRows(headers, dataRows, columnMap) {
  const mappedIndexes = new Set(columnMap.map((c) => c.index))
  const mappedColumns = columnMap
    .filter((c) => c.target !== 'ignore')
    .map((c) => ({
      source: c.source,
      target: c.target,
      targetLabel: labelForStandardKey(c.target === 'memo' ? 'memo' : c.target),
    }))

  const unmappedColumns = headers
    .map((h, i) => ({ h: String(h ?? '').trim(), i }))
    .filter(({ h, i }) => h && !mappedIndexes.has(i))
    .map(({ h }) => h)

  const basicRows = []
  const cars = []
  let skippedRows = 0
  let convertedRows = 0
  const warnings = []

  for (const row of dataRows) {
    if (!Array.isArray(row) || row.every((c) => isEmptyPlaceholder(c))) {
      skippedRows += 1
      continue
    }
    /** @type {Record<string, string>} */
    const record = {}
    for (const key of CUSTOMER_EXCEL_STANDARD_KEYS) {
      record[key] = ''
    }
    const memoParts = []

    for (const col of columnMap) {
      const raw = row[col.index]
      if (isEmptyPlaceholder(raw)) {
        continue
      }
      if (col.target === 'ignore') {
        continue
      }
      const normalized = normalizeFieldByKey(col.target, raw, record.ssn)
      if (col.target === 'memo') {
        if (normalized) {
          memoParts.push(`${col.source}: ${normalized}`)
        }
        continue
      }
      if (CAR_KEYS.has(col.target)) {
        record[col.target] = normalized
        continue
      }
      record[col.target] = normalized
    }

    for (let colIdx = 0; colIdx < headers.length; colIdx += 1) {
      const h = String(headers[colIdx] ?? '').trim()
      if (!h || mappedIndexes.has(colIdx)) {
        continue
      }
      const raw = row[colIdx]
      if (isEmptyPlaceholder(raw)) {
        continue
      }
      memoParts.push(`${h}: ${cellToString(raw).trim()}`)
    }

    if (memoParts.length) {
      const existing = record.memo.trim()
      record.memo = existing ? `${existing} / ${memoParts.join(' / ')}` : memoParts.join(' / ')
    }

    const hasIdentity = record.name.trim() || record.phone.trim() || record.ssn.trim()
    if (!hasIdentity) {
      skippedRows += 1
      continue
    }

    const sourceBasicRowIndex = basicRows.length
    if (recordHasCarDetails(record)) {
      cars.push({
        importKey: '',
        sourceBasicRowIndex,
        carNumber: record.carNumber ?? '',
        carModel: record.carModel ?? '',
        carYear: record.carYear ?? '',
        renewalDate: record.renewalDate ?? '',
        carType: record.carType ?? '',
        insuranceCompany: record.insuranceCompany ?? '',
        memo: '',
        isPrimary: '',
      })
    }

    basicRows.push(record)
    convertedRows += 1
  }

  return {
    basicRows,
    cars,
    skippedRows,
    convertedRows,
    mappedColumns,
    unmappedColumns,
    warnings,
  }
}

/**
 * @param {string[]} headers
 * @param {(args: object) => Promise<{ outputText: string }>} callOpenAi
 */
export async function resolveColumnMapping(headers, sampleRows, callOpenAi, sheetName, options = {}) {
  const deterministic = options.deterministicMap ?? buildDeterministicColumnMap(headers)
  const aiFallbackWarning = 'AI 열 매핑에 실패하여 규칙 기반 매핑을 사용했습니다.'
  let aiFailed = false
  try {
    const userInput = buildTabularMappingPrompt(sheetName, headers, sampleRows)
    const { outputText } = await callOpenAi({
      developerInstructions:
        'You map spreadsheet columns to ONE FC CRM standard keys. Return JSON only. Use target "memo" for unmapped meaningful columns, "ignore" for empty/serial/index columns. Unknown target strings must become memo.',
      userInput,
      jsonSchema: TABULAR_MAPPING_JSON_SCHEMA,
    })
    const parsed = JSON.parse(outputText)
    const aiMap = parseAiColumnMapping(parsed, headers)
    if (aiMap.length > 0) {
      const columnMap = mergeColumnMappings(headers, deterministic, aiMap)
      return { columnMap, mode: 'tabular', warnings: [] }
    }
    aiFailed = true
  } catch {
    aiFailed = true
  }
  if (hasMinimalCustomerIdentity(deterministic)) {
    return {
      columnMap: deterministic.map((c) => ({ ...c, target: c.target })),
      mode: 'tabular',
      warnings: aiFailed ? [aiFallbackWarning] : [],
    }
  }
  return {
    columnMap: deterministic,
    mode: 'tabular',
    warnings: aiFailed ? [aiFallbackWarning, '열 매핑을 확인해 주세요.'] : ['열 매핑을 확인해 주세요.'],
  }
}
