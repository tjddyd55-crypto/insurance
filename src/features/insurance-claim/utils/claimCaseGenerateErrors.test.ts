import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../lib/apiClient'
import { mapClaimGenerateError } from './claimCaseGenerateErrors'

describe('mapClaimGenerateError', () => {
  it('maps required missing labels', () => {
    const err = new ApiError('필수 항목', 400, {
      code: 'CLAIM_REQUIRED_MISSING',
      data: { labels: ['피보험자 이름'] },
    })
    const view = mapClaimGenerateError(err)
    expect(view.type).toBe('required_missing')
    if (view.type === 'required_missing') {
      expect(view.labels).toEqual(['피보험자 이름'])
    }
  })

  it('maps signature stale', () => {
    const err = new ApiError('재서명', 400, {
      code: 'SIGNATURE_STALE',
      data: { roles: ['피보험자'] },
    })
    const view = mapClaimGenerateError(err)
    expect(view.type).toBe('signature_stale')
  })

  it('maps pdf overflow field label', () => {
    const err = new ApiError('초과', 400, {
      code: 'PDF_TEXT_OVERFLOW',
      data: { fieldLabel: '사고 경위' },
    })
    const view = mapClaimGenerateError(err)
    expect(view.type).toBe('pdf_overflow')
    if (view.type === 'pdf_overflow') {
      expect(view.fieldLabel).toBe('사고 경위')
      expect(view.problems.length).toBeGreaterThan(0)
    }
  })

  it('maps pdf overflow problems array', () => {
    const err = new ApiError('A 청구서의 "사고장소" 칸에는 약 10자까지 들어갑니다(현재 20자).', 400, {
      code: 'PDF_TEXT_OVERFLOW',
      data: {
        problems: [
          {
            fieldLabel: '사고장소',
            maxChars: 10,
            currentChars: 20,
            message: 'A 청구서의 "사고장소" 칸에는 약 10자까지 들어갑니다(현재 20자).',
          },
        ],
      },
    })
    const view = mapClaimGenerateError(err)
    expect(view.type).toBe('pdf_overflow')
    if (view.type === 'pdf_overflow') {
      expect(view.problems[0].message).toContain('10자')
    }
  })
})