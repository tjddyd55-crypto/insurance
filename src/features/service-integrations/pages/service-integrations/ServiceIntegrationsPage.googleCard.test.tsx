import { googleCallbackMessage } from '../../hooks/useServiceIntegrationsState'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import {
  readServiceIntegrationConnectResult,
  type ServiceIntegrationCard,
} from '../../api/serviceIntegrationsApi'
import type { ServiceIntegrationsShellViewProps } from '../ServiceIntegrationsPage'
import ServiceIntegrationsMobileView from './ServiceIntegrationsMobileView'
import ServiceIntegrationsPCView from './ServiceIntegrationsPCView'

function googleCard(overrides: Partial<ServiceIntegrationCard>): ServiceIntegrationCard {
  return {
    key: 'google_calendar',
    group: 'google',
    groupLabel: 'Google',
    name: 'Google',
    description: 'Google Calendar 일정과 Google Tasks 할 일을 일정 관리에서 읽기 전용으로 함께 봅니다.',
    kind: 'oauth',
    availability: 'ready',
    status: 'disconnected',
    lastSyncedAt: null,
    lastError: null,
    secretMasked: null,
    sender: '',
    accountLabel: '',
    settingsPath: null,
    ...overrides,
  }
}

function render(card: ServiceIntegrationCard, mobile = false) {
  const props: ServiceIntegrationsShellViewProps = {
    aligo: {
      loading: false, busy: false, error: null, authRequired: false, settingsLoaded: true,
      moduleDisabled: false, notice: null, settings: null, optOuts: [], balanceText: null,
      settingsForm: { aligoUserIdChange: '', apiKeyChange: '', defaultSenderChange: '', adDisplayNameChange: '', testReceiver: '', testMessage: '' },
      optOutForm: { phone: '', reason: '' },
      setSettingsForm: () => undefined, setOptOutForm: () => undefined,
      handleSaveSettings: async () => undefined, handleDeleteSettings: async () => undefined,
      handleTestSend: async () => undefined, handleFetchBalance: async () => undefined,
      handleAddOptOut: async () => undefined, handleRemoveOptOut: async () => undefined, reload: async () => undefined,
    },
    loading: false,
    error: '',
    notice: '',
    balanceText: '',
    providers: [card],
    busyKey: '',
    onConnect: () => undefined,
    onDisconnect: () => undefined,
    onOpenSettings: () => undefined,
    onRefreshBalance: () => undefined,
  }
  const View = mobile ? ServiceIntegrationsMobileView : ServiceIntegrationsPCView
  return renderToStaticMarkup(<View {...props} />)
}

describe('서비스 연동 Google 카드', () => {
  it('미연동: Google 연결 버튼, 해제 비활성, 계정 정보 없음', () => {
    for (const mobile of [false, true]) {
      const html = render(googleCard({}), mobile)
      expect(html).toContain('미연동')
      expect(html).toContain('>연동<')
      expect(html).toMatch(/disabled=""[^>]*>해제</)
      expect(html).not.toContain('Google 계정</dt>')
    }
  })

  const readOnlyGrants = {
    calendarRead: true, tasksRead: true, writeEnabled: false,
    calendarWrite: false, tasksWrite: false, driveEnabled: false, drive: false,
  }

  it('연동된 계정은 현재 읽기 권한과 계정 정보를 표시한다', () => {
    const html = render(googleCard({ status: 'connected', accountLabel: 'alice@example.com', grants: readOnlyGrants }))
    expect(html).toContain('<h3>Google</h3>')
    expect(html).toContain('연동됨')
    expect(html).toContain('alice@example.com')
    expect(html).toContain('Calendar 허용 · Tasks 허용')
    expect(html).toContain('다시 연동')
    expect(html).toContain('>해제<')
    expect(html).toContain('마지막 동기화')
    expect(html).not.toContain('자격 증명')
  })

  it('Calendar에만 동의한 계정은 Tasks 미허용 상태를 표시한다', () => {
    for (const mobile of [false, true]) {
      const html = render(googleCard({
        status: 'connected', accountLabel: 'alice@example.com', grants: { ...readOnlyGrants, tasksRead: false },
      }), mobile)
      expect(html).toContain('연동됨')
      expect(html).toContain('Calendar 허용 · Tasks 미허용')
      expect(html).toContain('다시 연동')
    }
  })

  it('연동 오류 상태에서도 다시 연동할 수 있다', () => {
    const html = render(googleCard({ status: 'error', accountLabel: 'alice@example.com' }))
    expect(html).toContain('오류')
    expect(html).toContain('다시 연동')
  })

  it('미설정: 연결 버튼 비활성', () => {
    const html = render(googleCard({ status: 'unconfigured', availability: 'unconfigured' }))
    expect(html).toContain('미설정')
    expect(html).toMatch(/disabled=""[^>]*>연동</)
  })

  it('connect 응답의 이동 주소는 accounts.google.com 일 때만 따른다', () => {
    expect(readServiceIntegrationConnectResult({ action: 'redirect', url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' }))
      .toEqual({ url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' })
    expect(readServiceIntegrationConnectResult({ success: true, data: { url: 'https://evil.example/auth' } })).toEqual({})
    expect(readServiceIntegrationConnectResult({ url: 'javascript:alert(1)' })).toEqual({})
  })

  it('callback 오류 reason 을 이해 가능한 문구로', () => {
    expect(googleCallbackMessage('error', 'access_denied').error).toContain('취소')
    expect(googleCallbackMessage('drive_error', 'account_mismatch').error).toContain('다시 시도')
    expect(googleCallbackMessage('write_connected', 'write_scope_partial').notice).toContain('Calendar')
    expect(googleCallbackMessage('error', '???').error).toContain('연결에 실패했습니다')
  })

  it('검증 기간 허용 목록 밖(connectAllowed=false): Google 연동 준비 중 버튼 비활성, Google 연결 버튼 없음', () => {
    for (const mobile of [false, true]) {
      const html = render(googleCard({ connectAllowed: false }), mobile)
      expect(html).toMatch(/disabled=""[^>]*>Google 연동 준비 중</)
      expect(html).not.toContain('>연동<')
    }
    const allowed = render(googleCard({ connectAllowed: true }))
    expect(allowed).toContain('>연동<')
    expect(allowed).not.toContain('Google 연동 준비 중')
  })
})
