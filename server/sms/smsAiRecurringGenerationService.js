import { buildAiRecurringUserPrompt, seasonLabelForYmd } from './smsAiRecurringPrompt.js'
import {
  assertNoCustomerPiiInAiPayload,
  validateGeneratedSmsBody,
} from './smsAiRecurringContentPolicy.js'
import { buildReferenceCorpusForValidation } from './smsAiRecurringCompliance.js'
import { isTooSimilarToRecent } from './smsAiRecurringTextSimilarity.js'
import { defaultSmsAiRecurringGenerationDeps } from './smsAiRecurringOpenAiDeps.js'

export const AI_RECURRING_MAX_REGENERATIONS = 2

const DEFAULT_SYSTEM_PROMPT =
  '당신은 보험 CRM 문자 작성 보조입니다. 출력은 한국어 문자 본문만. 고객명 변수 없이 작성하며 사용자 요청과 검증된 참고자료를 충실히 반영한다.'

/**
 * @param {typeof import('./smsAiRecurringGenerationService.js').generateAiRecurringMessageBody} [_deps]
 */
export async function generateAiRecurringMessageBody(input, deps = defaultSmsAiRecurringGenerationDeps) {
  const generateText = deps.generateText ?? defaultSmsAiRecurringGenerationDeps.generateText

  const built = buildAiRecurringUserPrompt({
    keywords: input.keywords,
    keywordMode: input.keywordMode,
    style: input.style,
    length: input.length,
    extraInstructions: input.extraInstructions,
    scheduledDateYmd: input.scheduledDateYmd,
        sendTime: input.sendTime,
    seasonLabel: input.seasonLabel ?? seasonLabelForYmd(input.scheduledDateYmd),
    recentSummaries: input.recentSummaries,
    referenceSnippets: input.referenceSnippets,
    occurrenceIndex: input.occurrenceIndex,
    targetAggregateText: input.targetAggregateText,
  })

  const referenceCorpus = buildReferenceCorpusForValidation((input.referenceSnippets ?? []).map((ref) => ({ ...ref, normalizedText: String(ref.text ?? '').slice(0, 800) })))

  const piiCheck = assertNoCustomerPiiInAiPayload(built.prompt)
  if (!piiCheck.ok) {
    return {
      ok: false,
      code: 'pii_in_prompt',
      message: '프롬프트에 개인정보 패턴이 감지되었습니다.',
      primaryKeyword: built.primaryKeyword,
      selectedKeywords: built.selectedKeywords,
    }
  }

  const recentBodies = input.recentBodies ?? []
  let lastError = null

  for (let attempt = 0; attempt <= AI_RECURRING_MAX_REGENERATIONS; attempt += 1) {
    let raw
    try {
      raw = await generateText({
        system: DEFAULT_SYSTEM_PROMPT,
        user: attempt && lastError ? `${built.prompt}\n이전 생성 실패 사유: ${lastError.code ?? 'generation_failed'}. 해당 오류를 피하여 다시 작성하세요.` : built.prompt,
        attempt,
      })
    } catch (e) {
      lastError = e
      continue
    }

    const withoutName = String(raw ?? '').replace(/(?:\{고객명\}|\[고객명\])\s*(?:님)?\s*[,，]?\s*/g, '').trim()
    const validated = validateGeneratedSmsBody(withoutName, input.length, {
      referenceCorpus,
      ruleKeywords: input.keywords,
    })
    if (!validated.ok) {
      lastError = validated
      continue
    }
    if (isTooSimilarToRecent(validated.body, recentBodies)) {
      lastError = { code: 'too_similar', message: '최근 문자와 유사합니다.' }
      continue
    }

    return {
      ok: true,
      body: validated.body,
      primaryKeyword: built.primaryKeyword,
      selectedKeywords: built.selectedKeywords,
      attempts: attempt + 1,
    }
  }

  return {
    ok: false,
    code: lastError?.code ?? 'generation_failed',
    message: String(lastError?.message ?? lastError?.publicMessage ?? 'AI 생성에 실패했습니다.'),
    primaryKeyword: built.primaryKeyword,
    selectedKeywords: built.selectedKeywords,
    attempts: AI_RECURRING_MAX_REGENERATIONS + 1,
  }
}