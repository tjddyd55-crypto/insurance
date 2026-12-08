import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CompanyCardInsurerTitle } from './CompanyCardInsurerTitle'

describe('CompanyCardInsurerTitle', () => {
  it('logoPath가 없으면 텍스트만 렌더한다', () => {
    const html = renderToStaticMarkup(<CompanyCardInsurerTitle companyName="삼성생명" />)
    expect(html).toContain('삼성생명')
    expect(html).toContain('company-card__title-inner--text-only')
    expect(html).not.toContain('company-card__title-logo')
  })

  it('logoPath가 있으면 로고 마크와 이름을 함께 렌더한다', () => {
    const html = renderToStaticMarkup(
      <CompanyCardInsurerTitle companyName="삼성생명" logoPath="/assets/logo.png" />,
    )
    expect(html).toContain('company-card__title-logo')
    expect(html).toContain('삼성생명')
    expect(html).toContain('/assets/logo.png')
  })
})