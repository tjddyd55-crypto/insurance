import { describe, expect, it } from 'vitest'
import { decodeGeneralRequest, encodeGeneralRequest, EMPTY_GENERAL_REQUEST, hasGeneralRequest } from './generalRequestFields'

describe('general insurance request', () => {
  it('round trips optional fields and multiline notes', () => {
    const data = { ...EMPTY_GENERAL_REQUEST, manager: '담당자', phone: '02-1234-5678', fax: '0505-123-4567', email: 'example@example.com', businessHours: '10~17', callHours: '16시까지', faxHours: '09~16', method: '전산\n이메일', notes: '설계의뢰 방법: 첨부\n필수서류' }
    expect(decodeGeneralRequest(encodeGeneralRequest(data))).toEqual(data)
  })
  it('preserves legacy free text and empty data', () => {
    expect(decodeGeneralRequest({ description: '기존 안내', phone: '', fax: '', email: '' }).notes).toBe('기존 안내')
    expect(hasGeneralRequest(decodeGeneralRequest(null))).toBe(false)
    expect(encodeGeneralRequest(EMPTY_GENERAL_REQUEST)).toEqual({ description: '', phone: '', fax: '', email: '' })
  })
})
