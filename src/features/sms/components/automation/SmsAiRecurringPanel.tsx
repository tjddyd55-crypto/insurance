import FormButton from '../../../../components/form/FormButton'
import FormInput from '../../../../components/form/FormInput'
import FormSelect from '../../../../components/form/FormSelect'
import type { useSmsAiRecurringState } from '../../hooks/useSmsAiRecurringState'
import type { AiRecurringConfig } from '../../types/smsAiRecurringTypes'

type State = ReturnType<typeof useSmsAiRecurringState>

type Props = {
  state: State
  variant: 'pc' | 'mobile'
}

function KeywordFields({
  config,
  onChange,
}: {
  config: AiRecurringConfig
  onChange: (patch: Partial<AiRecurringConfig>) => void
}) {
  const keywords = config.keywords.length ? config.keywords : ['']
  return (
    <div className="sms-ai-recurring__keywords">
      {keywords.map((kw, idx) => (
        <div key={idx} className="sms-ai-recurring__keyword-row">
          <FormInput
            value={kw}
            onChange={(e) => {
              const next = [...keywords]
              next[idx] = e.target.value
              onChange({ keywords: next })
            }}
          />
          {keywords.length > 1 ? (
            <FormButton
              type="button"
              variant="secondary"
              onClick={() => onChange({ keywords: keywords.filter((_, i) => i !== idx) })}
            >
              삭제
            </FormButton>
          ) : null}
        </div>
      ))}
      <FormButton
        type="button"
        variant="secondary"
        onClick={() => onChange({ keywords: [...keywords, ''] })}
      >
        키워드 추가
      </FormButton>
      <p className="sms-automation-rules__hint">
        최소 1개 키워드가 필요합니다. 매월 29~31일 설정 시 해당 일이 없는 달에는 말일에 발송됩니다.
      </p>
    </div>
  )
}

export default function SmsAiRecurringPanel({ state, variant }: Props) {
  const showEditor = state.isCreating || state.selectedId != null
  const rootMod =
    variant === 'pc' ? 'sms-automation-rules-page--pc' : 'sms-automation-rules-page--mobile'

  return (
    <div className={`sms-ai-recurring-panel ${rootMod}`}>
      <div className="sms-ai-recurring-panel__layout">
        <section className="sms-automation-rules__list-panel">
          <div className="sms-automation-rules__list-actions">
            <FormButton type="button" onClick={state.startCreate}>
              AI 정기 규칙 추가
            </FormButton>
          </div>
          {state.loading ? <p className="sms-automation-rules__muted">불러오는 중…</p> : null}
          <ul className="sms-automation-rules__list">
            {state.rules.map((rule) => (
              <li key={rule.id}>
                <button
                  type="button"
                  className={`sms-automation-rules__list-item${state.selectedId === rule.id ? ' sms-automation-rules__list-item--active' : ''}`}
                  onClick={() => state.selectRule(rule.id)}
                >
                  <strong>{rule.ruleName}</strong>
                  <span className="sms-automation-rules__muted">
                    {rule.aiRecurring?.keywords?.slice(0, 3).join(', ') || '키워드 없음'} ·{' '}
                    {rule.isActive ? '사용' : '중지'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="sms-ai-recurring-panel__editor">
          {showEditor ? (
            <>
              <FormInput label="자동발송 이름" value={state.ruleName} onChange={(e) => state.setRuleName(e.target.value)} />
              <label className="form-field">
                <span className="form-field__label">사용 여부</span>
                <input type="checkbox" checked={state.isActive} onChange={(e) => state.setIsActive(e.target.checked)} />
              </label>
              <label className="sms-automation-rules__field">
                <span className="sms-automation-rules__label">생성 모드</span>
                <FormSelect
                  value={state.config.generationMode}
                  onChange={(e) =>
                    state.setConfig({
                      ...state.config,
                      generationMode: e.target.value as AiRecurringConfig['generationMode'],
                    })
                  }
                  options={[
                    { value: 'keyword', label: '키워드' },
                    { value: 'reference', label: '참고자료' },
                    { value: 'mixed', label: '혼합 (권장)' },
                  ]}
                />
              </label>
              <label className="sms-automation-rules__field">
                <span className="sms-automation-rules__label">발송 방식</span>
                <FormSelect
                  value={state.config.sendMode}
                  onChange={(e) =>
                    state.setConfig({ ...state.config, sendMode: e.target.value as AiRecurringConfig['sendMode'] })
                  }
                  options={[
                    { value: 'auto', label: 'AI 작성 후 자동 발송' },
                    { value: 'confirm', label: 'AI 작성 후 확인 및 발송' },
                  ]}
                />
              </label>
              <label className="sms-automation-rules__field">
                <span className="sms-automation-rules__label">발송 주기</span>
                <FormSelect
                  value={state.config.scheduleType}
                  onChange={(e) =>
                    state.setConfig({
                      ...state.config,
                      scheduleType: e.target.value as AiRecurringConfig['scheduleType'],
                    })
                  }
                  options={[
                    { value: 'daily', label: '매일' },
                    { value: 'weekly', label: '매주' },
                    { value: 'biweekly', label: '격주' },
                    { value: 'monthly', label: '매월' },
                    { value: 'every_n_days', label: 'N일마다' },
                    { value: 'every_n_weeks', label: 'N주마다' },
                  ]}
                />
              </label>
              <label className="sms-automation-rules__field">
                <span className="sms-automation-rules__label">발송 시간 (HH:mm)</span>
                <FormInput
                  value={state.config.sendTime}
                  onChange={(e) => state.setConfig({ ...state.config, sendTime: e.target.value })}
                />
              </label>
              <label className="sms-automation-rules__field">
                <span className="sms-automation-rules__label">시작일</span>
                <FormInput
                  type="date"
                  value={state.config.startDate}
                  onChange={(e) => state.setConfig({ ...state.config, startDate: e.target.value })}
                />
              </label>
              <label className="sms-automation-rules__field">
                <span className="sms-automation-rules__label">종료일 (선택)</span>
                <FormInput
                  type="date"
                  value={state.config.endDate ?? ''}
                  onChange={(e) =>
                    state.setConfig({ ...state.config, endDate: e.target.value.trim() || null })
                  }
                />
              </label>
              {state.config.scheduleType === 'monthly' ? (
                <label className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">매월 발송일 (29~31은 말일 보정)</span>
                  <FormInput
                    type="number"
                    value={String(state.config.monthDay)}
                    onChange={(e) =>
                      state.setConfig({ ...state.config, monthDay: Number(e.target.value) || 1 })
                    }
                  />
                </label>
              ) : null}
              <label className="sms-automation-rules__field">
                <span className="sms-automation-rules__label">대상</span>
                <FormSelect
                  value={state.config.targetType}
                  onChange={(e) =>
                    state.setConfig({
                      ...state.config,
                      targetType: e.target.value as AiRecurringConfig['targetType'],
                    })
                  }
                  options={[
                    { value: 'manual_group', label: '수동 그룹' },
                    { value: 'ai_group', label: 'AI 그룹' },
                    { value: 'all_sendable', label: '전체 발송 가능 고객' },
                  ]}
                />
              </label>
              {state.config.targetType !== 'all_sendable' ? (
                <label className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">그룹 ID</span>
                  <FormInput
                    type="number"
                    value={state.config.groupId ? String(state.config.groupId) : ''}
                    onChange={(e) =>
                      state.setConfig({ ...state.config, groupId: Number(e.target.value) || null })
                    }
                  />
                </label>
              ) : null}
              <label className="sms-automation-rules__field">
                <span className="sms-automation-rules__label">발신번호 ID</span>
                <FormInput
                  type="number"
                  value={state.config.senderNumberId ? String(state.config.senderNumberId) : ''}
                  onChange={(e) =>
                    state.setConfig({ ...state.config, senderNumberId: Number(e.target.value) || 0 })
                  }
                />
              </label>
              <label className="sms-automation-rules__field">
                <span className="sms-automation-rules__label">참고 기간</span>
                <FormSelect
                className="sms-automation-rules__control"
                value={state.config.referencePeriodDays == null ? 'all' : String(state.config.referencePeriodDays)}
                onChange={(e) =>
                  state.setConfig({
                    ...state.config,
                    referencePeriodDays: e.target.value === 'all' ? null : Number(e.target.value),
                  })
                }
                  options={[
                    { value: '7', label: '참고 7일' },
                    { value: '14', label: '참고 14일' },
                    { value: '30', label: '참고 30일 (기본)' },
                    { value: '90', label: '참고 90일' },
                    { value: 'all', label: '참고 전체' },
                  ]}
                />
              </label>
              <KeywordFields
                config={state.config}
                onChange={(patch) => state.setConfig({ ...state.config, ...patch })}
              />
              <div className="sms-ai-recurring-panel__actions">
                <FormButton type="button" onClick={() => void state.saveRule()} disabled={state.saving}>
                  저장
                </FormButton>
                {state.selectedId ? (
                  <FormButton type="button" variant="secondary" onClick={() => void state.removeRule()} disabled={state.saving}>
                    삭제
                  </FormButton>
                ) : null}
                {state.selectedId ? (
                  <FormButton type="button" variant="secondary" onClick={() => void state.loadPreview()} disabled={state.previewLoading}>
                    AI 미리보기
                  </FormButton>
                ) : null}
              </div>
              {state.preview ? <AiRecurringPreviewBox preview={state.preview} /> : null}
            </>
          ) : (
            <p className="sms-automation-rules__muted">AI 정기 규칙을 선택하거나 새로 추가하세요.</p>
          )}
        </section>
      </div>
    </div>
  )
}

function AiRecurringPreviewBox({
  preview,
}: {
  preview: { messageBody: string; messageType: string; byteLength: number; referenceSources: unknown[] }
}) {
  const body = preview.messageBody
  const meta = `${preview.messageType} · ${preview.byteLength}byte`
  const sources = preview.referenceSources.length
  return (
    <div className="sms-ai-recurring-preview">
      <p className="sms-automation-rules__hint">미리보기는 예시이며 실제 회차마다 새로 생성됩니다. 미리보기로 발송되지 않습니다.</p>
      <pre className="sms-ai-recurring-preview__body">{body}</pre>
      <p className="sms-automation-rules__muted">{meta}</p>
      {sources > 0 ? (
        <p className="sms-automation-rules__muted">참고자료 {sources}건 사용 (고객 문자에는 미포함)</p>
      ) : null}
    </div>
  )
}