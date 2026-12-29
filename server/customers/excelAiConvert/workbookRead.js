import * as XLSX from 'xlsx'

import { readWorkbookFromBuffer } from '../../ai-assistant/customer-import/workbookReader.js'

function bufferLooksLikeUtf8Bom(buffer) {
  return buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf
}

function bufferDecodesAsUtf8(buffer) {
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    return typeof decoded === 'string'
  } catch {
    return false
  }
}

/**
 * CP949/EUC-KR vs UTF-8 for CSV only (xlsx/xls unchanged via shared reader).
 * @param {Buffer} buffer
 */
export function decodeCsvBufferToText(buffer) {
  if (bufferLooksLikeUtf8Bom(buffer)) {
    return buffer.toString('utf8')
  }
  if (bufferDecodesAsUtf8(buffer)) {
    return buffer.toString('utf8')
  }
  return new TextDecoder('euc-kr').decode(buffer)
}

function readSheetsFromWorkbook(wb) {
  return wb.SheetNames.map((name) => {
    const sheet = wb.Sheets[name]
    const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false })
    return { name, matrix }
  })
}

/**
 * @param {Buffer} buffer
 * @param {'xlsx'|'xls'|'csv'} fileType
 */
export function readCustomerImportWorkbook(buffer, fileType) {
  if (fileType !== 'csv') {
    return readWorkbookFromBuffer(buffer, fileType)
  }
  try {
    const data = decodeCsvBufferToText(buffer)
    const wb = XLSX.read(data, { type: 'string', cellDates: true, codepage: 65001 })
    return { sheets: readSheetsFromWorkbook(wb) }
  } catch {
    throw Object.assign(new Error('MALFORMED_FILE'), { code: 'MALFORMED_FILE' })
  }
}