import { useLocation } from 'react-router-dom'
import ResponsiveLayout from '../../../components/ResponsiveLayout'
import { useSmsAutomationRulesState } from '../hooks/useSmsAutomationRulesState'
import { useSmsAiRecurringState } from '../hooks/useSmsAiRecurringState'
import SmsAutomationMobileView from './automation/SmsAutomationMobileView'
import SmsAutomationPCView, { type SmsAutomationViewProps } from './automation/SmsAutomationPCView'
import '../sms-module.css'
import '../sms-automation.css'

export default function SmsAutomationPage() {
  const classicState = useSmsAutomationRulesState()
  const aiState = useSmsAiRecurringState()
  const location = useLocation()
  const reference = new URLSearchParams(location.search).get('section') === 'reference'
  const viewProps: SmsAutomationViewProps = { classicState, aiState, reference }
  return (
    <ResponsiveLayout<SmsAutomationViewProps>
      PC={SmsAutomationPCView}
      Mobile={SmsAutomationMobileView}
      viewProps={viewProps}
    />
  )
}
