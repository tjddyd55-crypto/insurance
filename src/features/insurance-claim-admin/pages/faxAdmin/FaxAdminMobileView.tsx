import FaxAdminBody from './FaxAdminBody'
import type { FaxAdminViewProps } from './faxAdminViewProps'

export default function FaxAdminMobileView(props: FaxAdminViewProps) {
  return (
    <main className="page fax-admin-page fax-admin-page--mobile">
      <div className="fax-admin-shell">
        <FaxAdminBody {...props} variant="mobile" />
      </div>
    </main>
  )
}