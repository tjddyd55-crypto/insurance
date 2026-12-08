import { describe, expect, it } from 'vitest'
import type { ClaimTemplateFieldSpec } from './claimTemplateFormFields'
import {
  isMultiSelectCheckboxTemplateField,
  parseMultiCheckboxValue,
  templateCheckboxPlacementOptions,
  toggleMultiCheckboxValue,
} from './claimTemplateFormFields'

const medicalAid: ClaimTemplateFieldSpec = {
  fieldKey: 'claim_medical_aid',
  label: '의료급여',
  fieldType: 'checkbox',
  placements: [
    { page: 0, x: 1, y: 1, checkedValue: 'yes', optionLabel: '예' },
    { page: 0, x: 2, y: 1, checkedValue: 'no', optionLabel: '아니오' },
  ],
}

const notifyChannel: ClaimTemplateFieldSpec = {
  fieldKey: 'claim_notify_channel',
  label: '안내 방법',
  fieldType: 'checkbox',
  placements: [
    { page: 0, x: 1, y: 1, checkedValue: 'sms', optionLabel: '문자' },
    { page: 0, x: 2, y: 1, checkedValue: 'email', optionLabel: '이메일' },
  ],
}

describe('templateCheckboxPlacementOptions', () => {
  it('placement optionLabel/checkedValue 로 옵션을 만든다', () => {
    expect(templateCheckboxPlacementOptions(medicalAid)).toEqual([
      { value: 'yes', label: '예' },
      { value: 'no', label: '아니오' },
    ])
  })
})

describe('isMultiSelectCheckboxTemplateField', () => {
  it('yes/no 는 단일 선택', () => {
    expect(isMultiSelectCheckboxTemplateField(medicalAid)).toBe(false)
  })
  it('안내 채널은 다중 선택', () => {
    expect(isMultiSelectCheckboxTemplateField(notifyChannel)).toBe(true)
  })
})

describe('toggleMultiCheckboxValue', () => {
  it('JSON 배열로 다중 값을 저장한다', () => {
    const first = toggleMultiCheckboxValue('', 'sms', true)
    expect(first).toBe('sms')
    const second = toggleMultiCheckboxValue(first, 'email', true)
    expect(parseMultiCheckboxValue(second).sort()).toEqual(['email', 'sms'])
  })
})