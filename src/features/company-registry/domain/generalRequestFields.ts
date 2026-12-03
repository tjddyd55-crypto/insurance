import type { InsuranceGeneralDraft } from './types'

export type GeneralRequestFields = {
  manager: string
  phone: string
  fax: string
  email: string
  businessHours: string
  callHours: string
  faxHours: string
  method: string
  notes: string
}

export const EMPTY_GENERAL_REQUEST: GeneralRequestFields = {
  manager: '', phone: '', fax: '', email: '', businessHours: '', callHours: '', faxHours: '', method: '', notes: '',
}

// 기존 description TEXT 컬럼 재사용. 기존 자유문장도 그대로 읽고, 기존 화면에서도 읽을 수 있는 텍스트로 저장한다.
const HEADER = '일반보험 설계의뢰 정보'
const labels = [
  ['manager', '담당자명'], ['businessHours', '업무시간'], ['callHours', '전화 상담 시간'],
  ['faxHours', '팩스 접수 시간'], ['method', '설계의뢰 방법'], ['notes', '업무 안내 및 특이사항'],
] as const

export function decodeGeneralRequest(g?: InsuranceGeneralDraft | null): GeneralRequestFields {
  const result = { ...EMPTY_GENERAL_REQUEST, phone: g?.phone ?? '', fax: g?.fax ?? '', email: g?.email ?? '' }
  const description = g?.description ?? ''
  if (!description.startsWith(HEADER + '\n')) return { ...result, notes: description }
  // JSON 문자열 인코딩으로 줄바꿈/콜론이 포함된 값도 손실 없이 복원.
  for (const line of description.slice(HEADER.length + 1).split('\n')) {
    const match = labels.find(([, label]) => line.startsWith(label + ': '))
    if (!match) return { ...result, notes: description }
    try {
      const value: unknown = JSON.parse(line.slice(match[1].length + 2))
      if (typeof value !== 'string') return { ...result, notes: description }
      result[match[0]] = value
    } catch {
      return { ...result, notes: description }
    }
  }
  return result
}

export function encodeGeneralRequest(fields: GeneralRequestFields): InsuranceGeneralDraft {
  const lines = labels.flatMap(([key, label]) => fields[key].trim() ? [label + ': ' + JSON.stringify(fields[key].trim())] : [])
  return {
    description: lines.length ? [HEADER, ...lines].join('\n') : '',
    phone: fields.phone.trim(), fax: fields.fax.trim(), email: fields.email.trim(),
  }
}

export function hasGeneralRequest(fields: GeneralRequestFields): boolean {
  return Object.values(fields).some((value) => value.trim() !== '')
}
