import { describe, expect, it } from 'vitest'
import { ensureKeywordInputRows, validateAiRecurringKeywords } from './smsAiRecurringKeywords'

describe('validateAiRecurringKeywords', () => {
  it('rejects all empty', () => {
    expect(validateAiRecurringKeywords(['', '  '])).toEqual({
      ok: false,
      message: '문자 작성 키워드를 최소 1개 입력해 주세요.',
    })
  })

  it('trims and rejects case-insensitive duplicates', () => {
    expect(validateAiRecurringKeywords(['암보험', ' 암보험 '])).toEqual({
      ok: false,
      message: '중복 키워드: 「암보험」',
    })
  })

  it('accepts distinct keywords', () => {
    expect(validateAiRecurringKeywords(['a', 'b', ''])).toEqual({ ok: true, keywords: ['a', 'b'] })
  })
})

describe('ensureKeywordInputRows', () => {
  it('returns one empty row when list is empty', () => {
    expect(ensureKeywordInputRows([])).toEqual([''])
  })
})