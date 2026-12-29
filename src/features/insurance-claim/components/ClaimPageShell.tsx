import type { ReactNode } from 'react'
import useIsMobile from '../../../hooks/useIsMobile'
import { TabbedWorkspace } from '../../sms/components/TabbedWorkspace'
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
  const variant = useIsMobile() ? 'mobile' : 'pc'
  const tabbed = user?.role === 'USER'
  const rootClass = [
    'page',
    'insurance-claim-page',
    `insurance-claim-page--${variant}`,
    'insurance-claim-shell',
    className,
    tabbed && 'page--with-back',
    tabbed && 'sms-module-page',
    tabbed && `sms-module-page--${variant}`,
  ]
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
      {tabbed ? (
        <TabbedWorkspace variant={variant} navigation={<InsuranceClaimSubnav onNavigate={onTabNavigate} />} tabPanel>
          {body}
        </TabbedWorkspace>
      ) : <><InsuranceClaimSubnav onNavigate={onTabNavigate} />{body}</>}
    </main>
  )
}