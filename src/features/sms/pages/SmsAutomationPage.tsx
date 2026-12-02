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
  const viewProps: SmsAutomationViewProps = { classicState, aiState }
  return (
    <ResponsiveLayout<SmsAutomationViewProps>
      PC={SmsAutomationPCView}
      Mobile={SmsAutomationMobileView}
      viewProps={viewProps}
    />
  )
}
