import { useState } from 'react'
import { Link } from 'react-router-dom'
import FormButton from '../../../../components/form/FormButton'
import FormInput from '../../../../components/form/FormInput'
import FormSelect from '../../../../components/form/FormSelect'
import FormTextarea from '../../../../components/form/FormTextarea'
import Modal from '../../../../components/ui/Modal'
import type { useSmsAiRecurringState } from '../../hooks/useSmsAiRecurringState'
import type {
  AiRecurringConfig,
  AiRecurringOccurrenceHistory,
  AiRecurringPinnedNextOccurrence,
  AiRecurringPreview,
  AiRecurringRule,
} from '../../types/smsAiRecurringTypes'
import {
  formatAiRecurringAiStatusLabel,
  formatAiRecurringApprovalLabel,
  formatAiRecurringExcludedReasonsSummary,
  formatAiRecurringFailureReason,
  formatAiRecurringReviewReason,
  formatAiRecurringSendStatusLabel,
  formatAiRecurringTargetTypeLabel,
} from '../../utils/smsAiRecurringOccurrenceLabels'
import { ensureKeywordInputRows, validateAiRecurringKeywords } from '../../utils/smsAiRecurringKeywords'
import {
  formatAiRecurringRuleLastRunStatusLabel,
  formatAiRecurringScheduleKst,
  summarizeAiRecurringKeywords,
} from '../../utils/smsAiRecurringRuleListFormat'
import {
  AI_RECURRING_WEEKDAY_OPTIONS,
  scheduleNeedsAnchorStartDate,
  scheduleNeedsIntervalN,
  scheduleNeedsMonthDay,
  scheduleNeedsWeekdays,
  toggleAiRecurringWeekday,
} from '../../utils/smsAiRecurringWeekdays'

type State = ReturnType<typeof useSmsAiRecurringState>

type Props = {
  state: State
  variant: 'pc' | 'mobile'
}

function KeywordSection({
  config,
  onChange,
  onBlurValidate,
  validationMessage,
}: {
  config: AiRecurringConfig
  onChange: (patch: Partial<AiRecurringConfig>) => void
  onBlurValidate: () => void
  validationMessage: string | null
}) {
  const rows = ensureKeywordInputRows(config.keywords)
  return (
    <section className="sms-ai-recurring-editor__keywords">
      <div className="sms-ai-recurring-editor__keywords-head">
        <h3 className="sms-automation-rules__label">문자 작성 주제</h3>
        <FormButton
          htmlType="button"
          variant="secondary"
          className="sms-ai-recurring-editor__keyword-add"
          onClick={() => onChange({ keywords: [...rows, ''] })}
        >
          + 키워드 추가
        </FormButton>
      </div>
      <div className="sms-ai-recurring-editor__weekdays" style={{ flexWrap: "wrap" }}>
        {["아침 인사", "점심 인사", "저녁 인사", "요일 인사", "주말 인사", "날씨 인사", "계절 인사", "건강 안부", "보험 점검 안내"].map((topic) => (
          <button key={topic} type="button" aria-pressed={rows.includes(topic)} className={`sms-ai-recurring-editor__weekday${rows.includes(topic) ? " sms-ai-recurring-editor__weekday--on" : ""}`} onClick={() => onChange({ keywords: ensureKeywordInputRows(rows.includes(topic) ? rows.filter((k) => k !== topic) : [...rows.filter(Boolean), topic]) })}>{topic}</button>
        ))}
      </div>
      <div className="sms-ai-recurring-editor__keyword-grid">
        {rows.map((kw, idx) => (
          <div key={idx} className="sms-ai-recurring-editor__keyword-cell">
            <FormInput
              aria-label={`키워드 ${idx + 1}`}
              value={kw}
              onChange={(e) => {
                const next = [...rows]
                next[idx] = e.target.value
                onChange({ keywords: next })
              }}
              onBlur={onBlurValidate}
            />
            <button
              type="button"
              className="sms-ai-recurring-editor__keyword-remove"
              aria-label="키워드 삭제"
              disabled={rows.length <= 1 && !kw.trim()}
              onClick={() => {
                const next = rows.filter((_, i) => i !== idx)
                onChange({ keywords: ensureKeywordInputRows(next) })
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      {validationMessage ? (
        <p className="sms-automation-rules__hint sms-automation-rules__alert--error">{validationMessage}</p>
      ) : null}
    </section>
  )
}

function WeekdayToggles({
  weekdays,
  onChange,
}: {
  weekdays: number[]
  onChange: (next: number[]) => void
}) {
  return (
    <div className="sms-ai-recurring-editor__weekdays" role="group" aria-label="발송 요일">
      {AI_RECURRING_WEEKDAY_OPTIONS.map((opt) => {
        const active = weekdays.includes(opt.value)
        return (
          <button
            key={opt.value}
            type="button"
            className={`sms-ai-recurring-editor__weekday${active ? ' sms-ai-recurring-editor__weekday--on' : ''}`}
            aria-pressed={active}
            onClick={() => onChange(toggleAiRecurringWeekday(weekdays, opt.value))}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

function AiRecurringPreviewPanel({
  preview,
  pinnedNextOccurrence,
  editBody,
  onEditBody,
  loading,
  actionLoading,
  onOpen,
  onRegenerate,
  onValidate,
  onPin,
}: {
  preview: AiRecurringPreview | null
  pinnedNextOccurrence: AiRecurringPinnedNextOccurrence | null | undefined
  editBody: string
  onEditBody: (v: string) => void
  loading: boolean
  actionLoading: boolean
  onOpen: () => void
  onRegenerate: () => void
  onValidate: () => void
  onPin: () => void
}) {
  const costLabel =
    preview?.estimatedPrice != null
      ? `예상 비용 약 ${preview.estimatedPrice.toLocaleString('ko-KR')}원`
      : preview?.costNote ?? '예상 비용 정보 없음'

  return (
    <section className="sms-ai-recurring-preview">
      <div className="sms-ai-recurring-preview__head">
        <FormButton htmlType="button" variant="secondary" onClick={onOpen} disabled={loading || actionLoading}>
          AI 문자 미리보기
        </FormButton>
      </div>
      {pinnedNextOccurrence ? (
        <p className="sms-automation-rules__hint sms-ai-recurring-preview__pin-notice">
          다음 회차 고정 본문: {pinnedNextOccurrence.bodyPreview}
          {pinnedNextOccurrence.bodyPreview.length === 60 ? '…' : ''}
          {pinnedNextOccurrence.pinnedAt
            ? ` (고정 시각 ${formatAiRecurringScheduleKst(pinnedNextOccurrence.pinnedAt)})`
            : ''}
        </p>
      ) : null}
      {preview ? (
        <>
          <p className="sms-automation-rules__preview-hint">
            {preview.disclaimer ??
              '미리보기는 예시이며 실제 회차마다 새로 생성됩니다. 미리보기로 발송되지 않습니다.'}
          </p>
          {preview.targetError ? (
            <p className="sms-automation-rules__hint sms-automation-rules__alert--error">
              대상 조회 오류: {preview.targetError.message}
            </p>
          ) : null}
          {preview.targetCounts ? (
            <div className="sms-automation-rules__preview-summary-cards">
              <div className="sms-automation-rules__preview-summary-card">
                <span>대상 일치</span>
                <strong>{preview.targetCounts.matched}</strong>
              </div>
              <div className="sms-automation-rules__preview-summary-card sms-automation-rules__preview-summary-card--sendable">
                <span>발송 가능</span>
                <strong>{preview.targetCounts.sendable}</strong>
              </div>
              <div className="sms-automation-rules__preview-summary-card sms-automation-rules__preview-summary-card--excluded">
                <span>제외</span>
                <strong>{preview.targetCounts.excluded}</strong>
              </div>
            </div>
          ) : null}
          {preview.generationError ? (
            <p className="sms-automation-rules__hint sms-automation-rules__alert--error">{preview.generationError}</p>
          ) : null}
          <FormTextarea
            className="sms-automation-rules__textarea"
            value={editBody}
            onChange={(e) => onEditBody(e.target.value)}
            rows={8}
            aria-label="AI 미리보기 본문"
          />
          <p className="sms-automation-rules__muted">
            {preview.messageType} · {preview.charCount ?? editBody.length}자 · {preview.byteLength}byte · {costLabel}
            {preview.cached ? ' · 캐시' : ''}
          </p>
          {preview.keywords?.length ? (
            <p className="sms-automation-rules__muted">생성 요청 키워드: {preview.keywords.join(', ')}</p>
          ) : null}
          {preview.referenceSources.length > 0 ? (
            <ul className="sms-automation-rules__muted">
              {preview.referenceSources.map((src) => (
                <li key={src.id}>
                  {src.insurer} / {src.product} / {src.topic}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="sms-ai-recurring-preview__actions">
            <FormButton htmlType="button" variant="secondary" onClick={onValidate} disabled={actionLoading || loading}>
              내용 확인
            </FormButton>
            <FormButton htmlType="button" variant="secondary" onClick={onRegenerate} disabled={actionLoading || loading}>
              다시 생성
            </FormButton>
            <FormButton htmlType="button" variant="secondary" onClick={onPin} disabled={actionLoading || loading}>
              다음 회차에 이 문구 사용
            </FormButton>
          </div>
        </>
      ) : null}
    </section>
  )
}

function AiRecurringRuleListCard({
  rule,
  selected,
  onSelect,
}: {
  rule: AiRecurringRule
  selected: boolean
  onSelect: () => void
}) {
  const statusLabel = formatAiRecurringRuleLastRunStatusLabel(rule.lastRunStatus)
  const nextLabel = rule.nextScheduledAt ? formatAiRecurringScheduleKst(rule.nextScheduledAt) : '—'
  return (
    <li>
      <button
        type="button"
        className={`sms-automation-rules__list-item${selected ? ' sms-automation-rules__list-item--active' : ''}`}
        onClick={onSelect}
      >
        <span className="sms-automation-rules__list-item-name sms-automation-rules__list-item-name--ellipsis">
          {rule.ruleName}
        </span>
        <span className="sms-automation-rules__list-item-meta sms-automation-rules__list-item-meta--keywords">
          {summarizeAiRecurringKeywords(rule.aiRecurring?.keywords)}
        </span>
        <span className="sms-automation-rules__list-item-meta">
          다음 {nextLabel} · {statusLabel} · {rule.isActive ? '사용' : '중지'}
        </span>
      </button>
    </li>
  )
}

function OccurrenceHistoryItem({
  occ,
  onApprove,
}: {
  occ: AiRecurringOccurrenceHistory
  onApprove: () => void
}) {
  const refs =
    occ.referenceSources && occ.referenceSources.length > 0
      ? occ.referenceSources.map((r) => `${r.insurer}/${r.product}/${r.topic}`).join(', ')
      : '참고자료 미사용'

  const excludedReasons = formatAiRecurringExcludedReasonsSummary(occ.excludedReasons)

  return (
    <li className="sms-ai-recurring-history__item">
      <p>
        <strong>예정</strong> {formatAiRecurringScheduleKst(occ.scheduledAt)} · <strong>실행</strong>{' '}
        {formatAiRecurringScheduleKst(occ.executedAt)}
      </p>
      <p className="sms-automation-rules__muted">
        대상 {formatAiRecurringTargetTypeLabel(occ.targetType)}
        {occ.targetGroup?.name ? ` · ${occ.targetGroup.name}` : ''}
        {occ.matchedCount != null ? ` · 일치 ${occ.matchedCount}` : ''}
        {occ.sendableCount != null ? ` · 발송가능 ${occ.sendableCount}` : ''}
        {occ.excludedCount != null ? ` · 제외 ${occ.excludedCount}` : ''}
        {excludedReasons ? ` (${excludedReasons})` : ''}
      </p>
      <p className="sms-automation-rules__muted">키워드: {occ.keywordsUsed.join(', ') || '—'}</p>
      <p className="sms-automation-rules__muted">참고: {refs}</p>
      <pre className="sms-ai-recurring-preview__body">{occ.messageBody || '—'}</pre>
      <p className="sms-automation-rules__muted sms-ai-recurring-history__meta">
        AI 생성: {formatAiRecurringAiStatusLabel(occ.aiStatus)}
        {occ.failureReason ? ` · ${formatAiRecurringFailureReason(occ.failureReason)}` : ''} · 승인:{' '}
        {formatAiRecurringApprovalLabel(occ.approvalStatus)} · 발송 {formatAiRecurringSendStatusLabel(occ)}
        {occ.reviewReason ? ` · 검토 사유: ${formatAiRecurringReviewReason(occ.reviewReason)}` : ''}
        {occ.runCounts
          ? ` · 성공 ${occ.runCounts.success} / 실패 ${occ.runCounts.failed}`
          : ''}
      </p>
      {occ.approvalStatus === 'PENDING_APPROVAL' ? (
        <FormButton htmlType="button" variant="secondary" onClick={onApprove}>
          승인·발송
        </FormButton>
      ) : null}
    </li>
  )
}

export default function SmsAiRecurringPanel({ state, variant }: Props) {
  const showEditor = state.isCreating || state.selectedId != null
  const rootMod =
    variant === 'pc' ? 'sms-automation-rules-page--pc' : 'sms-automation-rules-page--mobile'
  const [keywordHint, setKeywordHint] = useState<string | null>(null)

  const selectedRule = state.selectedId != null ? state.rules.find((r) => r.id === state.selectedId) : null

  return (
    <div className={`sms-ai-recurring-panel ${rootMod}`}>
      {state.error ? (
        <div className="sms-automation-rules__alert sms-automation-rules__alert--error">{state.error}</div>
      ) : null}
      {state.notice ? (
        <div className="sms-automation-rules__alert sms-automation-rules__alert--success">{state.notice}</div>
      ) : null}
      <div className="sms-ai-recurring-panel__layout">
        <section className="sms-automation-rules__list-panel">
          <div className="sms-automation-rules__list-actions">
            <FormButton htmlType="button" onClick={state.startCreate}>
              AI 정기 규칙 추가
            </FormButton>
          </div>
          {state.loading ? <p className="sms-automation-rules__muted">불러오는 중…</p> : null}
          <ul className="sms-automation-rules__list">
            {state.rules.map((rule) => (
              <AiRecurringRuleListCard
                key={rule.id}
                rule={rule}
                selected={state.selectedId === rule.id}
                onSelect={() => state.selectRule(rule.id)}
              />
            ))}
          </ul>
        </section>

        <section className="sms-ai-recurring-panel__editor sms-ai-recurring-editor">
          {showEditor ? (
            <div className="sms-ai-recurring-editor__form">
              <div className="sms-ai-recurring-editor__grid">
                <label className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">규칙 이름</span>
                  <FormInput
                    className="sms-automation-rules__control"
                    value={state.ruleName}
                    onChange={(e) => state.setRuleName(e.target.value)}
                  />
                </label>
                <label className="sms-automation-rules__field sms-ai-recurring-editor__active-toggle">
                  <span className="sms-automation-rules__label">사용 여부</span>
                  <span className="sms-automation-rules__checkbox-field">
                    <input
                      type="checkbox"
                      checked={state.isActive}
                      onChange={(e) => state.setIsActive(e.target.checked)}
                    />
                    사용
                  </span>
                </label>

                <label className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">발송 주기</span>
                  <FormSelect
                    className="sms-automation-rules__control"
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
                <div className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">{scheduleNeedsWeekdays(state.config.scheduleType) ? "발송 요일" : scheduleNeedsMonthDay(state.config.scheduleType) ? "매월 발송일" : scheduleNeedsIntervalN(state.config.scheduleType) ? "발송 간격" : "세부 조건"}</span>
                  {scheduleNeedsWeekdays(state.config.scheduleType) ? (
                    <WeekdayToggles
                      weekdays={state.config.weekdays}
                      onChange={(weekdays) => state.setConfig({ ...state.config, weekdays })}
                    />
                  ) : scheduleNeedsMonthDay(state.config.scheduleType) ? (
                    <>
                      <FormInput
                        type="number"
                        className="sms-automation-rules__control sms-automation-rules__control--narrow"
                        value={String(state.config.monthDay)}
                        onChange={(e) =>
                          state.setConfig({ ...state.config, monthDay: Number(e.target.value) || 1 })
                        }
                      />
                      <p className="sms-automation-rules__hint">
                        매월 29~31일 설정 시 해당 일이 없는 달에는 말일에 발송됩니다.
                      </p>
                    </>
                  ) : scheduleNeedsIntervalN(state.config.scheduleType) ? (
                    <FormInput
                      type="number"
                      className="sms-automation-rules__control sms-automation-rules__control--narrow"
                      min={1}
                      max={state.config.scheduleType === "every_n_weeks" ? 52 : 365}
                      value={String(state.config.intervalN)}
                      onChange={(e) =>
                        state.setConfig({ ...state.config, intervalN: Number(e.target.value) || 1 })
                      }
                    />
                  ) : (
                    <p className="sms-automation-rules__muted">매일 발송 — 요일·날짜 설정 없음</p>
                  )}
                  {scheduleNeedsAnchorStartDate(state.config.scheduleType) && state.config.anchorStartDate !== state.config.startDate ? (
                    <FormInput
                      type="date"
                      className="sms-automation-rules__control"
                      value={state.config.anchorStartDate}
                      onChange={(e) =>
                        state.setConfig({ ...state.config, anchorStartDate: e.target.value })
                      }
                    />
                  ) : null}
                  {scheduleNeedsIntervalN(state.config.scheduleType) ? <p className="sms-automation-rules__hint">시작일 기준 {state.config.intervalN}{state.config.scheduleType === "every_n_weeks" ? "주" : "일"}마다 발송</p> : null}
                </div>

                <div className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">시작일 · 종료일(선택)</span>
                  <div className="sms-ai-recurring-editor__date-row">
                    <FormInput
                      type="date"
                      className="sms-automation-rules__control"
                      value={state.config.startDate}
                      onChange={(e) => state.setConfig({ ...state.config, startDate: e.target.value, anchorStartDate: e.target.value })}
                    />
                    <FormInput
                      type="date"
                      className="sms-automation-rules__control"
                      value={state.config.endDate ?? ''}
                      onChange={(e) =>
                        state.setConfig({ ...state.config, endDate: e.target.value.trim() || null })
                      }
                    />
                  </div>
                </div>

                <label className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">발송 시간</span>
                  <FormInput
                    className="sms-automation-rules__control"
                    type="time"
                    value={state.config.sendTime}
                    onChange={(e) => state.setConfig({ ...state.config, sendTime: e.target.value })}
                  />
                </label>
                {selectedRule?.nextScheduledAt ? (
                  <p className="sms-automation-rules__hint sms-ai-recurring-editor__next-schedule">
                    다음 발송 예정: {formatAiRecurringScheduleKst(selectedRule.nextScheduledAt)}
                  </p>
                ) : null}

                <label className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">발송 대상</span>
                  <FormSelect
                    className="sms-automation-rules__control"
                    value={state.config.targetType}
                    onChange={(e) => state.setTargetType(e.target.value as AiRecurringConfig['targetType'])}
                    options={[
                      { value: 'manual_group', label: '수동 그룹' },
                      { value: 'ai_group', label: 'AI 그룹' },
                      { value: 'all_sendable', label: '전체 발송 가능 고객' },
                    ]}
                  />
                </label>
                {state.config.targetType !== 'all_sendable' ? (
                  <label className="sms-automation-rules__field">
                    <span className="sms-automation-rules__label">대상 그룹</span>
                    <FormSelect
                      className="sms-automation-rules__control"
                      value={state.config.groupId ? String(state.config.groupId) : ''}
                      onChange={(e) =>
                        state.setConfig({ ...state.config, groupId: Number(e.target.value) || null })
                      }
                      options={[
                        { value: '', label: state.groupsLoading ? '불러오는 중…' : '그룹 선택' },
                        ...state.targetGroups.map((g) => ({
                          value: String(g.id),
                          label: `${g.name} (${g.recipientCount}명)`,
                        })),
                      ]}
                    />
                    {state.targetGroups.length === 0 && !state.groupsLoading ? (
                      <p className="sms-automation-rules__hint">
                        해당 유형의 그룹이 없습니다.{' '}
                        <Link to="/sms/groups" className="sms-automation-rules__preview-footnote-link">
                          그룹발송 탭
                        </Link>
                        에서 만드세요.
                      </p>
                    ) : null}
                    {state.selectedTargetGroup?.groupType === 'AI' ? (
                      <div className="sms-ai-recurring-editor__group-ai-meta">
                        {state.selectedTargetGroup.conditionsSaved === false ? (
                          <div className="sms-legacy-ai-group-notice">
                            <p className="sms-automation-rules__muted">
                              저장된 AI 조건이 없는 이전 AI 그룹입니다. 최신 고객을 자동으로 조회하려면 AI 그룹 만들기로 조건을 다시 설정하세요.
                            </p>
                            <Link
                              to="/sms/groups"
                              className="sms-automation-rules__preview-footnote-link"
                              onClick={() => {
                                if (state.selectedTargetGroup?.name) {
                                  try {
                                    sessionStorage.setItem(
                                      'sms_ai_group_recreate_prefill_name',
                                      state.selectedTargetGroup.name,
                                    )
                                  } catch {
                                    /* ignore */
                                  }
                                }
                              }}
                            >
                              조건 재설정 (그룹발송 · AI 그룹 만들기)
                            </Link>
                          </div>
                        ) : null}
                        {state.selectedTargetGroup.appliedConditions?.length ? (
                          <ul className="sms-automation-rules__muted">
                            {state.selectedTargetGroup.appliedConditions.map((line) => (
                              <li key={line}>{line}</li>
                            ))}
                          </ul>
                        ) : null}
                        <p className="sms-automation-rules__muted">
                          최신 조건 기준 {state.selectedTargetGroup.recipientCount}명
                          {state.selectedTargetGroup.membersRefreshedAt
                            ? ` (갱신 ${formatAiRecurringScheduleKst(state.selectedTargetGroup.membersRefreshedAt)})`
                            : ''}
                        </p>
                      </div>
                    ) : null}
                  </label>
                ) : null}

                <label className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">발신번호</span>
                  <FormSelect
                    className="sms-automation-rules__control"
                    value={state.config.senderNumberId ? String(state.config.senderNumberId) : ''}
                    onChange={(e) =>
                      state.setConfig({ ...state.config, senderNumberId: Number(e.target.value) || 0 })
                    }
                    options={[
                      { value: '', label: '발신번호 선택 (검증 완료만)' },
                      ...state.senders.map((s) => ({
                        value: String(s.id),
                        label: `${s.label || s.senderNumber} (${s.senderNumber})`,
                      })),
                    ]}
                  />
                </label>
                <label className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">참고자료 활용 기간</span>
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

                <label className="sms-automation-rules__field">
                  <span className="sms-automation-rules__label">생성 모드</span>
                  <FormSelect
                    className="sms-automation-rules__control"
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
                    className="sms-automation-rules__control"
                    value={state.config.sendMode}
                    onChange={(e) =>
                      state.setConfig({ ...state.config, sendMode: e.target.value as AiRecurringConfig['sendMode'] })
                    }
                    options={[
                      { value: 'confirm', label: 'AI 작성 후 확인 및 발송 (기본)' },
                      { value: 'auto', label: 'AI 작성 후 자동 발송' },
                    ]}
                  />
                  {state.config.sendMode === 'auto' ? (
                    <p className="sms-automation-rules__hint sms-automation-rules__alert--error">
                      자동 발송은 승인 없이 고객에게 전달됩니다. 정책·내용 오류 시 즉시 중지할 수 있도록 신중히 선택하세요.
                    </p>
                  ) : null}
                </label>
              </div>

              <KeywordSection
                config={state.config}
                onChange={(patch) => state.setConfig({ ...state.config, ...patch })}
                onBlurValidate={() => {
                  const result = validateAiRecurringKeywords(state.config.keywords)
                  setKeywordHint(result.ok ? null : result.message)
                }}
                validationMessage={keywordHint}
              />

              <label className="sms-automation-rules__field sms-ai-recurring-editor__wide">
                <span className="sms-automation-rules__label">AI 추가 지시사항</span>
                <FormTextarea
                  className="sms-automation-rules__textarea"
                  rows={4}
                  value={state.config.extraInstructions ?? ''}
                  onChange={(e) =>
                    state.setConfig({
                      ...state.config,
                      extraInstructions: e.target.value.trim() ? e.target.value : null,
                    })
                  }
                />
              </label>

              {state.selectedId ? (
                <AiRecurringPreviewPanel
                  preview={state.preview}
                  pinnedNextOccurrence={selectedRule?.pinnedNextOccurrence}
                  editBody={state.previewEditBody}
                  onEditBody={state.setPreviewEditBody}
                  loading={state.previewLoading}
                  actionLoading={state.previewActionLoading}
                  onOpen={() => void state.loadPreview(false)}
                  onRegenerate={() => void state.loadPreview(true)}
                  onValidate={() => void state.validatePreviewBody()}
                  onPin={() => void state.pinPreviewForNextOccurrence()}
                />
              ) : null}

              <div className="sms-ai-recurring-editor__footer">
                {state.selectedId ? (
                  <FormButton
                    htmlType="button"
                    variant="secondary"
                    className="sms-ai-recurring-editor__delete"
                    onClick={() => void state.removeRule()}
                    disabled={state.saving}
                  >
                    삭제
                  </FormButton>
                ) : (
                  <span />
                )}
                <div className="sms-ai-recurring-editor__footer-actions">
                  <FormButton htmlType="button" variant="secondary" onClick={state.cancelEdit} disabled={state.saving}>
                    취소
                  </FormButton>
                  <FormButton htmlType="button" onClick={() => void state.saveRule()} disabled={state.saving}>
                    저장
                  </FormButton>
                  {state.selectedId ? (
                    <FormButton
                      htmlType="button"
                      variant="secondary"
                      onClick={() => void state.loadHistory()}
                      disabled={state.historyLoading}
                    >
                      발송 이력
                    </FormButton>
                  ) : null}
                </div>
              </div>
            </div>
          ) : (
            <p className="sms-automation-rules__muted">AI 정기 규칙을 선택하거나 새로 추가하세요.</p>
          )}
        </section>
      </div>
      <Modal open={state.historyOpen} onClose={() => state.setHistoryOpen(false)} ariaLabel="AI 정기 자동문자 이력">
        <div className="sms-ai-recurring-history">
          <h3 className="sms-automation-rules__label">발송 이력</h3>
          {state.historyLoading ? <p className="sms-automation-rules__muted">불러오는 중…</p> : null}
          <ul className="sms-ai-recurring-history__list">
            {state.occurrences.map((occ) => (
              <OccurrenceHistoryItem
                key={occ.id}
                occ={occ}
                onApprove={() =>
                  void state.approveOccurrence(occ.id, occ.messageBody, true)
                }
              />
            ))}
          </ul>
          <div className="sms-ai-recurring-history__footer">
            <FormButton htmlType="button" variant="secondary" onClick={() => state.setHistoryOpen(false)}>
              닫기
            </FormButton>
          </div>
        </div>
      </Modal>
    </div>
  )
}