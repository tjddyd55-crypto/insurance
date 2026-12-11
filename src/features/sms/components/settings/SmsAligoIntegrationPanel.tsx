import FormButton from '../../../../components/form/FormButton'
import FormInput from '../../../../components/form/FormInput'
import type { SmsAligoIntegrationViewProps } from '../../hooks/useSmsAligoIntegrationState'
import { ALIGO_API_SETTINGS_URL, formatKrMobileDisplay } from '../../smsDisplayUtils'
import { SmsServiceStatusNotice } from '../common/SmsServiceStatusNotice'
import { AligoSetupGuide } from './AligoSetupGuide'

function NoticeBox({ error, notice }: { error: string | null; notice: string | null }) {
  if (error) {
    return <div className="sms-module__alert sms-module__alert--error">{error}</div>
  }
  if (notice) {
    return <div className="sms-module__alert sms-module__alert--success">{notice}</div>
  }
  return null
}

function EmptySettingsNotice({ visible, loading }: { visible: boolean; loading: boolean }) {
  if (!visible || loading) {
    return null
  }
  return (
    <div className="sms-module__guide sms-module__guide--empty">
      <p>아직 알리고 연동 설정이 없습니다. 아래에서 알리고 아이디와 API Key를 입력해 저장해 주세요.</p>
    </div>
  )
}

function SavedValueRow({ label, value }: { label: string; value: string }) {
  return (
    <p className="sms-module__saved-row">
      <span className="sms-module__saved-label">{label}</span>
      <span className="sms-module__saved-value">{value}</span>
    </p>
  )
}

type Props = SmsAligoIntegrationViewProps & {
  variant: 'pc' | 'mobile'
}

export function SmsAligoIntegrationPanel({
  variant,
  loading,
  busy,
  error,
  authRequired,
  settingsLoaded,
  moduleDisabled,
  notice,
  settings,
  optOuts,
  balanceText,
  settingsForm,
  setSettingsForm,
  optOutForm,
  setOptOutForm,
  handleSaveSettings,
  handleDeleteSettings,
  handleTestSend,
  handleFetchBalance,
  handleAddOptOut,
  handleRemoveOptOut,
}: Props) {
  return (
    <section
      id="aligo-settings"
      className={`service-integrations-page__aligo-settings sms-module__panel sms-module__panel--aligo-integration service-integrations-page__aligo-settings--${variant}`}
      aria-labelledby="aligo-integration-settings-title"
    >
      <h2 id="aligo-integration-settings-title" className="service-integrations-page__aligo-settings-title">
        알리고 연동
      </h2>
      <p className="service-integrations-page__aligo-settings-lead">
        알리고 API·발신번호·광고 표시명은 이 영역에서만 관리합니다. 문자 발송 업무는 업무편의 → 문자 발송에서
        진행합니다.
      </p>

      <NoticeBox error={error} notice={authRequired ? null : notice} />
      {!authRequired ? (
        <SmsServiceStatusNotice
          settings={settings}
          settingsLoaded={settingsLoaded}
          moduleDisabled={moduleDisabled}
          hideIntegrationLink
        />
      ) : null}

      {loading ? <p className="sms-module__muted sms-module__loading">불러오는 중…</p> : null}

      {!loading && !moduleDisabled && !authRequired ? (
        <>
          <AligoSetupGuide
            outboundServerIps={settings?.outboundServerIps}
            outboundServerIpHint={settings?.outboundServerIpHint}
          />
          <EmptySettingsNotice visible={!settings?.configured} loading={loading} />
          <div className="sms-module__settings-fields">
            <div className="sms-module__field-block">
              <span className="sms-module__field-title">알리고 아이디</span>
              <p className="sms-module__field-desc">알리고 로그인 아이디를 입력합니다.</p>
              {settings?.aligoUserId ? (
                <SavedValueRow label="저장됨:" value={settings.aligoUserId} />
              ) : null}
              <FormInput
                placeholder={settings?.aligoUserId ? '변경 시에만 입력' : '알리고 아이디'}
                value={settingsForm.aligoUserIdChange}
                onChange={(e) => setSettingsForm((p) => ({ ...p, aligoUserIdChange: e.target.value }))}
              />
            </div>

            <div className="sms-module__field-block">
              <span className="sms-module__field-title">API Key</span>
              <p className="sms-module__field-desc">
                알리고 문자 API → 신청/인증에서 발급받은 API Key를 입력합니다. 보안을 위해 저장 후에는 전체 값을
                다시 표시하지 않습니다. 변경할 때만 새 API Key를 입력해 주세요.
              </p>
              {settings?.apiKeyMasked ? (
                <SavedValueRow label="저장됨:" value={settings.apiKeyMasked} />
              ) : null}
              <FormInput
                type="password"
                autoComplete="new-password"
                placeholder={settings?.apiKeyMasked ? '변경 시에만 입력' : 'API Key'}
                value={settingsForm.apiKeyChange}
                onChange={(e) => setSettingsForm((p) => ({ ...p, apiKeyChange: e.target.value }))}
              />
            </div>

            <div className="sms-module__field-block">
              <span className="sms-module__field-title">기본 발신번호</span>
              <p className="sms-module__field-desc">
                알리고에서 승인 완료된 발신번호만 입력해 주세요. 승인되지 않은 번호를 입력하면 발송 실패할 수
                있습니다.
              </p>
              {settings?.defaultSender ? (
                <SavedValueRow label="저장됨:" value={formatKrMobileDisplay(settings.defaultSender)} />
              ) : null}
              <FormInput
                placeholder={
                  settings?.defaultSender ? '변경 시에만 입력' : '알리고에 등록된 발신번호'
                }
                value={settingsForm.defaultSenderChange}
                onChange={(e) => setSettingsForm((p) => ({ ...p, defaultSenderChange: e.target.value }))}
              />
            </div>

            <div className="sms-module__field-block">
              <span className="sms-module__field-title">광고 표시명</span>
              <p className="sms-module__field-desc">
                광고성 문자 발송 시 문자 맨 앞에 `(광고)`와 함께 표시될 이름입니다.
              </p>
              {settings?.adDisplayName ? (
                <SavedValueRow label="저장됨:" value={settings.adDisplayName} />
              ) : null}
              <FormInput
                placeholder={settings?.adDisplayName ? '변경 시에만 입력' : '광고 표시명'}
                value={settingsForm.adDisplayNameChange}
                onChange={(e) =>
                  setSettingsForm((p) => ({ ...p, adDisplayNameChange: e.target.value }))
                }
              />
            </div>
          </div>
          <div className="sms-module__actions">
            <FormButton htmlType="button" disabled={busy || moduleDisabled} onClick={() => void handleSaveSettings()}>
              알리고 연동 설정 저장
            </FormButton>
            {settings?.configured ? (
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy || moduleDisabled}
                onClick={() => void handleDeleteSettings()}
              >
                연동 해제
              </FormButton>
            ) : null}
          </div>

          <div className="sms-module__grid sms-module__grid--2">
            <label>
              테스트 수신번호
              <FormInput
                value={settingsForm.testReceiver}
                onChange={(e) => setSettingsForm((p) => ({ ...p, testReceiver: e.target.value }))}
              />
            </label>
            <label>
              테스트 메시지
              <FormInput
                value={settingsForm.testMessage}
                onChange={(e) => setSettingsForm((p) => ({ ...p, testMessage: e.target.value }))}
              />
            </label>
          </div>
          <div className="sms-module__actions">
            <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => void handleTestSend()}>
              테스트 발송
            </FormButton>
            <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => void handleFetchBalance()}>
              잔액 조회
            </FormButton>
            <a
              className="sms-module__link-btn"
              href={settings?.aligoApiSettingsUrl ?? ALIGO_API_SETTINGS_URL}
              target="_blank"
              rel="noreferrer"
            >
              알리고 API 설정 페이지 열기
            </a>
          </div>
          {balanceText ? (
            <div className="sms-module__balance-panel">
              <p className="sms-module__balance-title">잔액 조회 결과</p>
              <p className="sms-module__balance">{balanceText}</p>
            </div>
          ) : null}

          <div className="sms-settings-section sms-settings-section--opt-outs">
            <h3 className="sms-settings-section__title">수신거부 관리</h3>
            <div className="sms-module__grid sms-module__grid--2">
              <label>
                수신거부 번호
                <FormInput
                  value={optOutForm.phone}
                  onChange={(e) => setOptOutForm((p) => ({ ...p, phone: e.target.value }))}
                />
              </label>
              <label>
                사유
                <FormInput
                  value={optOutForm.reason}
                  onChange={(e) => setOptOutForm((p) => ({ ...p, reason: e.target.value }))}
                />
              </label>
            </div>
            <FormButton htmlType="button" disabled={busy} onClick={() => void handleAddOptOut()}>
              수신거부 등록
            </FormButton>
            <ul className="sms-module__list">
              {optOuts.map((o) => (
                <li key={o.id} className="sms-module__list-row">
                  <span>
                    {o.phoneMasked} {o.reason ? `· ${o.reason}` : ''}
                  </span>
                  <FormButton
                    htmlType="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleRemoveOptOut(o.id)}
                  >
                    삭제
                  </FormButton>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}
    </section>
  )
}