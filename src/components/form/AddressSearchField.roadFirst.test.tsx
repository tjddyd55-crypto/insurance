/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DaumPostcodeData, DaumPostcodeOptions } from '../../lib/kakaoPostcode/loadKakaoPostcode'
import type { AddressSearchValue } from './addressSearchUtils'

let lastOptions: DaumPostcodeOptions | null = null

vi.mock('../../lib/kakaoPostcode/loadKakaoPostcode', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/kakaoPostcode/loadKakaoPostcode')>()
  return {
    ...actual,
    loadKakaoPostcode: () =>
      Promise.resolve(
        class {
          constructor(options: DaumPostcodeOptions) {
            lastOptions = options
          }
          open() {}
          embed() {}
        },
      ),
  }
})

import AddressSearchField from './AddressSearchField'

const g = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
g.IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
  lastOptions = null
})

async function pick(data: Partial<DaumPostcodeData>, detail = '101호'): Promise<AddressSearchValue> {
  let latest: AddressSearchValue | null = null
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => {
    root!.render(
      <AddressSearchField
        value={{ zonecode: '', baseAddress: '', detailAddress: detail }}
        onChange={(next) => {
          latest = next
        }}
      />,
    )
  })
  const btn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('주소 검색'))!
  await act(async () => {
    btn.click()
  })
  await act(async () => {
    await Promise.resolve()
  })
  expect(lastOptions).toBeTruthy()
  await act(async () => {
    lastOptions!.oncomplete({
      zonecode: '04524',
      address: '',
      roadAddress: '',
      jibunAddress: '',
      addressType: 'J',
      ...data,
    } as DaumPostcodeData)
  })
  return latest!
}

describe('AddressSearchField — 선택 시 도로명 우선', () => {
  it('지번(J)으로 선택해도 기본주소에 도로명주소가 들어가고 상세주소는 유지', async () => {
    const next = await pick({
      addressType: 'J',
      roadAddress: '서울 중구 세종대로 110',
      jibunAddress: '서울 중구 태평로1가 31',
      sido: '서울',
      sigungu: '중구',
    })
    expect(next.baseAddress).toBe('서울 중구 세종대로 110')
    expect(next.detailAddress).toBe('101호')
    expect(next.zonecode).toBe('04524')
  })

  it('도로명 주소가 없을 때만 지번주소', async () => {
    const next = await pick({ addressType: 'J', roadAddress: '', jibunAddress: '경기 양평군 강상면 1' })
    expect(next.baseAddress).toBe('경기 양평군 강상면 1')
  })
})
