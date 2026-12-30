import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  extractOpenAiSafeFailureMeta,
  formatOpenAiFailureReason,
  mapOpenAiError,
} from '../../ai-assistant/openaiClient.js'
import { createExcelAiConvertCallOpenAi, isExcelOpenAiRetryableError } from './openAiCallPolicy.js'

test('extractOpenAiSafeFailureMeta detects APIConnectionTimeoutError when err.name is Error', () => {
  class APIConnectionTimeoutError extends Error {
    constructor() {
      super('Request timed out')
      this.name = 'Error'
    }
  }
  const err = new APIConnectionTimeoutError()
  const meta = extractOpenAiSafeFailureMeta(err)
  assert.equal(meta.timeout, true)
  assert.match(formatOpenAiFailureReason(err), /timeout=yes/)
})

test('isExcelOpenAiRetryableError excludes quota and includes rate limit', () => {
  assert.equal(
    isExcelOpenAiRetryableError(Object.assign(new Error('x'), { code: 'OPENAI_QUOTA_EXHAUSTED' })),
    false,
  )
  assert.equal(
    isExcelOpenAiRetryableError(Object.assign(new Error('x'), { code: 'OPENAI_RATE_LIMIT', status: 429 })),
    true,
  )
  assert.equal(
    isExcelOpenAiRetryableError(Object.assign(new Error('x'), { code: 'OPENAI_TIMEOUT', timeout: true })),
    true,
  )
})

test('createExcelAiConvertCallOpenAi retries retryable errors with injected sleep', async () => {
  let calls = 0
  const sleepLog = []
  const client = createExcelAiConvertCallOpenAi(process.env, {
    sleep: async (ms) => {
      sleepLog.push(ms)
    },
    callOpenAiResponses: async () => {
      calls += 1
      throw Object.assign(new Error('rate'), {
        code: 'OPENAI_RATE_LIMIT',
        status: 429,
        headers: { 'retry-after': '1' },
      })
    },
  })
  await assert.rejects(() => client({ developerInstructions: 'd', userInput: 'u' }))
  assert.equal(calls, 3)
  assert.ok(sleepLog.length >= 2)
  assert.ok(sleepLog.every((ms) => ms <= 20_000))
})

test('createExcelAiConvertCallOpenAi sleeps mapped 429 Retry-After before retry', async () => {
  let calls = 0
  const sleepLog = []
  const client = createExcelAiConvertCallOpenAi(process.env, {
    sleep: async (ms) => {
      sleepLog.push(ms)
    },
    callOpenAiResponses: async () => {
      calls += 1
      throw mapOpenAiError({
        status: 429,
        headers: { 'retry-after': '3' },
      })
    },
  })
  await assert.rejects(() => client({ developerInstructions: 'd', userInput: 'u' }))
  assert.equal(calls, 3)
  assert.ok(sleepLog.length >= 1)
  assert.equal(sleepLog[0], 3000)
  assert.ok(sleepLog.every((ms) => ms <= 20_000))
})

test('createExcelAiConvertCallOpenAi does not retry non-retryable 400', async () => {
  let calls = 0
  const client = createExcelAiConvertCallOpenAi(process.env, {
    sleep: async () => {},
    callOpenAiResponses: async () => {
      calls += 1
      throw Object.assign(new Error('bad'), {
        code: 'OPENAI_REQUEST_FAILED',
        status: 400,
      })
    },
  })
  await assert.rejects(() => client({ developerInstructions: 'd', userInput: 'u' }))
  assert.equal(calls, 1)
})