#!/usr/bin/env node
/**
 * 합성 대량 고객 엑셀 생성 (가짜 데이터만). 생성 파일은 커밋하지 않는다.
 *
 * 사용:
 *   node server/customers/excelAiConvert/scripts/generateSyntheticBulkWorkbook.mjs tabular [out.xlsx] [rowCount]
 *   node server/customers/excelAiConvert/scripts/generateSyntheticBulkWorkbook.mjs unstructured [out.xlsx] [cellCount]
 *   node server/customers/excelAiConvert/scripts/generateSyntheticBulkWorkbook.mjs both [out.xlsx] [rowCount]
 */
import * as XLSX from 'xlsx'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function buildSyntheticTabularRows(count) {
  const rows = []
  for (let i = 0; i < count; i += 1) {
    const seq = String(i + 1).padStart(4, '0')
    rows.push([`합성고객${seq}`, `010${String(1000000 + i).slice(-8)}`, `900101${String(1000000 + i).slice(-7)}`])
  }
  return rows
}

export function buildSyntheticUnstructuredMatrix(count) {
  return Array.from({ length: count }, (_, i) => [
    `-이름: 합성고객${i}\n휴대폰: 010-2222-${String(i).padStart(4, '0')}\n메모: 합성 메모 ${i}`,
  ])
}

export function buildSyntheticTabularWorkbookBuffer(rowCount = 3000) {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([['고객명', '핸드폰', '주민번호'], ...buildSyntheticTabularRows(rowCount)]),
    '고객목록',
  )
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
}

export function buildSyntheticUnstructuredMemoWorkbookBuffer(cellCount = 800) {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(buildSyntheticUnstructuredMatrix(cellCount)),
    '메모',
  )
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
}

export function buildSyntheticCombinedWorkbookBuffer(rowCount = 3000, memoCells = 500) {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([['고객명', '핸드폰', '주민번호'], ...buildSyntheticTabularRows(rowCount)]),
    '고객목록',
  )
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(buildSyntheticUnstructuredMatrix(memoCells)),
    '메모',
  )
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
}

function main() {
  const mode = process.argv[2] ?? 'both'
  const outPath = resolve(process.argv[3] ?? `synthetic-${mode}.xlsx`)
  const size = Number(process.argv[4] ?? 3000)
  let buf
  if (mode === 'tabular') {
    buf = buildSyntheticTabularWorkbookBuffer(size)
  } else if (mode === 'unstructured') {
    buf = buildSyntheticUnstructuredMemoWorkbookBuffer(size)
  } else {
    buf = buildSyntheticCombinedWorkbookBuffer(size, Math.min(800, size))
  }
  writeFileSync(outPath, buf)
  console.log(`Wrote ${outPath} (mode=${mode}, size=${size})`)
}

const isCli =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isCli) {
  main()
}