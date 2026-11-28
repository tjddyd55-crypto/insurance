import assert from 'node:assert/strict'
import { test } from 'node:test'
import OpenAI from 'openai'

import { callOpenAiResponses } from './openaiClient.js'

test('optional image input preserves the previous text-only Responses payload and result', async (t) => {
  const previousKey = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'test-key'
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previousKey
  })

  let status = 'completed'
  const post = t.mock.method(OpenAI.prototype, 'post', () => ({
    _thenUnwrap: (convert) => Promise.resolve(convert({
      id: 'response-id',
      status,
      output: [{ type: 'message', content: [{ type: 'output_text', text: '{}' }] }],
      usage: { input_tokens: 5, output_tokens: 2, input_tokens_details: { cached_tokens: 1 } },
    })),
  }))

  const env = { OPENAI_ENABLED: '1', OPENAI_API_KEY: 'test-key', OPENAI_MODEL: 'test-model' }
  const params = {
    developerInstructions: 'instructions',
    userInput: 'plain text',
    jsonSchema: { name: 'test_schema', schema: { type: 'object' } },
  }
  const previousPayload = {
    model: 'test-model',
    input: [{ role: 'developer', content: 'instructions' }, { role: 'user', content: 'plain text' }],
    reasoning: { effort: 'medium' },
    text: { format: { type: 'json_schema', name: 'test_schema', schema: { type: 'object' }, strict: true } },
  }
  for (const textParams of [params, { ...params, imageDataUrl: undefined }]) {
    const output = await callOpenAiResponses(textParams, env)
    const [url, sdkOptions] = post.mock.calls.at(-1).arguments
    assert.equal(url, '/responses')
    assert.deepEqual(sdkOptions.body, previousPayload)
    assert.deepEqual(output, {
      outputText: '{}',
      usage: {
        model: 'test-model', inputTokens: 5, outputTokens: 2, cachedTokens: 1,
        durationMs: output.usage.durationMs, requestId: 'response-id',
      },
    })
  }
  await callOpenAiResponses({ developerInstructions: 'instructions', userInput: 'plain text' }, env)
  const { text, ...previousUnstructuredPayload } = previousPayload
  assert.ok(text)
  assert.deepEqual(post.mock.calls.at(-1).arguments[1].body, previousUnstructuredPayload)

  status = 'incomplete'
  const imageDataUrl = 'data:image/png;base64,AA=='
  const imageOutput = await callOpenAiResponses({ ...params, imageDataUrl }, env)
  assert.equal(imageOutput.outputText, '')
  assert.equal(imageOutput.usage.inputTokens, 5)
  assert.deepEqual(post.mock.calls.at(-1).arguments[1].body, {
    ...previousPayload,
    input: [previousPayload.input[0], { role: 'user', content: [
      { type: 'input_text', text: 'plain text' },
      { type: 'input_image', image_url: imageDataUrl, detail: 'high' },
    ] }],
  })
  assert.equal((await callOpenAiResponses(params, env)).outputText, '{}')
})
