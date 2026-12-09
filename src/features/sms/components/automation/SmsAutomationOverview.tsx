import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SmsAutomationViewProps } from '../../pages/automation/SmsAutomationPCView'
import SmsAutomationKindTabs from './SmsAutomationKindTabs'

export function SmsAutomationNotice({ notice, clear }: { notice: string | null; clear: () => void }) {
  const clearRef = useRef(clear)
  useEffect(() => { clearRef.current = clear }, [clear])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => clearRef.current(), 1500)
    return () => window.clearTimeout(timer)
  }, [notice])
  return notice ? createPortal(<div className="sms-automation-toast" role="status">{notice}</div>, document.body) : null
}

export default function SmsAutomationOverview({ classicState, aiState, variant }: SmsAutomationViewProps & { variant: 'pc' | 'mobile' }) {
  const [filter, setFilter] = useState<'all' | 'active' | 'stopped' | null>(null)
  const rules = [
    ...classicState.rules.map(r => ({ ...r, kind: 'classic' as const })),
    ...aiState.rules.map(r => ({ ...r, kind: 'ai_recurring' as const })),
  ]
  const active = rules.filter(r => r.isActive).length
  const busy = classicState.loading || aiState.loading
  const options = [
    { id: 'all' as const, label: '전체 규칙', count: rules.length },
    { id: 'active' as const, label: '가동 중', count: active },
    { id: 'stopped' as const, label: '중지 중', count: rules.length - active },
  ]
  const visible = rules.filter(r => filter === 'all' || (filter === 'active' ? r.isActive : !r.isActive))
  return <>
    <div className="sms-automation-overview">
      <SmsAutomationKindTabs section={aiState.section} onChange={section => { setFilter(null); aiState.setSection(section) }} variant={variant} />
      <div className="sms-automation-overview__counts" aria-label="전체 자동발송 규칙 현황">
        {options.map(o => <button key={o.id} type="button" aria-expanded={filter === o.id} onClick={() => setFilter(f => f === o.id ? null : o.id)}>{o.label} <strong>{busy ? '…' : (classicState.error || aiState.error) ? '—' : o.count}</strong></button>)}
      </div>
    </div>
    {filter !== null && <section className="sms-automation-overview__list" aria-label="통합 자동발송 규칙">
      {(classicState.error || aiState.error) && <p role="alert">일부 규칙을 불러오지 못했습니다.</p>}
      {busy ? <p>불러오는 중…</p> : visible.length === 0 ? <p>해당 규칙이 없습니다.</p> : visible.map(r => <button type="button" key={r.kind + ':' + r.id} onClick={() => {
        aiState.setSection(r.kind)
        if (r.kind === 'classic') classicState.selectRule(r.id)
        else aiState.selectRule(r.id)
        setFilter(null)
      }}><strong>{r.ruleName}</strong><span>{r.kind === 'classic' ? '생일·기념일' : 'AI 정기'} · {r.isActive ? '가동 중' : '중지 중'}</span></button>)}
    </section>}
  </>
}
