import { createExcelAiConvertCallOpenAi } from './openAiCallPolicy.js'
import { resolveExcelAiConvertJobMaxMs } from './excelAiConvertJobLimits.js'
import { extractUnstructuredBatchWithRetry } from './unstructuredExtract.js'
import { resolveColumnMapping, transformTabularRows } from './tabularTransform.js'
import { mapExcelAiConvertHttpError } from './excelAiConvertHttpError.js'

/**
 * @param {{ kind: string, input_payload: object, jobMeta: object, jobCreatedAt: number, env?: typeof process.env }} params
 */
export async function runExcelAiConvertChunk(params) {
  const env = params.env ?? process.env
  const jobMaxMs = resolveExcelAiConvertJobMaxMs(env)
  const callOpenAi = createExcelAiConvertCallOpenAi(env, {
    getDeadlineAt: () => params.jobCreatedAt + jobMaxMs,
  })
  const { kind, input_payload: input, jobMeta } = params

  if (kind === 'tabular_mapping') {
    const { headers, sampleRows, sheetName, deterministicMap, standardBasic } = input
    const { columnMap, warnings } = await resolveColumnMapping(
      headers,
      sampleRows,
      callOpenAi,
      sheetName,
      deterministicMap ? { deterministicMap } : {},
    )
    return { result_payload: { columnMap, warnings, standardBasic: Boolean(standardBasic) } }
  }

  if (kind === 'tabular_rows') {
    const columnMap = jobMeta.columnMap
    if (!columnMap) {
      throw Object.assign(new Error('MISSING_COLUMN_MAP'), {
        code: 'MISSING_COLUMN_MAP',
        status: 500,
        message: '열 매핑 정보가 없습니다.',
      })
    }
    const transformed = transformTabularRows(input.headers, input.rows, columnMap)
    return {
      result_payload: {
        basicRows: transformed.basicRows,
        cars: transformed.cars,
        skippedRows: transformed.skippedRows,
        convertedRows: transformed.convertedRows,
        mappedColumns: transformed.mappedColumns,
        unmappedColumns: transformed.unmappedColumns,
        warnings: transformed.warnings,
      },
    }
  }

  if (kind === 'unstructured_batch') {
    const cells = input.cells ?? []
    const result = await extractUnstructuredBatchWithRetry(cells, callOpenAi, 0, {
      startedAt: params.jobCreatedAt,
      timeBudgetMs: jobMaxMs,
      batchIndex: input.batchIndex,
    })
    const coveredSourceKeys = result.coveredSourceKeys
      ? [...result.coveredSourceKeys]
      : undefined
    return {
      result_payload: {
        basicRows: result.rows ?? [],
        warnings: result.warnings ?? [],
        coveredSourceKeys,
        convertedSourceCells: result.convertedSourceCells,
        sourceCellCount: cells.length,
      },
    }
  }

  throw Object.assign(new Error('UNKNOWN_CHUNK_KIND'), {
    code: 'UNKNOWN_CHUNK_KIND',
    status: 500,
    message: '알 수 없는 변환 구간입니다.',
  })
}

export function mapChunkError(error) {
  const mapped = mapExcelAiConvertHttpError(error)
  return {
    last_error_code: String(error?.code ?? 'CHUNK_FAILED'),
    message: mapped.message,
    status: mapped.status,
  }
}