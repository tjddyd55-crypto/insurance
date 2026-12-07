import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../lib/apiClient'
import { mapPublicSignHttpError } from './claimPublicSignApi'

describe('mapPublicSignHttpError', () => {
  it('maps locked verify to friendly message', () => {
    const err = new ApiError('본인확인 시도 횟수를 초과했습니다.', 410)
    expect(mapPublicSignHttpError(err)).toContain('초과')
  })

  it('maps verify fail', () => {
    const err = new ApiError('생년월일이 일치하지 않습니다.', 401)
    expect(mapPublicSignHttpError(err)).toBe('생년월일이 일치하지 않습니다.')
  })
})