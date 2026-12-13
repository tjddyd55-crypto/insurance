import type { ReactNode } from 'react'
import '../sms-module.css'

export function TabbedWorkspace({
  variant,
  navigation,
  children,
  tabPanel = false,
}: {
  variant: 'pc' | 'mobile'
  navigation: ReactNode
  children: ReactNode
  tabPanel?: boolean
}) {
  return (
    <div className={`sms-module__workspace sms-module__workspace--${variant}`}>
      <div className={`sms-module__topbar sms-module__topbar--${variant}`}>{navigation}</div>
      <div
        id={tabPanel ? 'customer-workspace-page-panel' : undefined}
        role={tabPanel ? 'tabpanel' : undefined}
        className="sms-module__content"
      >
        {children}
      </div>
    </div>
  )
}
