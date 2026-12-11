import { apiRequest } from '../../../lib/apiClient'
import type { SmsCustomerContractScope } from '../types/smsBulkRecipient.types'
import type { SmsScheduledRunHistoryItem, SmsScheduleType } from '../types/smsScheduled.types'

function requireSmsToken(token: string | null): string {
  if (!token?.trim()) {
    throw new Error('로그인이 필요합니다.')
  }
  return token.trim()
}

export type SmsScheduledMessageDto = {
  id: number
  name: string
  description: string
  recipientGroupId: number
  contractStatus?: SmsCustomerContractScope
  messageBody: string
  messageType: 'info' | 'ad'
  scheduleType: SmsScheduleType
  sendDate: string | null
  startDate?: string | null
  endDate?: string | null
  sendTime: string
  timezone: string
  weekdays: number[]
  monthDay: number | null
  templateId: number | null
  nextRunAt: string | null
  status: 'active' | 'paused' | 'processing' | 'completed' | 'failed' | 'deleted'
  lastRunAt: string | null
  runCount: number
  lastCampaignId: number | null
  lastErrorCode: string | null
  lastErrorMessage: string | null
  createdAt: string
  updatedAt: string
}

export type CreateSmsScheduledMessageInput = {
  name: string
  description?: string
  recipientGroupId: string | number
  contractStatus?: SmsCustomerContractScope
  messageBody: string
  messageType: 'info' | 'ad'
  scheduleType: SmsScheduleType
  sendDate?: string
  startDate?: string | null
  endDate?: string | null
  sendTime: string
  timezone?: string
  weekdays?: number[]
  monthDay?: number
  templateId?: string | number
  enabled?: boolean
}

export async function fetchSmsScheduledMessages(token: string | null): Promise<SmsScheduledMessageDto[]> {
  const raw = await apiRequest<SmsScheduledMessageDto[]>('/api/sms/scheduled', {
    token: requireSmsToken(token),
  })
  return Array.isArray(raw) ? raw : []
}

export async function createSmsScheduledMessage(
  token: string | null,
  input: CreateSmsScheduledMessageInput,
  existingId?: string,
): Promise<SmsScheduledMessageDto> {
  const path = existingId ? `/api/sms/scheduled/${Number(existingId)}` : '/api/sms/scheduled'
  return apiRequest<SmsScheduledMessageDto>(path, {
    token: requireSmsToken(token),
    method: existingId ? 'PATCH' : 'POST',
    body: JSON.stringify({
      name: input.name,
      description: input.description ?? '',
      recipientGroupId: Number(input.recipientGroupId),
      contractStatus: input.contractStatus,
      messageBody: input.messageBody,
      messageType: input.messageType,
      scheduleType: input.scheduleType,
      sendDate: input.sendDate,
      startDate: input.startDate,
      endDate: input.endDate,
      sendTime: input.sendTime,
      timezone: input.timezone ?? 'Asia/Seoul',
      weekdays: input.weekdays,
      monthDay: input.monthDay,
      templateId: input.templateId != null && String(input.templateId).trim() ? Number(input.templateId) : null,
      enabled: input.enabled !== false,
    }),
  })
}

export async function deleteSmsScheduledMessage(token: string | null, id: string | number): Promise<void> {
  await apiRequest(`/api/sms/scheduled/${Number(id)}`, {
    token: requireSmsToken(token),
    method: 'DELETE',
  })
}


export async function fetchSmsScheduledRuns(token: string | null, id: string): Promise<SmsScheduledRunHistoryItem[]> {
  const rows = await apiRequest<Array<{
    id: string
    scheduledAt: string
    status: SmsScheduledRunHistoryItem['status']
    totalCount: number
    sentCount: number
    failedCount: number
    skippedCount: number
  }>>(`/api/sms/scheduled/${Number(id)}/runs`, { token: requireSmsToken(token) })
  return rows.map((row) => ({
    id: row.id,
    ranAt: row.scheduledAt,
    targetCount: row.totalCount,
    successCount: row.sentCount,
    failCount: row.failedCount,
    skippedCount: row.skippedCount,
    status: row.status,
  }))
}
