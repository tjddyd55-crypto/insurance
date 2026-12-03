import type { ReactNode } from 'react'

type InsurerNewsUploadPageShellProps = {
  title: string
  subtitle?: string
  wide?: boolean
  children?: ReactNode
  /** 로딩·오류·세션 없음 등 폼 대신 표시할 본문 */
  placeholder?: ReactNode
}

/**
 * 원수사·손해사정사·동적 소식지(board-writer) 업로드 화면 공통 레이아웃 SSOT.
 * AppWorkspaceLayout 의 insurer/news/upload 와 동일한 main·header 마크업을 유지한다.
 */
export function InsurerNewsUploadPageShell({
  title,
  subtitle,
  wide = false,
  children,
  placeholder,
}: InsurerNewsUploadPageShellProps) {
  return (
    <main className={wide ? "page page--with-back insurer-news-page ga-news-ai-page" : "page page--with-back insurer-news-page"}>
      {placeholder ?? (
        <>
          <header className="page-header" style={{ marginBottom: 16 }}>
            <h1 style={{ marginBottom: 8 }}>{title}</h1>
            {subtitle ? <p className="insurer-news-muted">{subtitle}</p> : null}
          </header>
          {children}
        </>
      )}
    </main>
  )
}