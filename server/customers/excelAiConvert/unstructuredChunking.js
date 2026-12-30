import { cellToString, isEmptyPlaceholder } from './normalizeValues.js'

/** @typedef {{ sheetName: string, cellRef: string, rowIndex: number, colIndex: number, text: string }} UnstructuredCellItem */

export const UNSTRUCTURED_MAX_CELLS_PER_BATCH = 16
export const UNSTRUCTURED_MAX_CHARS_PER_BATCH = 5_500
export const UNSTRUCTURED_MAX_OUTPUT_TOKENS = 16_384

/**
 * @param {number} colIndex 0-based column index
 */
export function columnIndexToCellLetter(colIndex) {
  let n = colIndex + 1
  let letters = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    letters = String.fromCharCode(65 + rem) + letters
    n = Math.floor((n - 1) / 26)
  }
  return letters
}

/**
 * Collect non-empty cells in deterministic order (row major).
 * @param {unknown[][]} matrix
 * @param {string} sheetName
 * @returns {UnstructuredCellItem[]}
 */
export function collectNonEmptyCellsFromMatrix(matrix, sheetName) {
  /** @type {UnstructuredCellItem[]} */
  const items = []
  if (!matrix?.length) {
    return items
  }
  for (let rowIndex = 0; rowIndex < matrix.length; rowIndex += 1) {
    const row = matrix[rowIndex]
    if (!Array.isArray(row)) {
      continue
    }
    for (let colIndex = 0; colIndex < row.length; colIndex += 1) {
      const raw = row[colIndex]
      if (isEmptyPlaceholder(raw)) {
        continue
      }
      const text = cellToString(raw).trim()
      if (!text) {
        continue
      }
      items.push({
        sheetName: sheetName || 'Sheet1',
        cellRef: `${columnIndexToCellLetter(colIndex)}${rowIndex + 1}`,
        rowIndex,
        colIndex,
        text,
      })
    }
  }
  return items
}

/**
 * Split cell items into model batches by cell count and character budget.
 * A single cell larger than the char budget is sent alone.
 * @param {UnstructuredCellItem[]} items
 * @param {{ maxCells?: number, maxChars?: number }} [options]
 * @returns {UnstructuredCellItem[][]}
 */
export function chunkUnstructuredCellItems(items, options = {}) {
  const maxCells = options.maxCells ?? UNSTRUCTURED_MAX_CELLS_PER_BATCH
  const maxChars = options.maxChars ?? UNSTRUCTURED_MAX_CHARS_PER_BATCH
  /** @type {UnstructuredCellItem[][]} */
  const batches = []
  /** @type {UnstructuredCellItem[]} */
  let current = []
  let currentChars = 0

  for (const item of items) {
    const itemLen = item.text.length
    if (itemLen > maxChars && current.length === 0) {
      batches.push([item])
      continue
    }
    const nextChars = currentChars + (current.length ? itemLen : itemLen)
    const exceedsCells = current.length >= maxCells
    const exceedsChars = current.length > 0 && nextChars > maxChars
    if (current.length > 0 && (exceedsCells || exceedsChars)) {
      batches.push(current)
      current = []
      currentChars = 0
    }
    current.push(item)
    currentChars += itemLen
  }
  if (current.length > 0) {
    batches.push(current)
  }
  return batches
}

/**
 * @param {{ name: string, matrix: unknown[][] }[]} sheets in workbook order
 */
export function collectNonEmptyCellsFromSheets(sheets) {
  /** @type {UnstructuredCellItem[]} */
  const all = []
  for (const sheet of sheets) {
    all.push(...collectNonEmptyCellsFromMatrix(sheet.matrix, sheet.name))
  }
  return all
}