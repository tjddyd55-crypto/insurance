import { formatCustomerQuerySchemaForPrompt } from '../../shared/ai-assistant/customer-query/formatSchemaForPrompt.js'
import { assertOpenAiReady, getOpenAiConfig } from '../ai-assistant/openaiConfig.js'
import { callOpenAiResponses, formatOpenAiFailureReason } from '../ai-assistant/openaiClient.js'
import { SMS_AI_GROUP_QUERY_JSON_SCHEMA } from './aiSmsGroupQuerySchema.js'
import { getKstDateString } from '../../shared/dateTimeKst.js'

export const SMS_AI_GROUP_PARSE_SYSTEM = `You convert Korean natural-language customer targeting requests into structured customerQuery filters for ONE FC SMS recipient group creation.

Rules:
- Output ONLY structured filters from the catalog below. Never invent fields or SQL.
- customerQuery.logic must ALWAYS be the string "AND". Never use "OR" or any other value for logic.
- Express OR only via customerQuery.anyOf (each item is one alternative group with filters[] combined by AND inside the group).
- Default combination is AND via customerQuery.filters.
- Use customerQuery.anyOf for OR between alternative groups. Each anyOf item has filters[] (AND inside the group).
- Example OR: "40세 이상 남성 또는 50세 이상 여성" → anyOf:[{filters:[male, age40+]},{filters:[female, age50+]}].
- Example mixed: "(A 또는 B) 이면서 C" → filters:[C], anyOf:[{filters:[A]},{filters:[B]}].
- Empty phone/address/email uses IS_EMPTY; has value uses IS_NOT_EMPTY (also IS_NULL/IS_NOT_NULL when catalog lists them).
- "연락처 없음" → customer.phone IS_EMPTY. "자동차 정보 없음" → customer.vehicleProfile IS_EMPTY.
- "병력 미기재" → customer.medicalHistoryRecord EQ NOT_RECORDED (기존 CRM 기록 기준, 실제 건강 상태 아님).
- If a concept is missing from the catalog, set customerQuery.unsupportedField to that concept and return empty filters.
- If the request is ambiguous (e.g. missing threshold), set requiresClarification=true and ask in Korean via clarificationQuestion.
- Never widen or drop conditions. Never return empty filters to mean "all customers" unless the user explicitly asked for every customer.
- suggestedGroupName: short Korean label (e.g. "50세 이상 남성 · 상령일 30일 이내"). No quotes.
- Age: customer.insuranceAge (보험나이) and customer.internationalAge (만나이). Never swap them silently — set ageBasisNote to which you used.
- If the user says 만/만나이/만 나이, use customer.internationalAge with BETWEEN (same pattern as insuranceAge). If only "N세 이상" without basis, use customer.insuranceAge and ageBasisNote "보험나이 (기본 기준)".
- customer.internationalAge and customer.insuranceAge operators are ONLY EQ and BETWEEN (not GTE/LTE); e.g. "만 50세 이상" → internationalAge BETWEEN 50 and 120.
- customer.insuranceAge operators are ONLY EQ and BETWEEN (not GTE/GT/LTE/LT). For "50세 이상" use BETWEEN value=50 valueTo=120. For "50세 이하" use BETWEEN 0 and 50. For "40대" use BETWEEN 40 and 49. For "30세 이상 50세 이하" use BETWEEN 30 and 50.
- "이번 달/다음 달/이번 주/다음 주 생일" → customer.birthdayAnniversary operator PERIOD with token THIS_MONTH, NEXT_MONTH, THIS_WEEK, or NEXT_WEEK. Never use customer.birthDate PERIOD for 생일 기념일.
- "상령일 N일 이내/일주일 남은" → customer.nextAgeDate operator BETWEEN with value=todayKst and valueTo=todayKst+N (inclusive both ends). Do NOT use EQ for a single future day when the user meant a window.
- "자동차보험 만기 N일 이내" means BETWEEN todayKst and todayKst+N inclusive. Do NOT use LAST_30_DAYS (that is the past). todayKst is provided in the user payload; compute dates in Asia/Seoul.
- Auto insurance expiry: prefer vehicle.renewalDate or customer.primaryCarRenewalDate from the catalog. Business/car/fire "정보가 있는" uses IS_NOT_NULL on the corresponding catalog field (e.g. customer.businessNumber, vehicle.carNumber, fireLocation.address).
- gender canonical values: MALE/FEMALE in filters; server normalizes.
- Relative dates use PERIOD tokens when they match exactly (THIS_MONTH, NEXT_MONTH, THIS_WEEK, etc.).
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
        userInput: JSON.stringify({ userMessage: text.slice(0, 2000), todayKst: getKstDateString() }),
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