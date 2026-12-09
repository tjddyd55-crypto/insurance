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

function SmsCampaignProgressPanel({ module }: { module: Props }) {
  const { sendPreparing, progressCampaignId, sendProgress, progressWarning, sendRequestUncertain, dismissSendProgress } = module
  if (!sendPreparing && progressCampaignId == null) return null
  const p = sendProgress
  const terminal = !!p && ['completed', 'failed', 'canceled'].includes(p.status)
  const percent = p && p.totalCount > 0 ? Math.floor(p.processedCount * 100 / p.totalCount) : 0
  return (
    <section className="sms-workspace-card" aria-label="문자 발송 진행 상황" style={{ marginBottom: '1rem', display: 'grid', gap: '0.65rem', position: 'sticky', top: 0, zIndex: 6, background: 'var(--bg-surface, #fff)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <strong>{terminal ? '단체문자 처리 결과' : '단체문자 발송 진행 상황'}</strong>
        {terminal && <button type="button" onClick={dismissSendProgress}>닫기</button>}
      </div>
      <div role="status" aria-live="polite">
        {sendPreparing ? '발송 대상자를 준비하고 있습니다…' : !p ? '서버에서 발송 진행 상태를 확인하고 있습니다…' :
          <><strong>{percent}%</strong> · {p.processedCount.toLocaleString()} / {p.totalCount.toLocaleString()}건 처리
            {terminal && p.pendingCount > 0 ? ' · 미처리 건이 있습니다.' : null}</>}
      </div>
      <progress aria-label="실제 문자 처리 진행률" max={100} value={p ? percent : undefined} style={{ width: '100%', height: '14px', accentColor: '#16834b' }} />
      {p && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1.25rem', fontVariantNumeric: 'tabular-nums' }}>
        <span>전체 <strong>{p.totalCount.toLocaleString()}</strong>건</span>
        <span>발송 접수 <strong>{p.acceptedCount.toLocaleString()}</strong>건</span>
        <span>실패 <strong>{p.failedCount.toLocaleString()}</strong>건</span>
        <span>제외 <strong>{p.excludedCount.toLocaleString()}</strong>건</span>
        <span>대기 <strong>{p.pendingCount.toLocaleString()}</strong>건</span>
      </div>}
      {!terminal && (progressWarning || sendRequestUncertain) ? <p role="alert" style={{ margin: 0 }}>{progressWarning || '발송 요청 결과 확인 중입니다. 발송내역을 확인하기 전 다시 발송하지 마세요.'}</p> : null}
      <p className="sms-module__muted" style={{ margin: 0 }}>발송 접수는 문자 업체의 요청 접수이며 실제 수신 성공을 의미하지 않습니다.</p>
    </section>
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
      {!authRequired && !moduleDisabled ? <SmsCampaignProgressPanel module={props} /> : null}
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
