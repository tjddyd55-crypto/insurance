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

export type CustomerExcelAiConvertJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'partial_failed'
  | 'failed'

export type CustomerExcelAiConvertJobProgress = {
  jobId: string
  status: CustomerExcelAiConvertJobStatus
  stage?: string
  totalBatches: number
  completedBatches: number
  totalChunks?: number
  completedChunks?: number
  failedChunks?: number
  convertedRows: number
}

export type CustomerExcelAiConvertJobPollResult = CustomerExcelAiConvertJobProgress & {
  result?: CustomerExcelAiConvertResult
  error?: { message: string; status: number }
}

async function parseJsonResponse(res: Response): Promise<unknown> {
  const text = await res.text()
  try {
    return text ? JSON.parse(text) : {}
  } catch {
    throw new ApiError(text || MSG_PARSE_FAIL, res.status)
  }
}

function assertOk(data: unknown, res: Response, fallbackMessage: string): void {
  if (!res.ok) {
    const msg =
      typeof (data as { message?: string })?.message === 'string'
        ? (data as { message: string }).message
        : fallbackMessage
    throw new ApiError(msg, res.status)
  }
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
  const data = await parseJsonResponse(res)
  assertOk(data, res, 'AI 자동 정리에 실패했습니다.')
  return data as CustomerExcelAiConvertResult
}

export async function startCustomerExcelAiConvertJobApi(
  token: string,
  file: File,
): Promise<CustomerExcelAiConvertJobProgress> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch(resolveApiUrl('/api/customers/excel-ai-convert/jobs'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  })
  const data = await parseJsonResponse(res)
  assertOk(data, res, 'AI 자동 정리 작업을 시작하지 못했습니다.')
  return data as CustomerExcelAiConvertJobProgress
}

export async function getCustomerExcelAiConvertJobApi(
  token: string,
  jobId: string,
): Promise<CustomerExcelAiConvertJobPollResult> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  const res = await fetch(resolveApiUrl(`/api/customers/excel-ai-convert/jobs/${encodeURIComponent(jobId)}`), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  })
  const data = await parseJsonResponse(res)
  assertOk(data, res, 'AI 변환 작업 상태를 가져오지 못했습니다.')
  return data as CustomerExcelAiConvertJobPollResult
}

export type CustomerExcelAiConvertCurrentJobResponse = {
  job: CustomerExcelAiConvertJobPollResult | null
}

export async function getCurrentCustomerExcelAiConvertJobApi(
  token: string,
): Promise<CustomerExcelAiConvertJobPollResult | null> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  const res = await fetch(resolveApiUrl('/api/customers/excel-ai-convert/jobs/current'), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  })
  const data = await parseJsonResponse(res)
  assertOk(data, res, '진행 중인 AI 변환 작업을 가져오지 못했습니다.')
  const job = (data as CustomerExcelAiConvertCurrentJobResponse).job
  return job ?? null
}

export async function dismissCustomerExcelAiConvertJobApi(token: string, jobId: string): Promise<void> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  const res = await fetch(
    resolveApiUrl(`/api/customers/excel-ai-convert/jobs/${encodeURIComponent(jobId)}/dismiss`),
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    },
  )
  const data = await parseJsonResponse(res)
  assertOk(data, res, 'AI 변환 작업을 닫지 못했습니다.')
}

export async function retryFailedCustomerExcelAiConvertJobApi(
  token: string,
  jobId: string,
): Promise<CustomerExcelAiConvertJobPollResult> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  const res = await fetch(
    resolveApiUrl(`/api/customers/excel-ai-convert/jobs/${encodeURIComponent(jobId)}/retry-failed`),
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    },
  )
  const data = await parseJsonResponse(res)
  assertOk(data, res, '실패 구간 재시도를 시작하지 못했습니다.')
  return data as CustomerExcelAiConvertJobPollResult
}

export type CustomerExcelAiConvertPollOptions = {
  pollIntervalMs?: number
  onProgress?: (progress: CustomerExcelAiConvertJobPollResult) => void
  signal?: AbortSignal
}

const POLL_INTERVAL_MS = 2000
const POLL_NETWORK_RETRIES = 3

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = window.setTimeout(() => resolve(), ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Starts async conversion when supported; falls back to sync POST if jobs endpoint is missing (404).
 */
export async function convertCustomerExcelWithAiPollingApi(
  token: string,
  file: File,
  options: CustomerExcelAiConvertPollOptions = {},
): Promise<CustomerExcelAiConvertResult> {
  const pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS
  let started: CustomerExcelAiConvertJobProgress | null = null
  try {
    started = await startCustomerExcelAiConvertJobApi(token, file)
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return convertCustomerExcelWithAiApi(token, file)
    }
    throw err
  }

  const jobId = started.jobId
  options.onProgress?.({
    jobId,
    status: started.status,
    totalBatches: started.totalBatches,
    completedBatches: started.completedBatches,
    convertedRows: 0,
  })

  for (;;) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
    let snapshot: CustomerExcelAiConvertJobPollResult | null = null
    let lastNetworkError: unknown
    for (let attempt = 0; attempt < POLL_NETWORK_RETRIES; attempt += 1) {
      try {
        snapshot = await getCustomerExcelAiConvertJobApi(token, jobId)
        lastNetworkError = null
        break
      } catch (err) {
        lastNetworkError = err
        if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408) {
          throw err
        }
        await sleep(400 * (attempt + 1), options.signal)
      }
    }
    if (!snapshot) {
      throw lastNetworkError instanceof Error
        ? lastNetworkError
        : new ApiError('AI 변환 작업 상태를 확인하지 못했습니다.', 0)
    }

    options.onProgress?.(snapshot)
    if (
      (snapshot.status === 'completed' || snapshot.status === 'partial_failed') &&
      snapshot.result
    ) {
      return snapshot.result
    }
    if (snapshot.status === 'failed') {
      const msg = snapshot.error?.message ?? 'AI 자동 정리에 실패했습니다.'
      throw new ApiError(msg, snapshot.error?.status ?? 500)
    }
    await sleep(pollIntervalMs, options.signal)
  }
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