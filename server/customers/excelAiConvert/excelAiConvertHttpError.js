import { mapOpenAiDisabledError } from './convertService.js'

const CLIENT_ERROR_CODES = new Set([
  'INVALID_FILE_TYPE',
  'EMPTY_FILE',
  'UNREADABLE_FILE',
  'ROW_LIMIT',
  'NO_DATA',
  'UNSTRUCTURED_ROW_LIMIT',
  'UNSTRUCTURED_TIME_LIMIT',
])

export function mapExcelAiConvertHttpError(error) {
  const openAi = mapOpenAiDisabledError(error)
  if (openAi) {
    return openAi
  }
  const code = String(error?.code ?? '')
  if (code === 'MALFORMED_FILE' || code === 'UNREADABLE_FILE') {
    return { status: 400, message: '엑셀 파일을 읽을 수 없습니다.' }
  }
  if (CLIENT_ERROR_CODES.has(code)) {
    return {
      status: Number(error?.status) || 400,
      message: typeof error?.message === 'string' ? error.message : '요청을 처리할 수 없습니다.',
    }
  }
  return { status: 500, message: '엑셀 변환에 실패했습니다. 잠시 후 다시 시도해 주세요.' }
}