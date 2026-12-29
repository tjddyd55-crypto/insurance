import ResponsiveLayout from '../../../components/ResponsiveLayout'
import './fax-admin.css'
import FaxAdminMobileView from './faxAdmin/FaxAdminMobileView'
import FaxAdminPCView from './faxAdmin/FaxAdminPCView'
import { useFaxAdminState } from './faxAdmin/useFaxAdminState'

export default function FaxAdmin() {
  const viewProps = useFaxAdminState()
  return (
    <ResponsiveLayout PC={FaxAdminPCView} Mobile={FaxAdminMobileView} viewProps={viewProps} />
  )
}