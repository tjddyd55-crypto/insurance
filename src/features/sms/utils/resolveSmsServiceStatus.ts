import type { SmsSettings } from '../types/sms.types'

export type SmsServiceStatusKind = 'system' | 'not_connected' | 'test' | 'none'

export type ResolveSmsServiceStatusOptions = {
  moduleDisabled?: boolean
  settingsLoaded?: boolean
}

export function resolveSmsServiceStatus(
  settings: SmsSettings | null | undefined,
  options: ResolveSmsServiceStatusOptions = {},
): SmsServiceStatusKind {
  const { moduleDisabled = false, settingsLoaded = true } = options

  if (moduleDisabled) {
    return 'system'
  }

  if (!settingsLoaded || !settings) {
    return 'none'
  }

  if (
    !settings.moduleEnabled ||
    settings.providerMisconfigured ||
    settings.providerMode === 'invalid'
  ) {
    return 'system'
  }

  if (settings.providerIsMock || settings.providerMode === 'mock' || settings.aligoTestMode) {
    return 'test'
  }

  if (!settings.configured || !settings.isActive) {
    return 'not_connected'
  }

  return 'none'
}

export const SMS_SERVICE_STATUS_COPY = {
  system:
    '문자 서비스에 일시적인 문제가 있어 발송할 수 없습니다. 관리자에게 문의해 주세요.',
  not_connected: '문자 서비스가 연결되지 않았습니다. 서비스 연동 설정을 확인해 주세요.',
  test: '테스트 환경입니다. 실제 문자는 발송되지 않습니다.',
  integrationLinkLabel: '서비스 연동으로 이동',
  integrationLinkTo: '/service-integrations?focus=aligo',
} as const