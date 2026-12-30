import path from 'node:path'

import { readCustomerImportWorkbook } from './workbookRead.js'
import { assertOpenAiReady } from '../../ai-assistant/openaiConfig.js'
import { createExcelAiConvertCallOpenAi } from './openAiCallPolicy.js'
import {
  CUSTOMER_EXCEL_SHEET_BASIC,
  CUSTOMER_EXCEL_SHEET_CARS,
  CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS,
  CUSTOMER_EXCEL_SHEET_FIRE,
  CUSTOMER_EXCEL_SHEET_GUIDE,
  CUSTOMER_EXCEL_SHEET_SPECIAL_DATES,
  CUSTOMER_EXCEL_SAMPLE_HEADERS,
} from './columnSsot.js'
import {
  buildDeterministicColumnMap,
  buildStandardFormatColumnMap,
  hasMinimalCustomerIdentity,
} from './headerAliases.js'
import {
  parseRelatedSheetsFromSheetList,
  remapImportKeysOnRelatedRows,
  workbookHasOneFcRelatedSheets,
} from './relatedSheetsIo.js'
import {
  listCompanionUnstructuredMemoSheets,
  sheetHasNonEmptyCells,
  sheetLooksLikeNonCustomerContent,
} from './unstructuredSheetClassification.js'
import {
  detectTabularSheet,
  hasUnmappedNonEmptyHeaders,
  headersHaveCustomerIdentity,
  isStandardBasicSheet,
  ONE_FC_BASIC_SHEET_NAMES,
  pickCustomerSheets,
  totalRowCountAcrossSheets,
} from './sheetAnalysis.js'
import {
  buildColumnMapWithoutAi,
  resolveColumnMapping,
  transformTabularRows,
} from './tabularTransform.js'
import {
  countUnstructuredAiBatches,
  extractUnstructuredSheets,
  mergeUnstructuredVehicleSplitRows,
  resolveUnstructuredTimeBudgetMs,
} from './unstructuredExtract.js'
import { assignImportKeys, buildStandardWorkbookBuffer } from './workbookBuild.js'
import { cellToString } from './normalizeValues.js'

export const EXCEL_AI_CONVERT_MAX_BYTES = 20 * 1024 * 1024
export const EXCEL_AI_CONVERT_MAX_ROWS = 5000

const KNOWN_ONE_FC_SHEETS = new Set([
  CUSTOMER_EXCEL_SHEET_BASIC,
  CUSTOMER_EXCEL_SHEET_CARS,
  CUSTOMER_EXCEL_SHEET_SPECIAL_DATES,
  CUSTOMER_EXCEL_SHEET_CUSTOM_FIELDS,
  CUSTOMER_EXCEL_SHEET_FIRE,
  CUSTOMER_EXCEL_SHEET_GUIDE,
  '고객데이터',
])

/**
 * @param {string} fileName
 */
export function buildConvertedFileName(fileName) {
  const base = path.basename(fileName, path.extname(fileName)) || 'customers'
  return `${base}_AI정리.xlsx`
}

function inferFileType(fileName, mimeType) {
  const ext = path.extname(fileName || '').toLowerCase()
  if (ext === '.csv') {
    return 'csv'
  }
  if (ext === '.xls') {
    return 'xls'
  }
  if (ext === '.xlsx') {
    return 'xlsx'
  }
  const m = String(mimeType ?? '').toLowerCase()
  if (m.includes('csv')) {
    return 'csv'
  }
  if (m.includes('ms-excel') && !m.includes('openxml')) {
    return 'xls'
  }
  return 'xlsx'
}

export function collectUnconvertedSheetWarnings(sheets, primarySheetName, convertedSheetNames = new Set([primarySheetName])) {
  const warnings = []
  const skipped = []
  for (const s of sheets) {
    if (convertedSheetNames.has(s.name) || s.name === CUSTOMER_EXCEL_SHEET_GUIDE) {
      continue
    }
    if (KNOWN_ONE_FC_SHEETS.has(s.name)) {
      continue
    }
    if (sheetHasNonEmptyCells(s.matrix)) {
      skipped.push(s.name)
    }
  }
  if (skipped.length > 0) {
    warnings.push(`다음 시트는 변환하지 않았습니다: ${skipped.join(', ')}`)
  }
  return warnings
}

/**
 * @param {Buffer} buffer
 * @param {{ originalFileName?: string, mimeType?: string, requireOpenAi?: boolean, env?: typeof process.env }} opts
 */
export function loadCustomerExcelConvertContext(buffer, opts = {}) {
  const env = opts.env ?? process.env
  if (opts.requireOpenAi !== false) {
    assertOpenAiReady(env)
  }

  const fileName = opts.originalFileName || 'upload.xlsx'
  const fileType = inferFileType(fileName, opts.mimeType)
  if (!['xlsx', 'xls', 'csv'].includes(fileType)) {
    throw Object.assign(new Error('INVALID_FILE_TYPE'), {
      code: 'INVALID_FILE_TYPE',
      status: 400,
      message: 'xlsx, xls, csv 파일만 업로드할 수 있습니다.',
    })
  }
  if (!buffer?.length) {
    throw Object.assign(new Error('EMPTY_FILE'), {
      code: 'EMPTY_FILE',
      status: 400,
      message: '파일이 비어 있습니다.',
    })
  }

  let sheets
  try {
    ;({ sheets } = readCustomerImportWorkbook(buffer, fileType))
  } catch (error) {
    if (error?.code === 'MALFORMED_FILE') {
      throw Object.assign(new Error('UNREADABLE_FILE'), {
        code: 'UNREADABLE_FILE',
        status: 400,
        message: '엑셀 파일을 읽을 수 없습니다.',
      })
    }
    throw error
  }

  if (!sheets.length) {
    throw Object.assign(new Error('UNREADABLE_FILE'), {
      code: 'UNREADABLE_FILE',
      status: 400,
      message: '엑셀 파일을 읽을 수 없습니다.',
    })
  }

  const totalSourceRows = totalRowCountAcrossSheets(sheets)
  if (totalSourceRows > EXCEL_AI_CONVERT_MAX_ROWS) {
    throw Object.assign(new Error('ROW_LIMIT'), {
      code: 'ROW_LIMIT',
      status: 400,
      message: `한 번에 변환할 수 있는 행은 최대 ${EXCEL_AI_CONVERT_MAX_ROWS.toLocaleString('ko-KR')}행입니다.`,
    })
  }

  const { primary } = pickCustomerSheets(sheets)
  if (!primary) {
    throw Object.assign(new Error('NO_DATA'), {
      code: 'NO_DATA',
      status: 400,
      message: '변환할 고객 데이터를 찾을 수 없습니다.',
    })
  }

  const sheetName = primary.sheet.name
  const matrix = primary.sheet.matrix
  const tabular = detectTabularSheet(matrix)
  const standardBasic = isStandardBasicSheet(matrix, sheetName)

  return {
    env,
    fileName,
    fileType,
    sheets,
    totalSourceRows,
    primary,
    sheetName,
    matrix,
    tabular,
    standardBasic,
  }
}

/**
 * @param {ReturnType<typeof loadCustomerExcelConvertContext>} ctx
 */
export function planExcelAiConvertTotalBatches(ctx) {
  const { sheets, sheetName, matrix, tabular, standardBasic } = ctx
  if (tabular || standardBasic) {
    const headers = tabular?.headers ?? matrix[0].map((c) => String(c ?? '').trim())
    if (standardBasic) {
      const standardMap = buildStandardFormatColumnMap(headers)
      return hasUnmappedNonEmptyHeaders(headers, standardMap) ? 1 : 0
    }
    return 1
  }
  const memoSheets = listCompanionUnstructuredMemoSheets(sheets, sheetName)
  return countUnstructuredAiBatches(
    memoSheets.map((s) => ({ sheetName: s.name, matrix: s.matrix })),
  )
}

/**
 * @param {Buffer} buffer
 * @param {{ originalFileName: string, mimeType?: string, callOpenAi?: Function, env?: typeof process.env, onProgress?: Function, timeBudgetMs?: number }} opts
 */
export async function convertCustomerExcelWithAi(buffer, opts) {
  const ctx = loadCustomerExcelConvertContext(buffer, {
    originalFileName: opts.originalFileName,
    mimeType: opts.mimeType,
    env: opts.env,
    requireOpenAi: true,
  })
  const env = ctx.env
  const { sheets, totalSourceRows, sheetName, matrix, tabular, standardBasic } = ctx
  const fileName = ctx.fileName

  const timeBudgetMs = opts.timeBudgetMs ?? resolveUnstructuredTimeBudgetMs(env)
  const convertStartedAt = Date.now()
  const callOpenAi =
    opts.callOpenAi ??
    createExcelAiConvertCallOpenAi(env, {
      getDeadlineAt: () => convertStartedAt + timeBudgetMs,
    })
  const onProgress = opts.onProgress
  const tabularForHeaders = detectTabularSheet(matrix)
  const primaryHeaders = tabularForHeaders?.headers ?? matrix[0].map((c) => cellToString(c).trim())
  const isBasicCustomerPrimary =
    ONE_FC_BASIC_SHEET_NAMES.has(sheetName) ||
    headersHaveCustomerIdentity(primaryHeaders) ||
    standardBasic
  const hasRelatedSheets = workbookHasOneFcRelatedSheets(sheets)
  const preserveRelated = hasRelatedSheets && isBasicCustomerPrimary
  const warnings = []
  let mode = 'tabular'
  let basicRows = []
  let cars = []
  let skippedRows = 0
  let convertedRows = 0
  let mappedColumns = []
  let unmappedColumns = []
  let related = {
    specialDates: [],
    customFields: [],
    fireLocations: [],
  }

  if (preserveRelated) {
    const parsedRelated = parseRelatedSheetsFromSheetList(sheets)
    related = parsedRelated
    cars = parsedRelated.cars
  }

  if (tabular || standardBasic) {
    const headers = tabular?.headers ?? matrix[0].map((c) => String(c ?? '').trim())
    const dataRows = tabular?.dataRows ?? matrix.slice(1)

    if (standardBasic) {
      const standardMap = buildStandardFormatColumnMap(headers)
      let colMap = standardMap
      const needsAiGapFill = hasUnmappedNonEmptyHeaders(headers, standardMap)
      if (needsAiGapFill) {
        onProgress?.({
          stage: 'tabular_mapping',
          totalBatches: 1,
          completedBatches: 0,
          convertedRows: 0,
        })
        const { columnMap, warnings: mapWarnings } = await resolveColumnMapping(
          headers,
          dataRows.slice(0, 5),
          callOpenAi,
          sheetName,
          { deterministicMap: standardMap },
        )
        colMap = columnMap
        warnings.push(...mapWarnings)
      }
      const transformed = transformTabularRows(headers, dataRows, colMap)
      if (needsAiGapFill) {
        onProgress?.({
          stage: 'tabular_mapping',
          totalBatches: 1,
          completedBatches: 1,
          convertedRows: transformed.convertedRows,
        })
      }
      basicRows = transformed.basicRows
      if (!preserveRelated) {
        cars = transformed.cars
      }
      skippedRows = transformed.skippedRows
      convertedRows = transformed.convertedRows
      mappedColumns = transformed.mappedColumns
      unmappedColumns = transformed.unmappedColumns
      warnings.push(...transformed.warnings)
    } else {
      const deterministic = buildDeterministicColumnMap(headers)
      let columnMap
      if (hasMinimalCustomerIdentity(deterministic)) {
        columnMap = buildColumnMapWithoutAi(headers, deterministic)
      } else {
        onProgress?.({
          stage: 'tabular_mapping',
          totalBatches: 1,
          completedBatches: 0,
          convertedRows: 0,
        })
        const { columnMap: mapped, warnings: mapWarnings } = await resolveColumnMapping(
          headers,
          dataRows.slice(0, 5),
          callOpenAi,
          sheetName,
        )
        columnMap = mapped
        warnings.push(...mapWarnings)
        onProgress?.({
          stage: 'tabular_mapping',
          totalBatches: 1,
          completedBatches: 1,
          convertedRows: 0,
        })
      }
      const transformed = transformTabularRows(headers, dataRows, columnMap)
      basicRows = transformed.basicRows
      if (!preserveRelated) {
        cars = transformed.cars
      }
      skippedRows = transformed.skippedRows
      convertedRows = transformed.convertedRows
      mappedColumns = transformed.mappedColumns
      unmappedColumns = transformed.unmappedColumns
      warnings.push(...transformed.warnings)
    }
    mode = 'tabular'
    warnings.push(...collectUnconvertedSheetWarnings(sheets, sheetName))
  } else {
    mode = 'unstructured'
    const memoSheets = listCompanionUnstructuredMemoSheets(sheets, sheetName)
    const convertedSheetNames = new Set(memoSheets.map((s) => s.name))
    const extracted = await extractUnstructuredSheets(
      memoSheets.map((s) => ({ sheetName: s.name, matrix: s.matrix })),
      callOpenAi,
      { timeBudgetMs, onProgress },
    )
    const grouped = mergeUnstructuredVehicleSplitRows(extracted.basicRows)
    basicRows = grouped.basicRows
    cars.push(...grouped.cars)
    skippedRows = extracted.skippedRows
    convertedRows = grouped.basicRows.length
    warnings.push(...extracted.warnings)
    for (const s of sheets) {
      if (convertedSheetNames.has(s.name)) {
        continue
      }
      if (sheetLooksLikeNonCustomerContent(s.matrix, s.name) && sheetHasNonEmptyCells(s.matrix)) {
        warnings.push(`"${s.name}" 시트는 고객 메모가 아니어서 변환에서 제외했습니다.`)
      }
    }
    mappedColumns = []
    unmappedColumns = []
    warnings.push(...collectUnconvertedSheetWarnings(sheets, sheetName, convertedSheetNames))
  }

  if (hasRelatedSheets && !preserveRelated) {
    warnings.push(
      'ONE FC 연관 시트(자동차·알림일·추가정보·화재보험)가 있으나 기본 고객 시트를 인식하지 못해 연관 데이터를 변환 결과에 포함하지 못했습니다.',
    )
  }

  const { warnings: keyWarnings, keyRemap: importKeyRemap } = assignImportKeys(basicRows, cars)
  warnings.push(...keyWarnings)

  if (Object.keys(importKeyRemap).length > 0) {
    remapImportKeysOnRelatedRows(related.specialDates, importKeyRemap)
    remapImportKeysOnRelatedRows(related.customFields, importKeyRemap)
    remapImportKeysOnRelatedRows(related.fireLocations, importKeyRemap)
    remapImportKeysOnRelatedRows(cars, importKeyRemap)
  }

  const { buffer: xlsxBuffer } = buildStandardWorkbookBuffer(basicRows, cars, related, {
    skipAssignKeys: true,
  })

  const fileBase64 = Buffer.from(xlsxBuffer).toString('base64')
  const previewRows = basicRows.slice(0, 5).map((row) => {
    const preview = {}
    for (const key of CUSTOMER_EXCEL_SAMPLE_HEADERS) {
      preview[key] = String(row[key] ?? '')
    }
    preview.carSummary = cars
      .filter((car) => car.importKey === row.importKey)
      .map((car) => [car.carNumber || car.carModel, car.insuranceCompany].filter(Boolean).join(' · '))
      .join(' / ')
    return preview
  })

  return {
    fileName: buildConvertedFileName(fileName),
    fileBase64,
    summary: {
      mode,
      sheetName,
      totalSourceRows,
      convertedRows,
      skippedRows,
      mappedColumns,
      unmappedColumns,
      warnings: [...new Set(warnings.filter(Boolean))],
    },
    previewRows,
  }
}

export function mapOpenAiDisabledError(error) {
  const code = String(error?.code ?? '')
  if (code === 'OPENAI_DISABLED' || code === 'OPENAI_CONFIG_MISSING' || code === 'OPENAI_MODEL_MISSING') {
    return {
      status: 503,
      message:
        'AI 자동 정리 기능을 현재 사용할 수 없습니다. 관리자에게 OpenAI 설정(OPENAI_API_KEY, OPENAI_ENABLED)을 확인해 주세요.',
    }
  }
  const status = Number(error?.status)
  if (status === 504 || code === 'OPENAI_TIMEOUT') {
    return { status: 504, message: 'AI 요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.' }
  }
  if (status === 502 || code.startsWith('OPENAI_')) {
    return { status: 502, message: 'AI 서비스 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' }
  }
  return null
}
