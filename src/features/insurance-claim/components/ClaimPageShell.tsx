import type { ReactNode } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import InsuranceClaimSubnav from './InsuranceClaimSubnav'

type ClaimPageShellProps = {
  title?: string
  subtitle?: ReactNode
  headerExtra?: ReactNode
  children: ReactNode
  className?: string
  onTabNavigate?: (path: string) => void
}

export default function ClaimPageShell({
  title,
  subtitle,
  headerExtra,
  children,
  className,
  onTabNavigate,
}: ClaimPageShellProps) {
  const { user } = useAuth()
  const rootClass = ['page', 'insurance-claim-page', 'insurance-claim-shell', className]
    .filter(Boolean)
    .join(' ')

  const body = <>
      {title || subtitle || headerExtra ? <header className="page-header insurance-claim-shell__header">
        {title ? <h1>{title}</h1> : null}
        {subtitle ? <p>{subtitle}</p> : null}
        {headerExtra}
      </header> : null}
      {children}
    </>
  return (
    <main className={rootClass}>
      <InsuranceClaimSubnav onNavigate={onTabNavigate} />
      {user?.role === 'USER'
        ? <div id="customer-workspace-page-panel" className="claim-index-paper sms-module__content" role="tabpanel">{body}</div>
        : body}
    </main>
  )
}