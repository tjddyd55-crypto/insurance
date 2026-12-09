import type { ReactNode } from 'react'
import InsuranceClaimSubnav from './InsuranceClaimSubnav'

type ClaimPageShellProps = {
  title?: string
  subtitle?: ReactNode
  headerExtra?: ReactNode
  children: ReactNode
  className?: string
}

export default function ClaimPageShell({
  title,
  subtitle,
  headerExtra,
  children,
  className,
}: ClaimPageShellProps) {
  const rootClass = ['page', 'insurance-claim-page', 'insurance-claim-shell', className]
    .filter(Boolean)
    .join(' ')

  return (
    <main className={rootClass}>
      <InsuranceClaimSubnav />
      {title || subtitle || headerExtra ? <header className="page-header insurance-claim-shell__header">
        {title ? <h1>{title}</h1> : null}
        {subtitle ? <p>{subtitle}</p> : null}
        {headerExtra}
      </header> : null}
      {children}
    </main>
  )
}