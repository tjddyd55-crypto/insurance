// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ClaimRequestPersonCustomerSearch from './ClaimRequestPersonCustomerSearch'

vi.mock('../../customers/api/customersApi', () => ({
  searchCustomers: vi.fn().mockResolvedValue([]),
}))

vi.mock('../../customers/api/customerExtraApi', () => ({
  listCustomerRelations: vi.fn().mockResolvedValue([]),
}))

vi.mock('../../customers/api/customerRelationGroupsApi', () => ({
  listCustomerRelationGroups: vi.fn().mockResolvedValue([]),
}))

describe('ClaimRequestPersonCustomerSearch', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders claim-person-search root for result list scoping', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <ClaimRequestPersonCustomerSearch token="t" onSelect={vi.fn()} showLinkedLoadButton />,
      )
    })
    expect(container.querySelector('.claim-person-search')).toBeTruthy()
    act(() => root.unmount())
  })
})