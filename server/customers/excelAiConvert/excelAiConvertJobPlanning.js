import {
  buildDeterministicColumnMap,
  buildStandardFormatColumnMap,
  hasMinimalCustomerIdentity,
} from './headerAliases.js'
import {
  detectTabularSheet,
  hasUnmappedNonEmptyHeaders,
  headersHaveCustomerIdentity,
  isStandardBasicSheet,
  ONE_FC_BASIC_SHEET_NAMES,
} from './sheetAnalysis.js'
import { listCompanionUnstructuredMemoSheets } from './unstructuredSheetClassification.js'
import { chunkUnstructuredCellItems, collectNonEmptyCellsFromSheets } from './unstructuredChunking.js'
import { EXCEL_AI_CONVERT_MAX_ROWS } from './convertService.js'
import { parseRelatedSheetsFromSheetList, workbookHasOneFcRelatedSheets } from './relatedSheetsIo.js'
import { cellToString } from './normalizeValues.js'
import { assertOpenAiReady } from '../../ai-assistant/openaiConfig.js'
import { collectUnconvertedSheetWarnings, loadCustomerExcelConvertContext } from './convertService.js'
import { buildColumnMapWithoutAi } from './tabularTransform.js'
import { TABULAR_CHUNK_ROWS } from './excelAiConvertJobLimits.js'
import {
  UNSTRUCTURED_MAX_CELLS_PER_BATCH,
  UNSTRUCTURED_MAX_CHARS_PER_BATCH,
} from './unstructuredChunking.js'

/**
 * @param {Buffer} buffer
 * @param {{ originalFileName: string, mimeType?: string, env?: typeof process.env }} opts
 */
export function planExcelAiConvertJobChunks(buffer, opts) {
  const ctx = loadCustomerExcelConvertContext(buffer, {
    originalFileName: opts.originalFileName,
    mimeType: opts.mimeType,
    env: opts.env,
    requireOpenAi: false,
  })
  const { sheets, sheetName, matrix, tabular, standardBasic, totalSourceRows, fileName } = ctx
  const tabularForHeaders = detectTabularSheet(matrix)
  const primaryHeaders = tabularForHeaders?.headers ?? matrix[0].map((c) => cellToString(c).trim())
  const isBasicCustomerPrimary =
    ONE_FC_BASIC_SHEET_NAMES.has(sheetName) ||
    headersHaveCustomerIdentity(primaryHeaders) ||
    standardBasic
  const hasRelatedSheets = workbookHasOneFcRelatedSheets(sheets)
  const preserveRelated = hasRelatedSheets && isBasicCustomerPrimary
  let related = { specialDates: [], customFields: [], fireLocations: [], cars: [] }
  if (preserveRelated) {
    const parsed = parseRelatedSheetsFromSheetList(sheets)
    related = {
      specialDates: parsed.specialDates,
      customFields: parsed.customFields,
      fireLocations: parsed.fireLocations,
      cars: parsed.cars,
    }
  }

  /** @type {object[]} */
  const chunks = []
  let chunkIndex = 0
  let mode = 'tabular'

  const jobMeta = {
    fileName,
    sheetName,
    totalSourceRows,
    preserveRelated,
    hasRelatedSheets,
    related,
    warnings: [],
  }

  if (tabular || standardBasic) {
    jobMeta.warnings.push(...collectUnconvertedSheetWarnings(sheets, sheetName))
    const headers = tabular?.headers ?? matrix[0].map((c) => String(c ?? '').trim())
    const dataRows = tabular?.dataRows ?? matrix.slice(1)
    jobMeta.headers = headers
    let needsMappingChunk = false
    let mappingKind = 'tabular_mapping'
    let mappingPayload = { headers, sheetName, sampleRows: dataRows.slice(0, 5) }

    if (standardBasic) {
      const standardMap = buildStandardFormatColumnMap(headers)
      jobMeta.standardBasic = true
      if (hasUnmappedNonEmptyHeaders(headers, standardMap)) {
        needsMappingChunk = true
        mappingPayload = { ...mappingPayload, deterministicMap: standardMap, standardBasic: true }
      } else {
        jobMeta.columnMap = standardMap
      }
    } else {
      const deterministic = buildDeterministicColumnMap(headers)
      if (hasMinimalCustomerIdentity(deterministic)) {
        jobMeta.columnMap = buildColumnMapWithoutAi(headers, deterministic)
      } else {
        needsMappingChunk = true
      }
    }

    if (needsMappingChunk) {
      chunks.push({
        chunkIndex: chunkIndex++,
        kind: mappingKind,
        input_payload: mappingPayload,
      })
    }

    for (let offset = 0; offset < dataRows.length; offset += TABULAR_CHUNK_ROWS) {
      const slice = dataRows.slice(offset, offset + TABULAR_CHUNK_ROWS)
      chunks.push({
        chunkIndex: chunkIndex++,
        kind: 'tabular_rows',
        input_payload: { headers, sheetName, rowOffset: offset, rows: slice },
      })
    }
    mode = 'tabular'
  } else {
    mode = 'unstructured'
    const memoSheets = listCompanionUnstructuredMemoSheets(sheets, sheetName)
    const convertedSheetNames = memoSheets.map((s) => s.name)
    jobMeta.convertedSheetNames = convertedSheetNames
    jobMeta.warnings.push(...collectUnconvertedSheetWarnings(sheets, sheetName, new Set(convertedSheetNames)))
    const nonEmptyRowCount = memoSheets.reduce((acc, s) => {
      const rows = s.matrix.filter((row) => Array.isArray(row) && row.some((c) => cellToString(c).trim()))
      return acc + rows.length
    }, 0)
    if (nonEmptyRowCount > EXCEL_AI_CONVERT_MAX_ROWS) {
      throw Object.assign(new Error('UNSTRUCTURED_ROW_LIMIT'), {
        code: 'UNSTRUCTURED_ROW_LIMIT',
        status: 400,
        message: `비정형 시트는 최대 ${EXCEL_AI_CONVERT_MAX_ROWS.toLocaleString('ko-KR')}행까지 AI 변환할 수 있습니다.`,
      })
    }
    const allCells = collectNonEmptyCellsFromSheets(
      memoSheets.map((s) => ({ name: s.name, matrix: s.matrix })),
    )
    const batches = chunkUnstructuredCellItems(allCells, {
      maxCells: UNSTRUCTURED_MAX_CELLS_PER_BATCH,
      maxChars: UNSTRUCTURED_MAX_CHARS_PER_BATCH,
    })
    for (const batch of batches) {
      chunks.push({
        chunkIndex: chunkIndex++,
        kind: 'unstructured_batch',
        input_payload: { cells: batch },
      })
    }
  }

  if (chunks.some((c) => c.kind === 'tabular_mapping' || c.kind === 'unstructured_batch')) {
    assertOpenAiReady(opts.env ?? process.env)
  }

  return {
    ctx,
    mode,
    jobMeta,
    chunks,
    totalChunks: chunks.length,
  }
}
