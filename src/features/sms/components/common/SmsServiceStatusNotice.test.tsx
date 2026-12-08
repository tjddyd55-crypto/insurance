import { type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { EMPTY_SMS_SETTINGS } from '../../types/sms.types'
import { SmsServiceStatusNotice } from './SmsServiceStatusNotice'

const FORBIDDEN_UI = /SMS_|provider|gateway|mock|testmode/i

function renderNoticeHtml(
  props: ComponentProps<typeof SmsServiceStatusNotice>,
) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SmsServiceStatusNotice {...props} />
    </MemoryRouter>,
  )
}

describe('SmsServiceStatusNotice', () => {
  it('renders system notice without internal env terminology', () => {
    const html = renderNoticeHtml({
      moduleDisabled: true,
      settingsLoaded: true,
      settings: EMPTY_SMS_SETTINGS,
    })
    expect(html).toContain('일시적인 문제')
    expect(html).not.toMatch(FORBIDDEN_UI)
    expect(html).not.toContain('서비스 연동으로 이동')
  })

  it('renders not_connected with integration link by default', () => {
    const html = renderNoticeHtml({
      settingsLoaded: true,
      settings: {
        ...EMPTY_SMS_SETTINGS,
        providerIsMock: false,
        providerMode: 'aligo',
        configured: false,
        isActive: false,
      },
    })
    expect(html).toContain('연결되지 않았습니다')
    expect(html).not.toMatch(FORBIDDEN_UI)
    expect(html).toContain('서비스 연동으로 이동')
    expect(html).toContain('href="/service-integrations?focus=aligo"')
  })

  it('hides integration link on service integrations panel', () => {
    const html = renderNoticeHtml({
      settingsLoaded: true,
      hideIntegrationLink: true,
      settings: {
        ...EMPTY_SMS_SETTINGS,
        providerIsMock: false,
        providerMode: 'aligo',
        configured: false,
      },
    })
    expect(html).toContain('연결되지 않았습니다')
    expect(html).not.toContain('서비스 연동으로 이동')
  })

  it('renders test environment notice without internal codes', () => {
    const html = renderNoticeHtml({
      settingsLoaded: true,
      settings: {
        ...EMPTY_SMS_SETTINGS,
        providerIsMock: true,
        providerMode: 'mock',
        configured: true,
        isActive: true,
      },
    })
    expect(html).toContain('테스트 환경')
    expect(html).not.toMatch(FORBIDDEN_UI)
    expect(html).not.toContain('서비스 연동으로 이동')
  })
})