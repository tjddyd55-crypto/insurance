import { formatCustomerQuerySchemaForPrompt } from '../../shared/ai-assistant/customer-query/formatSchemaForPrompt.js'
import { assertOpenAiReady, getOpenAiConfig } from '../ai-assistant/openaiConfig.js'
import { callOpenAiResponses, formatOpenAiFailureReason } from '../ai-assistant/openaiClient.js'
import { SMS_AI_GROUP_QUERY_JSON_SCHEMA } from './aiSmsGroupQuerySchema.js'

const SMS_AI_GROUP_PARSE_SYSTEM = `You convert Korean natural-language customer targeting requests into structured customerQuery filters for ONE FC SMS recipient group creation.

Rules:
- Output ONLY structured filters from the catalog below. Never invent fields or SQL.
- AND semantics only. Every user condition must appear as a filter when supported.
- If a concept is missing from the catalog, set customerQuery.unsupportedField to that concept and return empty filters.
- If the request is ambiguous (e.g. unclear age basis, missing threshold), set requiresClarification=true and ask in Korean via clarificationQuestion.
- Never widen or drop conditions. Never return empty filters to mean "all customers" unless the user explicitly asked for every customer.
- suggestedGroupName: short Korean label (e.g. "50세 이상 남성 · 상령일 30일 이내"). No quotes.
- ageBasisNote: when age/세/대/보험나이 is used, state which basis you applied (보험나이 or 만나이/보험나이 정책). If the user did not specify age basis, prefer insurance age (보험나이) and say so in ageBasisNote.
- gender canonical values: MALE/FEMALE in filters; server normalizes.
- Relative dates use PERIOD tokens when possible.
- Do not include customer names, phones, or PII in output.
- limit may be null (server uses its own cap).

${formatCustomerQuerySchemaForPrompt()}`

export function validateAiSmsGroupInputText(text) {
  const normalized = String(text ?? '').trim()
  if (!normalized) {
    return {
      ok: false,
      code: 'TEXT_REQUIRED',
      message: '고객 조건을 입력해 주세요.',
    }
  }
  if (normalized.length > 2000) {
    return {
      ok: false,
      code: 'TEXT_TOO_LONG',
      message: '입력이 너무 깁니다. 조건을 짧게 나눠서 다시 시도해 주세요.',
    }
  }
  return { ok: true, text: normalized }
}

/**
 * @param {{ text: string; env?: object }} input
 */
export async function parseAiSmsGroupNaturalLanguage(input) {
  const validatedText = validateAiSmsGroupInputText(input.text)
  if (!validatedText.ok) {
    return validatedText
  }
  const text = validatedText.text

  const env = input.env ?? process.env
  try {
    assertOpenAiReady(env)
  } catch {
    return {
      ok: false,
      code: 'OPENAI_DISABLED',
      message: 'AI 조건 분석을 사용할 수 없습니다. 관리자에게 OpenAI 설정을 확인해 주세요.',
    }
  }

  const cfg = getOpenAiConfig(env)

  try {
    const { outputText, usage } = await callOpenAiResponses(
      {
        developerInstructions: SMS_AI_GROUP_PARSE_SYSTEM,
        userInput: JSON.stringify({ userMessage: text.slice(0, 2000) }),
        jsonSchema: SMS_AI_GROUP_QUERY_JSON_SCHEMA,
      },
      env,
    )
    const parsed = JSON.parse(outputText)
    console.info(
      '[sms-ai-group-parse]',
      JSON.stringify({
        callType: 'sms_ai_group_parser',
        model: usage?.model ?? cfg.model,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        durationMs: usage?.durationMs ?? null,
        requestId: usage?.requestId ?? null,
      }),
    )
    return { ok: true, parsed, usage: { ...usage, callType: 'sms_ai_group_parser' } }
  } catch (error) {
    const reason = formatOpenAiFailureReason(error, 'sms_ai_group_parser')
    const code = String(error?.code ?? 'OPENAI_REQUEST_FAILED')
    const status = Number(error?.status ?? 502)
    const message =
      code === 'OPENAI_RATE_LIMIT'
        ? 'AI 서비스가 잠시 바쁩니다. 잠시 후 다시 시도해 주세요.'
        : code === 'OPENAI_QUOTA_EXHAUSTED'
          ? 'AI 사용 할당량이 부족합니다. 관리자에게 문의해 주세요.'
          : 'AI 조건 분석에 실패했습니다. 네트워크를 확인하고 다시 시도해 주세요.'
    return {
      ok: false,
      code,
      status,
      message,
      failureReason: reason,
    }
  }
}