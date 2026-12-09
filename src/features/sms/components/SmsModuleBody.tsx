import { useMemo } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import SmsBulkCartComposer from './bulk/SmsBulkCartComposer'
import SmsBulkRecipientWorkspace from './bulk/SmsBulkRecipientWorkspace'
import SmsSendWorkspace from './send/SmsSendWorkspace'
import SmsHistoryWorkspace from './history/SmsHistoryWorkspace'
import SmsTemplatesWorkspace from './templates/SmsTemplatesWorkspace'
import { SmsServiceStatusNotice } from './common/SmsServiceStatusNotice'
import { SmsModuleNav } from './SmsModuleNav'
import { useSmsBulkRecipientState } from '../hooks/useSmsBulkRecipientState'
import type { SmsModuleViewProps } from '../hooks/useSmsModuleState'
import { resolveSmsAdDisplayName } from '../utils/smsMessageMeta'

type Props = SmsModuleViewProps & {
  variant: 'pc' | 'mobile'
}

function NoticeBox({ error, notice }: { error: string | null; notice: string | null }) {
  if (error) {
    return <div className="sms-module__alert sms-module__alert--error">{error}</div>
  }
  if (notice) {
    return <div className="sms-module__alert sms-module__alert--success">{notice}</div>
  }
  return null
}

function RealSendStatusBadge({ visible }: { visible: boolean }) {
  if (!visible) {
    return null
  }
  return (
    <span
      className="sms-module__status-badge"
      title="실제 문자 발송이 비활성화되어 있어 미리보기와 예약 저장만 가능합니다."
    >
      실발송 비활성 · 미리보기/예약 저장만 가능
    </span>
  )
}

export default function SmsModuleBody(props: Props) {
  const {
    variant,
    tab,
    setTab,
    loading,
    busy,
    error,
    authRequired,
    settingsLoaded,
    moduleDisabled,
    notice,
    settings,
    verifiedSenders,
    templates,
    history,
    preview,
    sendForm,
    setSendForm,
    bulkForm,
    setBulkForm,
    templateForm,
    setTemplateForm,
    handleSendSingle,
    previewAcknowledged,
    handlePreviewBulk,
    handleCreateBulk,
    handleLoadTemplateToSend,
    prepareResendFromHistory,
    handleSaveTemplate,
    handleSaveTemplateFromComposer,
    handleDeleteTemplate,
    handleUpdateTemplate,
    navigateToSend,
  } = props

  const { user } = useAuth()
  const bulkRecipientState = useSmsBulkRecipientState()
  const realSendEnabled = Boolean(settings?.realSendEnabled)
  const resolvedAdDisplayName = useMemo(
    () =>
      resolveSmsAdDisplayName({
        savedAdDisplayName: settings?.adDisplayName,
        userDisplayName: user?.displayName,
        organizationDisplayName: user?.gaName,
      }),
    [settings?.adDisplayName, user?.displayName, user?.gaName],
  )
  return (
    <>
      <h1 className="sr-only">문자</h1>
      <div className={`sms-module__workspace sms-module__workspace--${variant}`}>
        <div className={`sms-module__topbar sms-module__topbar--${variant}`}>
          <SmsModuleNav variant={variant} activeTab={tab} />
          <RealSendStatusBadge
            visible={!authRequired && settingsLoaded && !!settings && !realSendEnabled}
          />
        </div>

        <div className="sms-module__content">
      <NoticeBox error={error} notice={authRequired ? null : notice} />
      {!authRequired ? (
        <SmsServiceStatusNotice
          settings={settings}
          settingsLoaded={settingsLoaded}
          moduleDisabled={moduleDisabled}
        />
      ) : null}

      {loading ? <p className="sms-module__muted sms-module__loading">불러오는 중…</p> : null}

      {!loading && !moduleDisabled && !authRequired && tab === 'groups' ? (
        <section className="sms-module__panel sms-module__panel--bulk-select">
          <SmsBulkRecipientWorkspace
            variant={variant}
            busy={busy}
            bulkState={bulkRecipientState}
            groupsOnly
            composer={
              <SmsBulkCartComposer
                variant={variant}
                module={props}
                bulkState={bulkRecipientState}
                adDisplayName={resolvedAdDisplayName}
              />
            }
          />
        </section>
      ) : null}

      {!loading && !moduleDisabled && !authRequired && tab === 'send' ? (
        <section className="sms-module__panel sms-module__panel--send">
          <SmsSendWorkspace
            variant={variant}
            module={props}
            initialSendMode="immediate"
            lockSendMode
            adDisplayName={resolvedAdDisplayName}
          />
        </section>
      ) : null}

      {!loading && !moduleDisabled && !authRequired && tab === 'reservations' ? (
        <section className="sms-module__panel sms-module__panel--send">
          <SmsSendWorkspace
            variant={variant}
            module={props}
            initialSendMode="reserved"
            lockSendMode
            adDisplayName={resolvedAdDisplayName}
          />
        </section>
      ) : null}

      {!loading && !moduleDisabled && !authRequired && tab === 'history' ? (
        <section className="sms-module__panel sms-module__panel--history">
          <SmsHistoryWorkspace
            variant={variant}
            module={{
              history,
              busy,
              prepareResendFromHistory,
              loadHistoryRecipients: props.loadHistoryRecipients,
              navigateToSend,
              setTab,
            }}
          />
        </section>
      ) : null}

      {!loading && !moduleDisabled && !authRequired && tab === 'templates' ? (
        <section className="sms-module__panel sms-module__panel--templates">
          <SmsTemplatesWorkspace variant={variant} module={props} adDisplayName={resolvedAdDisplayName} />
        </section>
      ) : null}
        </div>
      </div>
    </>
  )
}
