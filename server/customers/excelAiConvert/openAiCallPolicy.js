import { callOpenAiResponses, extractOpenAiSafeFailureMeta } from '../../ai-assistant/openaiClient.js'

const DEFAULT_EXCEL_OPENAI_TIMEOUT_MS = 120_000
const DEFAULT_EXCEL_REASONING_EFFORT = 'low'
const MAX_ATTEMPTS = 3
const MAX_RETRY_AFTER_MS = 20_000

/**
 * @param {typeof process.env} env
 * @param {object} [requestOptions]
 */
export function resolveExcelAiConvertReasoningEffort(env = process.env, requestOptions = {}) {
  if (requestOptions.reasoningEffort != null && String(requestOptions.reasoningEffort).trim()) {
    return String(requestOptions.reasoningEffort).trim()
  }
  const fromEnv = String(env.EXCEL_AI_CONVERT_REASONING_EFFORT ?? '').trim()
  if (fromEnv) {
    return fromEnv
  }
  return DEFAULT_EXCEL_REASONING_EFFORT
}

/**
 * @param {unknown} error
 */
function parseRetryAfterMs(error) {
  const err = error && typeof error === 'object' ? error : {}
  const fromMapped = Number(err.retryAfterMs)
  if (Number.isFinite(fromMapped) && fromMapped >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.ceil(fromMapped))
  }
  const headers = err.headers
  if (!headers || typeof headers !== 'object') {
    return 0
  }
  const raw = headers['retry-after'] ?? headers['Retry-After']
  if (raw == null) {
    return 0
  }
  const asNum = Number(raw)
  if (Number.isFinite(asNum) && asNum >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.ceil(asNum * 1000))
  }
  const asDate = Date.parse(String(raw))
  if (Number.isFinite(asDate)) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, asDate - Date.now()))
  }
  return 0
}

/**
 * @param {unknown} error
 */
export function isExcelOpenAiRetryableError(error) {
  const err = error && typeof error === 'object' ? error : {}
  const code = String(err.code ?? '')
  if (
    code === 'OPENAI_QUOTA_EXHAUSTED' ||
    code === 'OPENAI_AUTH_FAILED' ||
    code === 'OPENAI_MODEL_UNAVAILABLE' ||
    code === 'OPENAI_DISABLED' ||
    code === 'OPENAI_CONFIG_MISSING' ||
    code === 'OPENAI_MODEL_MISSING'
  ) {
    return false
  }
  const status = Number(err.status) || extractOpenAiSafeFailureMeta(err).httpStatus
  if (status === 401 || status === 403 || status === 404 || (status >= 400 && status < 500 && status !== 429)) {
    return false
  }
  if (code === 'OPENAI_RATE_LIMIT' || status === 429) {
    return true
  }
  if (code === 'OPENAI_TIMEOUT' || extractOpenAiSafeFailureMeta(err).timeout) {
    return true
  }
  if (status >= 500) {
    return true
  }
  if (code === 'OPENAI_REQUEST_FAILED' && (status === 0 || status >= 500)) {
    return true
  }
  return false
}

/**
 * @param {object} params
 */
function logExcelOpenAiCallFailure({ mappedCode, error, attempt, batchIndex, durationMs, tag }) {
  const meta = extractOpenAiSafeFailureMeta(error)
  const payload = {
    mappedCode,
    httpStatus: meta.httpStatus || undefined,
    openAiCode: meta.openAiCode,
    openAiType: meta.openAiType,
    timeout: meta.timeout || undefined,
    attempt,
    batchIndex: batchIndex ?? undefined,
    durationMs,
    requestId: meta.requestId,
  }
  const line = `[excel-ai-convert] ${tag} ${JSON.stringify(payload)}`
  if (attempt < MAX_ATTEMPTS && isExcelOpenAiRetryableError(error)) {
    console.warn(line)
  } else {
    console.error(line)
  }
}

function backoffMs(attempt, retryAfterMs) {
  if (retryAfterMs > 0) {
    return retryAfterMs
  }
  const base = 500 * 2 ** Math.max(0, attempt - 1)
  return Math.min(8_000, base)
}

/**
 * @param {object} params
 */
function logExcelOpenAiCallOk({ batchIndex, durationMs, attempt, model, inputTokens, cachedTokens, outputTokens, reasoningEffort }) {
  const payload = {
    batchIndex: batchIndex ?? undefined,
    durationMs,
    attempt,
    model: model ?? undefined,
    inputTokens: inputTokens ?? undefined,
    cachedTokens: cachedTokens ?? undefined,
    outputTokens: outputTokens ?? undefined,
    reasoningEffort: reasoningEffort ?? undefined,
  }
  console.log(`[excel-ai-convert] openai_call_ok ${JSON.stringify(payload)}`)
}

/**
 * @param {typeof process.env} [env]
 * @param {{ getDeadlineAt?: () => number | null, sleep?: (ms: number) => Promise<void> }} [hooks]
 */
export function createExcelAiConvertCallOpenAi(env = process.env, hooks = {}) {
  const timeoutMs = Math.max(
    5_000,
    Number(env.EXCEL_AI_CONVERT_OPENAI_TIMEOUT_MS) || DEFAULT_EXCEL_OPENAI_TIMEOUT_MS,
  )
  const sleep = hooks.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  const getDeadlineAt = hooks.getDeadlineAt ?? (() => null)

  return async function excelAiConvertCallOpenAi(args) {
    const { excelCallMeta, ...openAiArgs } = args ?? {}
    const batchIndex = excelCallMeta?.batchIndex
    const mergedRequestOptions = {
      ...(openAiArgs.requestOptions ?? {}),
      timeoutMs: openAiArgs.requestOptions?.timeoutMs ?? timeoutMs,
      maxRetries: 0,
    }
    mergedRequestOptions.reasoningEffort = resolveExcelAiConvertReasoningEffort(env, mergedRequestOptions)
    const reasoningEffort = mergedRequestOptions.reasoningEffort

    let lastError
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const deadlineAt = getDeadlineAt()
      if (deadlineAt != null && Date.now() >= deadlineAt) {
        const budgetErr = Object.assign(new Error('UNSTRUCTURED_TIME_LIMIT'), {
          code: 'UNSTRUCTURED_TIME_LIMIT',
          status: 400,
        })
        throw budgetErr
      }
      const started = Date.now()
      const callOpenAi = hooks.callOpenAiResponses ?? callOpenAiResponses
      try {
        const result = await callOpenAi({ ...openAiArgs, requestOptions: mergedRequestOptions }, env)
        const usage = result?.usage ?? {}
        logExcelOpenAiCallOk({
          batchIndex,
          durationMs: Date.now() - started,
          attempt,
          model: usage.model,
          inputTokens: usage.inputTokens,
          cachedTokens: usage.cachedTokens,
          outputTokens: usage.outputTokens,
          reasoningEffort,
        })
        return result
      } catch (error) {
        lastError = error
        const mappedCode = String(error?.code ?? 'OPENAI_REQUEST_FAILED')
        logExcelOpenAiCallFailure({
          mappedCode,
          error,
          attempt,
          batchIndex,
          durationMs: Date.now() - started,
          tag: 'openai_call_failed',
        })
        if (attempt >= MAX_ATTEMPTS || !isExcelOpenAiRetryableError(error)) {
          throw error
        }
        const retryAfterMs = parseRetryAfterMs(error)
        let waitMs = backoffMs(attempt, retryAfterMs)
        if (deadlineAt != null) {
          waitMs = Math.min(waitMs, Math.max(0, deadlineAt - Date.now()))
        }
        if (waitMs <= 0) {
          throw error
        }
        await sleep(waitMs)
      }
    }
    throw lastError
  }
}