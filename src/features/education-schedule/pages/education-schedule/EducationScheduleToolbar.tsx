import { EDUCATION_EMPHASIS_OPTIONS } from '../../api/educationScheduleApi'
import FormSelect from '../../../../components/form/FormSelect'
import { Button } from '../../../../components/ui/Button'
import { periodTitle } from '../../../schedule/domain/scheduleRange'
import type { EducationScheduleViewProps } from '../EducationSchedulePage'

export default function EducationScheduleToolbar({
  month, scope, scopeOptions, data, canCreate, onMonth, onToday, onScope, onAdd, onAi, onPrint,
}: EducationScheduleViewProps) {
  return (
    <header className="education-toolbar">
      <h1>교육일정</h1>
      {scopeOptions && (
        <label className="education-scope">
          일정 범위
          <FormSelect
            value={scope}
            onChange={(event) => onScope(event.target.value)}
            options={[{ value: '', label: '범위 선택' }, ...scopeOptions.map((option) => ({ value: option.key, label: option.label }))]}
          />
        </label>
      )}
      <div className="education-month-controls">
        <Button variant="secondary" size="sm" onClick={() => onMonth(-1)}>이전 달</Button>
        <strong aria-live="polite">{periodTitle('month', month + '-01')}</strong>
        <Button variant="secondary" size="sm" onClick={() => onMonth(1)}>다음 달</Button>
        <Button variant="secondary" size="sm" onClick={onToday}>이번 달</Button>
      </div>
      <div className="education-actions">
        <div className="education-emphasis-legend" aria-label="교육일정 강조 범례">
          {[...EDUCATION_EMPHASIS_OPTIONS].reverse().map((option) => (
            <span key={option.value} data-emphasis={option.value}><i aria-hidden="true" />{option.label}</span>
          ))}
        </div>
        {canCreate && <>
          <Button size="sm" onClick={onAdd}>+ 교육일정 등록</Button>
          <Button variant="secondary" size="sm" onClick={onAi}>AI 이미지 등록</Button>
        </>}
        <Button variant="secondary" size="sm" onClick={onPrint} disabled={!data || (data.canSelectScope && !data.selectedScope)}>출력</Button>
      </div>
    </header>
  )
}
