import { FormButton } from '../../../../components/form'
// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useWorkDashboardState } from './useWorkDashboardState'

const mock = vi.hoisted(() => ({ ga: 1, read: vi.fn() }))
vi.mock('../../../auth/AuthProvider', () => ({
  useAuth: () => ({ token: 'test', user: { id: 'same', gaId: mock.ga, role: 'USER' } }),
}))
vi.mock('../../../insurance-billing/hooks/useInsuranceBillingSummary', () => ({
  useInsuranceBillingSummary: () => ({ summary: null }),
}))
vi.mock('../api/workDashboardApi', () => ({ fetchWorkDashboardSummary: mock.read }))

it('hides old GA data immediately and rejects out-of-order dashboard responses', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const pending: Array<(data: { userDisplayName: string }) => void> = []
  mock.read.mockImplementation(() => new Promise(resolve => pending.push(resolve)))
  function Probe() {
    const { summary, reload } = useWorkDashboardState()
    return <FormButton onClick={reload}>{summary?.userDisplayName}</FormButton>
  }
  try {
    await act(async () => root.render(<Probe />))
    await act(async () => pending[0]({ userDisplayName: 'first' }))
    expect(host.textContent).toBe('first')
    await act(async () => host.querySelector('button')?.click())
    mock.ga = 2
    await act(async () => root.render(<Probe />))
    expect(host.textContent).toBe('')
    await act(async () => pending[2]({ userDisplayName: 'second' }))
    await act(async () => pending[1]({ userDisplayName: 'old' }))
    expect(host.textContent).toBe('second')
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
