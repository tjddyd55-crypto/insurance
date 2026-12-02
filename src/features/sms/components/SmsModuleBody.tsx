import { useMemo } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import SmsBulkCartComposer from './bulk/SmsBulkCartComposer'
import SmsBulkRecipientWorkspace from './bulk/SmsBulkRecipientWorkspace'
import SmsSendWorkspace from './send/SmsSendWorkspace'
import SmsHistoryWorkspace from './history/SmsHistoryWorkspace'
import SmsTemplatesWorkspace from './templates/SmsTemplatesWorkspace'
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

function ModuleDisabledNotice({ visible }: { visible: boolean }) {
  if (!visible) {
    return null
  }
  return (
    <div className="sms-module__alert sms-module__alert--error">
      문자 모듈이 비활성화되어 있습니다. 관리자에게 SMS_MODULE_ENABLED 설정을 확인해 주세요.
    </div>
  )
}

function ProviderNotice({
  settings,
  settingsLoaded,
}: {
  settings: SmsModuleViewProps['settings']
  settingsLoaded: boolean
}) {
  if (!settingsLoaded || !settings) {
    return null
  }
  const hasCriticalNotice =
    !settings.moduleEnabled ||
    settings.providerIsMock ||
    settings.providerMode === 'mock' ||
    settings.providerMisconfigured ||
    settings.aligoTestMode
  if (!hasCriticalNotice) {
    return null
  }
  return (
    <div className="sms-module__guide">
      {!settings.moduleEnabled ? (
        <p>문자 발송 기능(SMS_MODULE_ENABLED)이 비활성화되어 있습니다.</p>
      ) : null}
      {settings.providerIsMock || settings.providerMode === 'mock' ? (
        <p>현재 provider가 mock입니다. 실제 알리고 발송·verified 처리는 되지 않습니다.</p>
      ) : null}
      {settings.providerMisconfigured ? (
        <p>
          운영 provider 설정이 올바르지 않습니다. SMS_MODULE_PROVIDER=gateway, aligo_gateway 또는 aligo 설정을
          확인해 주세요.
        </p>
      ) : null}
      {settings.aligoTestMode ? (
        <p>알리고 testmode가 켜져 있습니다. 테스트 발송 성공만으로 verified 되지 않습니다.</p>
      ) : null}
    </div>
  )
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
      <div className={`sms-module__topbar sms-module__topbar--${variant}`}>
        <SmsModuleNav variant={variant} activeTab={tab} />
        <RealSendStatusBadge
          visible={!authRequired && settingsLoaded && !!settings && !realSendEnabled}
        />
      </div>

      <div className="sms-module__content">
      <NoticeBox error={error} notice={authRequired ? null : notice} />
      <ModuleDisabledNotice visible={moduleDisabled} />
      {!authRequired ? <ProviderNotice settings={settings} settingsLoaded={settingsLoaded} /> : null}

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
    </>
  )
}
