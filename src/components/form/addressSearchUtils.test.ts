import { describe, expect, it } from 'vitest'

import { formatAddressForSave } from './addressSearchUtils'

describe('formatAddressForSave', () => {
  it('우편번호 + 기본 + 상세 모두 있으면 단일 공백으로 합쳐진다', () => {
    const out = formatAddressForSave({
      zonecode: '06236',
      baseAddress: '서울특별시 강남구 테헤란로 123',
      detailAddress: '101동 1234호',
    })
    expect(out).toBe('(06236) 서울특별시 강남구 테헤란로 123 101동 1234호')
  })

  it('우편번호만 빠지면 괄호 블록이 생략된다', () => {
    const out = formatAddressForSave({
      zonecode: '',
      baseAddress: '서울특별시 강남구 테헤란로 123',
      detailAddress: '101동',
    })
    expect(out).toBe('서울특별시 강남구 테헤란로 123 101동')
  })

  it('상세주소가 없으면 끝에 공백이 남지 않는다', () => {
    const out = formatAddressForSave({
      zonecode: '06236',
      baseAddress: '서울특별시 강남구 테헤란로 123',
      detailAddress: '',
    })
    expect(out).toBe('(06236) 서울특별시 강남구 테헤란로 123')
  })

  it('전부 공백만 있으면 빈 문자열을 반환한다', () => {
    const out = formatAddressForSave({
      zonecode: '   ',
      baseAddress: '  ',
      detailAddress: '',
    })
    expect(out).toBe('')
  })

  it('각 조각의 앞뒤 공백은 trim 된다', () => {
    const out = formatAddressForSave({
      zonecode: '  06236 ',
      baseAddress: '  서울특별시 강남구 테헤란로 123 ',
      detailAddress: ' 101동  ',
    })
    expect(out).toBe('(06236) 서울특별시 강남구 테헤란로 123 101동')
  })
})

import { buildBaseAddress } from './addressSearchUtils'

describe('buildBaseAddress (도로명 우선)', () => {
  it('지번(J)으로 선택해도 도로명주소를 쓴다', () => {
    expect(
      buildBaseAddress({ roadAddress: '서울 중구 세종대로 110', jibunAddress: '서울 중구 태평로1가 31' }),
    ).toBe('서울 중구 세종대로 110')
  })
  it('도로명(R) 선택은 기존대로 + 건물명', () => {
    expect(
      buildBaseAddress({ roadAddress: '서울 강남구 테헤란로 1', jibunAddress: '서울 강남구 역삼동 1', buildingName: '타워' }),
    ).toBe('서울 강남구 테헤란로 1 (타워)')
  })
  it('도로명이 없을 때만 지번주소', () => {
    expect(buildBaseAddress({ roadAddress: '', jibunAddress: '경기 양평군 강상면 1' })).toBe('경기 양평군 강상면 1')
    expect(buildBaseAddress({ roadAddress: '  ', jibunAddress: '경기 양평군 강상면 1', buildingName: '무시' })).toBe(
      '경기 양평군 강상면 1',
    )
  })
  it('roadAddress 가 비고 autoRoadAddress 가 있으면 그것을 도로명으로 사용', () => {
    expect(buildBaseAddress({ roadAddress: '', autoRoadAddress: '서울 종로구 사직로 1', jibunAddress: '서울 종로구 세종로 1' })).toBe(
      '서울 종로구 사직로 1',
    )
  })
})
