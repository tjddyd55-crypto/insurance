import type { ReactNode } from 'react'
import InsuranceClaimSubnav from './InsuranceClaimSubnav'

type ClaimPageShellProps = {
  title: string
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
      <header className="page-header insurance-claim-shell__header">
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
        {headerExtra}
      </header>
      {children}
    </main>
  )
}