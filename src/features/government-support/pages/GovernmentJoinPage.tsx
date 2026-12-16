import { useParams } from 'react-router-dom'
import { RegisterPage } from '../../auth/pages/RegisterPage'

export default function GovernmentJoinPage() {
  const { agencyCode } = useParams()
  return <RegisterPage key={agencyCode} signupIndustry="government" initialAgencyCode={agencyCode} />
}
