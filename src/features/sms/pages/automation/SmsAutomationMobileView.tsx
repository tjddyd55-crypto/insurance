import { SmsAutomationPhonePreview } from '../../components/automation/SmsAutomationPhonePreview'
import { SmsAutomationRuleEditor } from '../../components/automation/SmsAutomationRuleEditor'
import { SmsAutomationRuleList } from '../../components/automation/SmsAutomationRuleList'
import { SmsAutomationRulePreviewPanel } from '../../components/automation/SmsAutomationRulePreview'
import SmsAutomationOverview, { SmsAutomationNotice } from '../../components/automation/SmsAutomationOverview'
import SmsAiRecurringPanel from '../../components/automation/SmsAiRecurringPanel'
import SmsAiReferenceMaterialsPanel from '../../components/automation/SmsAiReferenceMaterialsPanel'
import { SmsModuleNav } from '../../components/SmsModuleNav'
import FormButton from '../../../../components/form/FormButton'
import type { SmsAutomationViewProps } from './SmsAutomationPCView'

function AlertBox({ error, notice }: { error: string | null; notice: string | null }) {
  if (error) {
    return <div className="sms-automation-rules__alert sms-automation-rules__alert--error">{error}</div>
  }
  if (notice) {
    return <div className="sms-automation-rules__alert sms-automation-rules__alert--success">{notice}</div>
  }
  return null
}

export default function SmsAutomationMobileView({ classicState, aiState, reference }: SmsAutomationViewProps) {
  const showClassicEditor = classicState.isCreating || classicState.selectedRuleId != null

  return (
    <main className="page sms-module-page sms-module-page--mobile sms-automation-rules-page sms-automation-rules-page--mobile page--with-back">
      <div className="sms-module__workspace sms-module__workspace--mobile">
        <div className="sms-module__topbar sms-module__topbar--mobile">
          <SmsModuleNav variant="mobile" activeTab={reference ? "reference" : "automations"} />
        </div>

        <div className="sms-module__content">
        {!reference && (<header className="sms-automation-rules-page__header">
          <h1 className="sr-only">자동문자</h1>
          <p className="sms-automation-rules-page__subtitle">
            생일·기념일 및 AI 정기 자동발송 규칙을 관리합니다.
          </p>
        </header>)}

        {!reference && <SmsAutomationOverview classicState={classicState} aiState={aiState} variant="mobile" />}
        {!reference && <SmsAutomationNotice notice={aiState.section === "classic" ? classicState.notice : aiState.notice} clear={aiState.section === "classic" ? classicState.clearNotice : aiState.clearNotice} />}

        {!reference && aiState.section === 'classic' ? (
          <>
            <AlertBox error={classicState.error} notice={null} />

            <div className="sms-automation-rules-page__mobile-actions">
              <FormButton htmlType="button" onClick={classicState.startCreate}>
                새 규칙
              </FormButton>
            </div>

            <SmsAutomationRuleList
              rules={classicState.rules}
              selectedRuleId={classicState.selectedRuleId}
              loading={classicState.loading}
              onSelect={classicState.selectRule}
              onCreate={classicState.startCreate}
            />

            {showClassicEditor ? (
              <>
                <SmsAutomationRuleEditor
                  form={classicState.form}
                  isCreating={classicState.isCreating}
                  saving={classicState.saving}
                  onChange={classicState.updateForm}
                  onTriggerTypeChange={classicState.changeTriggerType}
                  onSave={() => void classicState.saveForm()}
                  onDelete={() => void classicState.removeSelected()}
                />
                <SmsAutomationPhonePreview
                  form={classicState.form}
                  preview={classicState.preview}
                  baseDate={classicState.previewBaseDate}
                />
                <SmsAutomationRulePreviewPanel
                  preview={classicState.preview}
                  loading={classicState.previewLoading}
                  canPreview={!classicState.isCreating && classicState.form.id != null}
                  baseDate={classicState.previewBaseDate}
                  onBaseDateChange={classicState.setPreviewBaseDate}
                  onLoadPreview={() => void classicState.loadPreview()}
                />
              </>
            ) : null}
          </>
        ) : null}

        {!reference && aiState.section === 'ai_recurring' ? (
          <>
            <AlertBox error={aiState.error} notice={null} />
            <SmsAiRecurringPanel state={aiState} variant="mobile" />
          </>
        ) : null}

        {reference ? <SmsAiReferenceMaterialsPanel variant="mobile" /> : null}
        </div>
      </div>
    </main>
  )
}