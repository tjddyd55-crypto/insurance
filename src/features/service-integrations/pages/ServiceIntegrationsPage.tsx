import { useCallback, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import ResponsiveLayout from '../../../components/ResponsiveLayout'
import { useConfirmDialog } from '../../../components/dialog'
import {
  useSmsAligoIntegrationState,
  type SmsAligoIntegrationViewProps,
} from '../../sms/hooks/useSmsAligoIntegrationState'
import '../../sms/sms-module.css'
import { useServiceIntegrationsState, type ServiceIntegrationsViewProps } from '../hooks/useServiceIntegrationsState'
import ServiceIntegrationsMobileView from './service-integrations/ServiceIntegrationsMobileView'
import ServiceIntegrationsPCView from './service-integrations/ServiceIntegrationsPCView'
import '../service-integrations.css'

export type ServiceIntegrationsShellViewProps = ServiceIntegrationsViewProps & {
  aligo: SmsAligoIntegrationViewProps
}

export default function ServiceIntegrationsPage() {
  const state = useServiceIntegrationsState()
  const aligo = useSmsAligoIntegrationState()
  const [searchParams] = useSearchParams()
  const { confirm, confirmDialog } = useConfirmDialog()

  const onDisconnect = useCallback<ServiceIntegrationsViewProps['onDisconnect']>(
    async (provider) => {
      const accepted = await confirm({
        title: '연동 해제',
        message: `${provider.name} 연동을 해제하시겠습니까?`,
        confirmLabel: '해제',
        tone: 'danger',
      })
      if (!accepted) {
        return
      }
      state.onDisconnect(provider)
    },
    [confirm, state],
  )

  useEffect(() => {
    if (searchParams.get('focus') !== 'aligo') {
      return
    }
    const node = document.getElementById('aligo-settings')
    if (!node) {
      return
    }
    const timer = window.setTimeout(() => {
      node.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [searchParams, state.loading, aligo.loading])

  const viewProps: ServiceIntegrationsShellViewProps = {
    ...state,
    onDisconnect,
    aligo,
  }

  return (
    <>
      <ResponsiveLayout<ServiceIntegrationsShellViewProps>
        PC={ServiceIntegrationsPCView}
        Mobile={ServiceIntegrationsMobileView}
        viewProps={viewProps}
      />
      {confirmDialog}
    </>
  )
}