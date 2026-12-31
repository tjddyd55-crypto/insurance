import { CUSTOMER_EXCEL_SAMPLE_HEADERS } from './columnSsot.js'
import { buildConvertedFileName } from './convertService.js'
import { assignImportKeys, buildStandardWorkbookBuffer } from './workbookBuild.js'
import { mergeUnstructuredVehicleSplitRows } from './unstructuredExtract.js'
import { remapImportKeysOnRelatedRows } from './relatedSheetsIo.js'
/**
 * @param {object} job
 * @param {Array<{ kind: string, result_payload: object | null, status: string }>} chunks
 */
export function assembleExcelAiConvertJobResult(job, chunks) {
  const meta = job.job_meta ?? {}
  const mode = job.mode ?? 'tabular'
  let basicRows = []
  let cars = []
  let skippedRows = 0
  let convertedRows = 0
  let mappedColumns = []
  let unmappedColumns = []
  const warnings = [...(meta.warnings ?? [])]

  const completed = chunks.filter((c) => c.status === 'completed' && c.result_payload)

  if (mode === 'tabular') {
    const mappingChunk = completed.find((c) => c.kind === 'tabular_mapping')
    if (mappingChunk?.result_payload?.columnMap) {
      meta.columnMap = mappingChunk.result_payload.columnMap
      warnings.push(...(mappingChunk.result_payload.warnings ?? []))
    }
    for (const chunk of completed.filter((c) => c.kind === 'tabular_rows')) {
      const p = chunk.result_payload
      // Chunk indices count accepted customers only, excluding skipped source rows.
      const offset = basicRows.length
      const rows = p.basicRows ?? []
      basicRows.push(...rows.map((row) => ({ ...row })))
      for (const car of p.cars ?? []) {
        const index = car.sourceBasicRowIndex
        if (String(car.importKey ?? '').trim()) {
          cars.push({ ...car })
        } else if (Number.isInteger(index) && index >= 0 && index < rows.length) {
          cars.push({ ...car, sourceBasicRowIndex: offset + index })
        } else {
          throw new Error('차량의 고객 연결 정보를 확인할 수 없습니다.')
        }
      }
      skippedRows += p.skippedRows ?? 0
      convertedRows += p.convertedRows ?? 0
      if (p.mappedColumns?.length) {
        mappedColumns = p.mappedColumns
      }
      if (p.unmappedColumns?.length) {
        unmappedColumns = p.unmappedColumns
      }
      warnings.push(...(p.warnings ?? []))
    }
    if (meta.preserveRelated && meta.related?.cars?.length) {
      cars = meta.related.cars
    }
  } else {
    /** @type {Set<string>} */
    const allCoveredSourceKeys = new Set()
    let sourceCellCount = 0
    let convertedSourceCells = 0
    for (const chunk of completed.filter((c) => c.kind === 'unstructured_batch')) {
      const p = chunk.result_payload ?? {}
      basicRows.push(...(p.basicRows ?? []))
      warnings.push(...(p.warnings ?? []))
      sourceCellCount += p.sourceCellCount ?? 0
      if (Array.isArray(p.coveredSourceKeys)) {
        for (const key of p.coveredSourceKeys) {
          allCoveredSourceKeys.add(String(key))
        }
      } else if (typeof p.convertedSourceCells === 'number') {
        convertedSourceCells += p.convertedSourceCells
      }
    }
    const grouped = mergeUnstructuredVehicleSplitRows(basicRows)
    basicRows = grouped.basicRows
    cars = grouped.cars
    convertedRows = basicRows.length
    const hasSourceRefs = allCoveredSourceKeys.size > 0
    if (hasSourceRefs) {
      convertedSourceCells = allCoveredSourceKeys.size
    }
    skippedRows =
      sourceCellCount > 0 ? Math.max(0, sourceCellCount - convertedSourceCells) : 0
  }

  const related = meta.related ?? { specialDates: [], customFields: [], fireLocations: [] }
  if (meta.hasRelatedSheets && !meta.preserveRelated) {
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

  const summary = {
    mode,
    sheetName: meta.sheetName ?? '',
    totalSourceRows: meta.totalSourceRows ?? 0,
    convertedRows,
    skippedRows,
    mappedColumns,
    unmappedColumns,
    warnings: [...new Set(warnings.filter(Boolean))],
  }

  return {
    fileName: buildConvertedFileName(meta.fileName ?? 'upload.xlsx'),
    fileBase64,
    summary,
    previewRows,
    result_file: xlsxBuffer,
    result_summary: summary,
  }
}
