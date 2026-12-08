import { InsurerSiteLogoMark } from '../../insurer-sites/components/InsurerSiteLogoMark'

type CompanyCardInsurerTitleProps = {
  companyName: string
  logoPath?: string
  /** 기본 h3(카드 제목). 편집 목록 등에서는 span */
  as?: 'h3' | 'span'
  className?: string
}

function titleInner(companyName: string, logoPath?: string) {
  if (logoPath) {
    return (
      <span className="company-card__title-inner company-card__title-inner--with-logo">
        <span className="company-card__title-logo" aria-hidden="true">
          <InsurerSiteLogoMark name={companyName} logoPath={logoPath} variant="userCard" />
        </span>
        <span className="company-card__title-text">{companyName}</span>
      </span>
    )
  }
  return (
    <span className="company-card__title-inner company-card__title-inner--text-only">{companyName}</span>
  )
}

/** 연락처 화면 보험사 카드 제목 — 로고가 없으면 계정관리와 같이 텍스트만 표시한다. */
export function CompanyCardInsurerTitle({
  companyName,
  logoPath,
  as = 'h3',
  className,
}: CompanyCardInsurerTitleProps) {
  const inner = titleInner(companyName, logoPath)
  if (as === 'span') {
    return (
      <span className={className ? `company-card__title-inline ${className}` : 'company-card__title-inline'}>
        {inner}
      </span>
    )
  }
  return <h3 className={className ? `company-card__title ${className}` : 'company-card__title'}>{inner}</h3>
}