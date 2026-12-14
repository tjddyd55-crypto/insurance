import { apiRequest } from '../../../lib/apiClient'
import type { SmsBulkSearchCustomer, SmsRecipientGroupSummary } from '../types/smsBulkRecipient.types'

/** C1 서버 확장 필드 (UI C3에서 사용). */
export type SmsRecipientGroupApiRow = SmsRecipientGroupSummary & {
  groupType?: 'MANUAL' | 'AI'
  conditionsSaved?: boolean
  legacyStaticMembers?: boolean
  sourceText?: string | null
  appliedConditions?: string[] | null
  membersRefreshedAt?: string | null
}

function requireSmsToken(token: string | null): string {
  if (!token?.trim()) {
    throw new Error('로그인이 필요합니다.')
  }
  return token.trim()
}

export async function fetchSmsRecipientGroups(
  token: string | null,
  options?: { type?: 'manual' | 'ai' },
): Promise<SmsRecipientGroupApiRow[]> {
  const qs = options?.type ? `?type=${encodeURIComponent(options.type)}` : ''
  const raw = await apiRequest<SmsRecipientGroupApiRow[]>(`/api/sms/recipient-groups${qs}`, {
    token: requireSmsToken(token),
  })
  return Array.isArray(raw) ? raw : []
}

export async function createSmsRecipientGroup(
  token: string | null,
  input: { name: string; description?: string; customerIds: number[] },
): Promise<SmsRecipientGroupSummary> {
  return apiRequest<SmsRecipientGroupSummary>('/api/sms/recipient-groups', {
    token: requireSmsToken(token),
    method: 'POST',
    body: JSON.stringify({
      name: input.name,
      description: input.description ?? '',
      customerIds: input.customerIds,
    }),
  })
}

export async function updateSmsRecipientGroup(
  token: string | null,
  groupId: number,
  input: { name?: string; description?: string; customerIds?: number[] },
): Promise<SmsRecipientGroupSummary> {
  return apiRequest<SmsRecipientGroupSummary>(`/api/sms/recipient-groups/${groupId}`, {
    token: requireSmsToken(token),
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export async function deleteSmsRecipientGroup(token: string | null, groupId: number): Promise<void> {
  await apiRequest(`/api/sms/recipient-groups/${groupId}`, {
    token: requireSmsToken(token),
    method: 'DELETE',
  })
}

export async function fetchSmsRecipientGroupMembers(
  token: string | null,
  groupId: number,
): Promise<{
  customerIds: number[]
  customers: SmsBulkSearchCustomer[]
  legacyStaticMembers?: boolean
}> {
  const raw = await apiRequest<{
    customerIds: number[]
    customers: SmsBulkSearchCustomer[]
    legacyStaticMembers?: boolean
  }>(
    `/api/sms/recipient-groups/${groupId}/members`,
    { token: requireSmsToken(token) },
  )
  return {
    customerIds: Array.isArray(raw?.customerIds) ? raw.customerIds : [],
    customers: Array.isArray(raw?.customers) ? raw.customers : [],
  }
}
