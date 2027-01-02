import type { PdfFieldType } from '../types'

export type ClaimLegalRepFieldPreset = {
  fieldKey: string
  label: string
  fieldType: PdfFieldType
  /** consent_p{n}_… 키에 치환할 페이지 번호 (없으면 고정 키) */
  consentPage?: number
}

export const CLAIM_LEGAL_REP_STATIC_PRESETS: ReadonlyArray<
  Omit<ClaimLegalRepFieldPreset, 'consentPage'>
> = [
  { fieldKey: 'claim_guardian_name', label: '법정대리인 이름', fieldType: 'text' },
  { fieldKey: 'signature_guardian', label: '법정대리인 서명', fieldType: 'signature' },
  { fieldKey: 'guardian_ssn', label: '법정대리인 주민등록번호', fieldType: 'text' },
  { fieldKey: 'guardian_phone', label: '법정대리인 연락처', fieldType: 'text' },
  { fieldKey: 'guardian_relation', label: '피보험자와의 관계', fieldType: 'text' },
  { fieldKey: 'guardian_1_name', label: '법정대리인(1) 이름', fieldType: 'text' },
  { fieldKey: 'guardian_2_name', label: '법정대리인(2) 이름', fieldType: 'text' },
  { fieldKey: 'signature_guardian_2', label: '법정대리인(2) 서명', fieldType: 'signature' },
  { fieldKey: 'signature_joint_custody', label: '공동친권자 서명', fieldType: 'signature' },
]

export function consentLegalRepPresetsForPage(page: number): ClaimLegalRepFieldPreset[] {
  const p = Math.max(1, Math.min(9, Math.floor(page)))
  return [
    {
      fieldKey: `consent_p${p}_guardian_1_name`,
      label: `동의서 p${p} 법정대리인(1) 이름`,
      fieldType: 'text',
      consentPage: p,
    },
    {
      fieldKey: `consent_p${p}_signature_guardian_1`,
      label: `동의서 p${p} 법정대리인(1) 서명`,
      fieldType: 'signature',
      consentPage: p,
    },
    {
      fieldKey: `consent_p${p}_guardian_2_name`,
      label: `동의서 p${p} 법정대리인(2) 이름`,
      fieldType: 'text',
      consentPage: p,
    },
    {
      fieldKey: `consent_p${p}_signature_guardian_2`,
      label: `동의서 p${p} 법정대리인(2) 서명`,
      fieldType: 'signature',
      consentPage: p,
    },
  ]
}