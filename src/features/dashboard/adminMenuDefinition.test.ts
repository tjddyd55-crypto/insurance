import { expect, it } from 'vitest'
import { buildGaTenantAdminMenuEntries } from './gaTenantMenu'

it('keeps claim template controls out of regular user admin entries', () => {
  const paths = (role: string) => buildGaTenantAdminMenuEntries(role).flatMap(item => item.type === 'link' ? [item.path] : [])
  expect(paths('USER')).not.toContain('/admin/claim/insurance-companies')
  expect(paths('SUPER_ADMIN')).toContain('/admin/claim/insurance-companies')
})
