import { useEffect, useState } from 'react'
import { InsurerSiteLogoMark } from '../../insurer-sites/components/InsurerSiteLogoMark'
import { logoSrcForUi } from '../../insurer-sites/lib/insurerSiteLinks'

type CompanyCardInsurerTitleProps = {
  companyName: string
  logoPath?: string
  /** 기본 h3(카드 제목). 편집 목록 등에서는 span */
  as?: 'h3' | 'span'
  className?: string
}

/** InsurerSiteLogoMark 와 동일 기준 — 컴포넌트 자체는 수정하지 않는다. */
function isUnusableLogoDimensions(naturalWidth: number, naturalHeight: number): boolean {
  if (!(naturalWidth > 0 && naturalHeight > 0)) return true
  if (naturalWidth < 16 || naturalHeight < 16) return true
  if (naturalWidth * naturalHeight < 240) return true
  return false
}

type CardLogoDisplay = 'pending' | 'show' | 'hide'

type CardLogoState = { src: string; display: CardLogoDisplay }

function useCardLogoDisplay(resolvedSrc: string): CardLogoDisplay {
  const [logoState, setLogoState] = useState<CardLogoState>(() => ({
    src: resolvedSrc,
    display: resolvedSrc ? 'pending' : 'hide',
  }))

  const display =
    resolvedSrc !== logoState.src ? (resolvedSrc ? 'pending' : 'hide') : logoState.display

  useEffect(() => {
    if (!resolvedSrc) {
      return
    }

    const srcAtStart = resolvedSrc
    const img = new Image()

    const finishLoad = () => {
      if (isUnusableLogoDimensions(img.naturalWidth, img.naturalHeight)) {
        setLogoState({ src: srcAtStart, display: 'hide' })
        return
      }
      setLogoState({ src: srcAtStart, display: 'show' })
    }

    const finishError = () => {
      setLogoState({ src: srcAtStart, display: 'hide' })
    }

    img.addEventListener('load', finishLoad)
    img.addEventListener('error', finishError)
    img.src = resolvedSrc

    if (img.complete) {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        finishLoad()
      } else {
        finishError()
      }
    }

    return () => {
      img.removeEventListener('load', finishLoad)
      img.removeEventListener('error', finishError)
      img.src = ''
    }
  }, [resolvedSrc])

  return display
}

function titleInner(companyName: string, showLogo: boolean, logoPath?: string) {
  if (showLogo && logoPath) {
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

/** 연락처 화면 보험사 카드 제목 — 로고가 없거나 로드 실패 시 텍스트만 표시한다. */
export function CompanyCardInsurerTitle({
  companyName,
  logoPath,
  as = 'h3',
  className,
}: CompanyCardInsurerTitleProps) {
  const resolvedSrc = logoPath ? logoSrcForUi(logoPath) : ''
  const logoDisplay = useCardLogoDisplay(resolvedSrc)
  const showLogo = logoDisplay === 'show' && Boolean(logoPath)

  const inner = titleInner(companyName, showLogo, logoPath)
  if (as === 'span') {
    return (
      <span className={className ? `company-card__title-inline ${className}` : 'company-card__title-inline'}>
        {inner}
      </span>
    )
  }
  return <h3 className={className ? `company-card__title ${className}` : 'company-card__title'}>{inner}</h3>
}