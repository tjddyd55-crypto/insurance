import { expect, it, vi } from 'vitest'
import { apiRequest } from '../../../lib/apiClient'
import { assertCustomerDataRecord, listCustomers, searchCustomers } from './customersApi'

vi.mock('../../../lib/apiClient', async importOriginal => ({
  ...await importOriginal<typeof import('../../../lib/apiClient')>(),
  apiRequest: vi.fn(),
}))

it('rejects malformed data without logging the record or search term and preserves valid results', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const invalid = { name: 'synthetic-private', phone: '01000000000' }
  const rows = [invalid, { id: 9, name: 'valid' }]
  try {
    expect(() => assertCustomerDataRecord(invalid.name, { context: invalid.name })).toThrow()
    vi.stubEnv('DEV', false)
    vi.mocked(apiRequest).mockResolvedValueOnce(rows).mockResolvedValueOnce(rows)
    expect((await listCustomers('test')).customers.map(row => row.id)).toEqual([9])
    expect((await searchCustomers('test', invalid.name)).map(row => row.id)).toEqual([9])
    expect(error).toHaveBeenCalled()
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/synthetic-private|01000000000/)
  } finally {
    error.mockRestore()
    vi.unstubAllEnvs()
  }
})
