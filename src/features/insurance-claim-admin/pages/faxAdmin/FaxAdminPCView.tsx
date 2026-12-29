import FaxAdminBody from './FaxAdminBody'
import type { FaxAdminViewProps } from './faxAdminViewProps'

export default function FaxAdminPCView(props: FaxAdminViewProps) {
  return (
    <main className="page fax-admin-page fax-admin-page--pc">
      <div className="fax-admin-shell">
        <FaxAdminBody {...props} variant="pc" />
      </div>
    </main>
  )
}