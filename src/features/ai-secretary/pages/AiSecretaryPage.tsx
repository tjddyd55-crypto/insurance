import { useAuth } from '../../auth/AuthProvider'
import { GaNewsletterAiWorkspace } from '../components/GaNewsletterAiWorkspace'
import AiSecretaryWorkspace from '../components/AiSecretaryWorkspace'
import { isAiSecretaryUserUiEnabled } from '../config/aiSecretaryUserUiGate'
import { AiSecretaryComingSoonPage } from './AiSecretaryComingSoonPage'

export default function AiSecretaryPage() {
  const { user } = useAuth()
  if (!isAiSecretaryUserUiEnabled()) {
    return <AiSecretaryComingSoonPage />
  }
  if (user?.role === 'GA_ADMIN' || user?.role === 'GA_STAFF') return <GaNewsletterAiWorkspace />
  return <AiSecretaryWorkspace variant="page" />
}
