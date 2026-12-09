import { SmsAutomationPhonePreview } from '../../components/automation/SmsAutomationPhonePreview'
import { SmsAutomationRuleEditor } from '../../components/automation/SmsAutomationRuleEditor'
import { SmsAutomationRuleList } from '../../components/automation/SmsAutomationRuleList'
import { SmsAutomationRulePreviewPanel } from '../../components/automation/SmsAutomationRulePreview'
import SmsAutomationOverview, { SmsAutomationNotice } from '../../components/automation/SmsAutomationOverview'
import SmsAiRecurringPanel from '../../components/automation/SmsAiRecurringPanel'
import SmsAiReferenceMaterialsPanel from '../../components/automation/SmsAiReferenceMaterialsPanel'
import { SmsModuleNav } from '../../components/SmsModuleNav'
import type { UseSmsAutomationRulesStateResult } from '../../hooks/useSmsAutomationRulesState'
import type { useSmsAiRecurringState } from '../../hooks/useSmsAiRecurringState'

export type SmsAutomationViewProps = {
  reference?: boolean
  classicState: UseSmsAutomationRulesStateResult
  aiState: ReturnType<typeof useSmsAiRecurringState>
}

function AlertBox({ error, notice }: { error: string | null; notice: string | null }) {
  if (error) {
    return <div className="sms-automation-rules__alert sms-automation-rules__alert--error">{error}</div>
  }
  if (notice) {
    return <div className="sms-automation-rules__alert sms-automation-rules__alert--success">{notice}</div>
  }
  return null
}

export default function SmsAutomationPCView({ classicState, aiState, reference }: SmsAutomationViewProps) {
  const showClassicEditor = classicState.isCreating || classicState.selectedRuleId != null

  return (
    <main className="page sms-module-page sms-module-page--pc sms-automation-rules-page sms-automation-rules-page--pc page--with-back">
      <div className="sms-module__workspace sms-module__workspace--pc">
        <div className="sms-module__topbar sms-module__topbar--pc">
          <SmsModuleNav variant="pc" activeTab={reference ? "reference" : "automations"} />
        </div>

        <div className="sms-module__content">
        {!reference && (<header className="sms-automation-rules-page__header">
          <div>
            <h1 className="sr-only">자동문자</h1>
            <p className="sms-automation-rules-page__subtitle">
              생일·기념일 및 AI 정기 자동발송 규칙을 관리합니다.
            </p>
          </div>
        </header>)}

        {!reference && <SmsAutomationOverview classicState={classicState} aiState={aiState} variant="pc" />}
        {!reference && <SmsAutomationNotice notice={aiState.section === "classic" ? classicState.notice : aiState.notice} clear={aiState.section === "classic" ? classicState.clearNotice : aiState.clearNotice} />}

        {!reference && aiState.section === 'classic' ? (
          <>
            <AlertBox error={classicState.error} notice={null} />
            <div className="sms-automation-rules-page__layout sms-automation-rules-page__layout--pc">
              <SmsAutomationRuleList
                rules={classicState.rules}
                selectedRuleId={classicState.selectedRuleId}
                loading={classicState.loading}
                onSelect={classicState.selectRule}
                onCreate={classicState.startCreate}
              />
              <div className="sms-automation-rules-page__detail">
                {showClassicEditor ? (
                  <SmsAutomationRuleEditor
                    form={classicState.form}
                    isCreating={classicState.isCreating}
                    saving={classicState.saving}
                    onChange={classicState.updateForm}
                    onTriggerTypeChange={classicState.changeTriggerType}
                    onSave={() => void classicState.saveForm()}
                    onDelete={() => void classicState.removeSelected()}
                  />
                ) : (
                  <div className="sms-automation-rules__empty-detail">
                    <p>좌측에서 규칙을 선택하거나 새 규칙을 추가하세요.</p>
                  </div>
                )}
              </div>
              {showClassicEditor ? (
                <SmsAutomationPhonePreview
                  form={classicState.form}
                  preview={classicState.preview}
                  baseDate={classicState.previewBaseDate}
                />
              ) : (
                <aside className="sms-automation-rules__phone-preview-panel sms-automation-rules__phone-preview-panel--placeholder">
                  <h2 className="sms-automation-rules__panel-title">휴대폰 미리보기</h2>
                  <p className="sms-automation-rules__muted">규칙을 선택하면 문자 예시가 표시됩니다.</p>
                </aside>
              )}
            </div>
            {showClassicEditor ? (
              <SmsAutomationRulePreviewPanel
                preview={classicState.preview}
                loading={classicState.previewLoading}
                canPreview={!classicState.isCreating && classicState.form.id != null}
                baseDate={classicState.previewBaseDate}
                onBaseDateChange={classicState.setPreviewBaseDate}
                onLoadPreview={() => void classicState.loadPreview()}
              />
            ) : null}
          </>
        ) : null}

        {!reference && aiState.section === 'ai_recurring' ? (
          <>
            <AlertBox error={aiState.error} notice={null} />
            <SmsAiRecurringPanel state={aiState} variant="pc" />
          </>
        ) : null}

        {reference ? <SmsAiReferenceMaterialsPanel variant="pc" /> : null}
        </div>
      </div>
    </main>
  )
}