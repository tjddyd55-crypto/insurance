import { ApiError, resolveApiUrl } from '../../../lib/apiClient'

const MSG_PARSE_FAIL = '응답 파싱 실패'

export type CustomerExcelAiConvertMappedColumn = {
  source: string
  target: string
  targetLabel: string
}

export type CustomerExcelAiConvertSummary = {
  mode: 'tabular' | 'unstructured'
  sheetName: string
  totalSourceRows: number
  convertedRows: number
  skippedRows: number
  mappedColumns: CustomerExcelAiConvertMappedColumn[]
  unmappedColumns: string[]
  warnings: string[]
}

export type CustomerExcelAiConvertResult = {
  fileName: string
  fileBase64: string
  summary: CustomerExcelAiConvertSummary
  previewRows: Record<string, string>[]
}

export async function convertCustomerExcelWithAiApi(
  token: string,
  file: File,
): Promise<CustomerExcelAiConvertResult> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch(resolveApiUrl('/api/customers/excel-ai-convert'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  })
  const text = await res.text()
  let data: unknown
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    throw new ApiError(text || MSG_PARSE_FAIL, res.status)
  }
  if (!res.ok) {
    const msg =
      typeof (data as { message?: string })?.message === 'string'
        ? (data as { message: string }).message
        : 'AI 자동 정리에 실패했습니다.'
    throw new ApiError(msg, res.status)
  }
  return data as CustomerExcelAiConvertResult
}

export function customerExcelAiConvertBase64ToFile(fileName: string, fileBase64: string): File {
  const binary = atob(fileBase64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new File([bytes], fileName, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

export function downloadCustomerExcelAiConvertFile(fileName: string, fileBase64: string): void {
  const file = customerExcelAiConvertBase64ToFile(fileName, fileBase64)
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}