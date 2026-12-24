// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import GovernmentJoinPage from './GovernmentJoinPage'

vi.mock('../../auth/pages/RegisterPage', () => ({
  RegisterPage: ({ initialAgencyCode }: { initialAgencyCode?: string }) => <span>{initialAgencyCode}</span>,
}))

it('passes only the current route code without writing it to storage during render', () => {
  const write = vi.spyOn(Storage.prototype, 'setItem')
  const render = (path: string) => renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/government/join/:agencyCode?" element={<GovernmentJoinPage />} /></Routes>
    </MemoryRouter>,
  )
  try {
    expect(render('/government/join/DEMO')).toContain('DEMO')
    expect(render('/government/join')).not.toContain('DEMO')
    expect(write).not.toHaveBeenCalled()
  } finally {
    write.mockRestore()
  }
})
