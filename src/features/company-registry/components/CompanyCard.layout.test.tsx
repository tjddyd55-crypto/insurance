import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CompanyCard } from './CompanyCard'
import type { CompanyDirectoryEntry } from '../domain/types'

const sampleEntry: CompanyDirectoryEntry = {
  id: 1,
  companyCode: 'INS000001',
  category: 'NON_LIFE',
  name: '테스트손보',
  customerCenter: '1544-0000',
  systemPhone: '02-000-0000',
  incallNumber: '',
  visitInfo: '화요일',
  contacts: [
    { id: 10, companyId: 1, name: '홍길동', position: '설계매니저', phone: '010-1234-5678' },
  ],
  general: null,
}

describe('CompanyCard layout markup', () => {
  it('기본 연락처·담당자 행이 5열 그리드 슬롯을 공유한다', () => {
    const html = renderToStaticMarkup(<CompanyCard variant="directory" entry={sampleEntry} />)

    expect(html).toContain('company-card-row__name-slot')
    expect(html).toContain('company-card-row__action--tel')
    expect(html).toContain('company-card-row__action--copy')
    expect(html).not.toContain('contact-row-main')
    expect(html).toContain('aria-label="고객센터 전화"')
    expect(html).toContain('aria-label="담당자 번호 복사"')
  })

  it('히스토리 카드도 동일한 행 슬롯을 사용한다', () => {
    const html = renderToStaticMarkup(
      <CompanyCard
        variant="history"
        companyName="테스트손보"
        before={{
          customerCenter: '',
          system: '',
          incall: '',
          visitInfo: '',
          contacts: [],
        }}
        after={{
          customerCenter: '1544-0000',
          system: '',
          incall: '',
          visitInfo: '',
          contacts: [{ name: '김', position: '팀장', phone: '010-0000-1111' }],
        }}
      />,
    )

    expect(html).toContain('company-card--diff')
    expect(html).toContain('company-card-row__name-slot')
    expect(html).not.toContain('contact-row-main')
  })
})