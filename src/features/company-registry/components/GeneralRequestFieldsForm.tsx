import { FormInput } from '../../../components/form'
import type { GeneralRequestFields } from '../domain/generalRequestFields'

const inputs = [
  ['manager', '담당자명'], ['phone', '전화번호'], ['fax', 'FAX'], ['email', '이메일'],
  ['businessHours', '업무시간'], ['callHours', '전화 상담 가능 시간'], ['faxHours', '팩스 접수 가능 시간'],
] as const
const textAreas = [['method', '설계의뢰 방법'], ['notes', '업무 안내 및 특이사항']] as const

export function GeneralRequestFieldsForm({ value, onChange }: {
  value: GeneralRequestFields
  onChange: (value: GeneralRequestFields) => void
}) {
  return <div className="company-contacts-block company-contacts-block--editing">
    <h4>일반보험 설계의뢰</h4>
    {inputs.map(([key, label]) => <label className="field" key={key}>
      <span className="field__label">{label}</span>
      <FormInput className="field__control" value={value[key]} onChange={(event) => onChange({ ...value, [key]: event.target.value })} />
    </label>)}
    {textAreas.map(([key, label]) => <label className="field" key={key}>
      <span className="field__label">{label}</span>
      <textarea className="field__control" rows={3} value={value[key]} onChange={(event) => onChange({ ...value, [key]: event.target.value })} />
    </label>)}
  </div>
}
