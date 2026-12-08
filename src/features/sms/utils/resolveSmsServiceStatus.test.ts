import { describe, expect, it } from 'vitest'
import { EMPTY_SMS_SETTINGS, type SmsSettings } from '../types/sms.types'
import { resolveSmsServiceStatus } from './resolveSmsServiceStatus'

function settings(overrides: Partial<SmsSettings>): SmsSettings {
  return { ...EMPTY_SMS_SETTINGS, ...overrides }
}

describe('resolveSmsServiceStatus', () => {
  it('returns system when moduleDisabled', () => {
    expect(resolveSmsServiceStatus(null, { moduleDisabled: true })).toBe('system')
  })

  it('returns none when settings are not loaded', () => {
    expect(resolveSmsServiceStatus(null, { settingsLoaded: false })).toBe('none')
  })

  it('returns system for module off, misconfigured provider, or invalid mode', () => {
    expect(resolveSmsServiceStatus(settings({ moduleEnabled: false }))).toBe('system')
    expect(resolveSmsServiceStatus(settings({ providerMisconfigured: true }))).toBe('system')
    expect(resolveSmsServiceStatus(settings({ providerMode: 'invalid' }))).toBe('system')
  })

  it('returns test for mock provider or aligo test mode when no system problem', () => {
    expect(
      resolveSmsServiceStatus(
        settings({
          providerIsMock: true,
          providerMode: 'mock',
          configured: false,
        }),
      ),
    ).toBe('test')
    expect(
      resolveSmsServiceStatus(
        settings({
          providerIsMock: false,
          providerMode: 'aligo',
          aligoTestMode: true,
          configured: true,
          isActive: true,
        }),
      ),
    ).toBe('test')
  })

  it('returns not_connected when service is unset or inactive and no higher-priority issue', () => {
    expect(
      resolveSmsServiceStatus(
        settings({
          providerIsMock: false,
          providerMode: 'aligo',
          configured: false,
          isActive: false,
        }),
      ),
    ).toBe('not_connected')
    expect(
      resolveSmsServiceStatus(
        settings({
          providerIsMock: false,
          providerMode: 'aligo',
          configured: true,
          isActive: false,
        }),
      ),
    ).toBe('not_connected')
  })

  it('returns none for a healthy connected production-like configuration', () => {
    expect(
      resolveSmsServiceStatus(
        settings({
          providerIsMock: false,
          providerMode: 'aligo',
          configured: true,
          isActive: true,
          aligoTestMode: false,
        }),
      ),
    ).toBe('none')
  })
})