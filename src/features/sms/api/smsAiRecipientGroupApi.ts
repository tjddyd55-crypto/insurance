import type { SmsCustomerContractScope } from '../types/smsBulkRecipient.types'
import { apiRequest } from '../../../lib/apiClient'
import type { SmsBulkSearchCustomer } from '../types/smsBulkRecipient.types'

function requireSmsToken(token: string | null): string {
  if (!token?.trim()) {
    throw new Error('로그인이 필요합니다.')
  }
  return token.trim()
}

export type SmsAiGroupMedicalClassificationCounts = {
  notRecorded: number
  needsReview: number
  recordedExcluded: number
}

export type SmsAiGroupPreviewResult = {
  empty: boolean
  appliedConditions: string[]
  totalCount: number
  listedCount?: number
  sendableCount: number
  restrictedCount: number
  suggestedGroupName: string
  customers: SmsBulkSearchCustomer[]
  previewToken: string | null
  capped?: boolean
  cappedMessage?: string | null
  semanticMatchCount?: number
  medicalClassificationCounts?: SmsAiGroupMedicalClassificationCounts | null
  needsReviewCount?: number
  needsReviewCustomers?: SmsBulkSearchCustomer[]
}

export async function previewSmsAiRecipientGroup(
  token: string | null,
  text: string,
  contractStatus?: SmsCustomerContractScope,
): Promise<SmsAiGroupPreviewResult> {
  return apiRequest<SmsAiGroupPreviewResult>('/api/sms/recipient-groups/ai/preview', {
    token: requireSmsToken(token),
    method: 'POST',
    body: JSON.stringify({ text, contractStatus }),
  })
}

export async function createSmsAiRecipientGroup(
  token: string | null,
  input: {
    name: string
    description?: string
    customerIds: number[]
    previewToken: string
    idempotencyKey: string
  },
): Promise<{ idempotent: boolean; groupId?: number; group?: { id: number; name: string } }> {
  return apiRequest('/api/sms/recipient-groups/ai/create', {
    token: requireSmsToken(token),
    method: 'POST',
    body: JSON.stringify(input),
  })
}