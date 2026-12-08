import type { SmsAutomationSection } from '../../hooks/useSmsAiRecurringState'

type Props = {
  section: SmsAutomationSection
  onChange: (section: SmsAutomationSection) => void
  variant: 'pc' | 'mobile'
}

const TABS: { id: SmsAutomationSection; label: string }[] = [
  { id: 'classic', label: '생일·기념일 자동발송' },
  { id: 'ai_recurring', label: 'AI 정기 자동발송' },
  { id: 'reference', label: 'AI 참고자료' },
]

export default function SmsAutomationKindTabs({ section, onChange, variant }: Props) {
  const scope =
    variant === 'pc'
      ? 'sms-automation-rules-page--pc'
      : 'sms-automation-rules-page--mobile'
  return (
    <div
      className={`sms-automation-kind-tabs sms-automation-kind-tabs--${variant} ${scope}`}
      role="tablist"
      aria-label="문자 자동화 종류"
    >
      {TABS.map((tab) => {
        const selected = section === tab.id
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`sms-automation-kind-tab-${tab.id}`}
            aria-selected={selected}
            aria-pressed={selected}
            tabIndex={selected ? 0 : -1}
            className={`sms-automation-kind-tabs__tab${selected ? ' sms-automation-kind-tabs__tab--active' : ''}`}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}