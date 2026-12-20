import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { IntroLandingSections } from './IntroLandingSections'

function render(node: ReactNode) {
  return renderToStaticMarkup(<MemoryRouter initialEntries={['/introduction/']}>{node}</MemoryRouter>)
}

describe('ONE FC introduction conversion paths', () => {
  it('shows the current free period on the download CTA and repeats the public coupon by the install links', () => {
    const html = render(
      <IntroLandingSections
        goToSection={() => {}}
        contactForm={null}
        pricing={{
          status: 'ready',
          monthly: null,
          annual: null,
          coupon: { code: 'PUBLIC-TEST', title: '2개월 무료 쿠폰', freeMonths: 2, description: '신규 가입 쿠폰' },
        }}
      />,
    )

    expect(html).toMatch(/<a[^>]+href="#download"[^>]*>2개월 무료로 시작하기<\/a>/)
    expect(html).toContain('앱 또는 PC 프로그램 설치 → 회원가입 → 쿠폰 등록')
    expect(html).toMatch(/id="download"[\s\S]*data-testid="intro-download-coupon-code">PUBLIC-TEST[\s\S]*코드 복사[\s\S]*Android 앱 설치/)
    expect(html).toContain('data-testid="intro-signup-coupon-code">PUBLIC-TEST')
  })

  it.each(['loading', 'ready', 'error'] as const)('does not advertise a coupon without a confirmed offer (%s)', (status) => {
    const html = render(
      <IntroLandingSections
        goToSection={() => {}}
        contactForm={null}
        pricing={{ status, monthly: null, annual: null, coupon: null }}
      />,
    )

    expect(html).toMatch(/<a[^>]+href="#download"[^>]*>ONE FC 설치하기<\/a>/)
    expect(html).not.toContain('무료로 시작하기')
    expect(html).not.toContain('intro-download-coupon-code')
  })
})
