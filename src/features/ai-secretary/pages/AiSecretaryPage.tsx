import { useAuth } from '../../auth/AuthProvider'
import { GaNewsletterAiWorkspace } from '../components/GaNewsletterAiWorkspace'
import AiSecretaryWorkspace from '../components/AiSecretaryWorkspace'
import { isAiSecretaryUserUiEnabled } from '../config/aiSecretaryUserUiGate'
import { AiSecretaryComingSoonPage } from './AiSecretaryComingSoonPage'

export default function AiSecretaryPage() {
  const { user } = useAuth()
  if (user?.role === 'GA_ADMIN' || user?.role === 'GA_STAFF') return <GaNewsletterAiWorkspace />
  if (!isAiSecretaryUserUiEnabled()) {
    return <AiSecretaryComingSoonPage />
  }
  return <AiSecretaryWorkspace variant="page" />
}
