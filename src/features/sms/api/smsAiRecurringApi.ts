import { apiRequest } from '../../../lib/apiClient'
import type {
  AiRecurringOccurrenceHistory,
  AiRecurringPreview,
  AiRecurringRule,
  AiReferenceMaterial,
} from '../types/smsAiRecurringTypes'

export async function fetchAiRecurringRules(token: string): Promise<AiRecurringRule[]> {
  return apiRequest<AiRecurringRule[]>('/api/sms/ai-recurring-rules', { token })
}

export async function createAiRecurringRule(token: string, body: Record<string, unknown>): Promise<AiRecurringRule> {
  return apiRequest<AiRecurringRule>('/api/sms/ai-recurring-rules', { method: 'POST', token, body: JSON.stringify(body) })
}

export async function updateAiRecurringRule(
  token: string,
  id: number,
  body: Record<string, unknown>,
): Promise<AiRecurringRule> {
  return apiRequest<AiRecurringRule>(`/api/sms/ai-recurring-rules/${id}`, {
    method: 'PATCH',
    token,
    body: JSON.stringify(body),
  })
}

export async function deleteAiRecurringRule(token: string, id: number): Promise<{ id: number; deleted: boolean }> {
  return apiRequest(`/api/sms/ai-recurring-rules/${id}`, { method: 'DELETE', token })
}

export async function previewAiRecurringRule(
  token: string,
  id: number,
  input?: {
    baseDate?: string
    regenerate?: boolean
    draftConfig?: import('../types/smsAiRecurringTypes').AiRecurringConfig
    messageBody?: string
    pinNextOccurrenceBody?: boolean
  },
): Promise<AiRecurringPreview> {
  return apiRequest<AiRecurringPreview>(`/api/sms/ai-recurring-rules/${id}/preview`, {
    method: 'POST',
    token,
    body: JSON.stringify(input ?? {}),
  })
}

export async function fetchAiReferenceMaterials(
  token: string,
  query?: { status?: string; search?: string },
): Promise<AiReferenceMaterial[]> {
  const params = new URLSearchParams()
  if (query?.status) params.set('status', query.status)
  if (query?.search) params.set('search', query.search)
  const qs = params.toString()
  return apiRequest<AiReferenceMaterial[]>(`/api/sms/ai-reference-materials${qs ? `?${qs}` : ''}`, { token })
}

export async function fetchAiRecurringOccurrences(
  token: string,
  ruleId: number,
): Promise<AiRecurringOccurrenceHistory[]> {
  return apiRequest<AiRecurringOccurrenceHistory[]>(`/api/sms/ai-recurring-rules/${ruleId}/occurrences`, {
    token,
  })
}

export async function approveAiRecurringOccurrence(
  token: string,
  occurrenceId: number,
  input: { messageBody: string; realSend?: boolean },
): Promise<Record<string, unknown>> {
  return apiRequest(`/api/sms/ai-recurring-occurrences/${occurrenceId}/approve-send`, {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  })
}

export async function ingestAiReferencePaste(
  token: string,
  pasteText: string,
): Promise<{ summary: Record<string, number>; aiCalls: number }> {
  return apiRequest(`/api/sms/ai-reference-materials/ingest`, {
    method: 'POST',
    token,
    body: JSON.stringify({ pasteText }),
  })
}

export async function patchAiReferenceMaterialStatus(
  token: string,
  id: number,
  status: string,
): Promise<{ id: number; status: string }> {
  return apiRequest(`/api/sms/ai-reference-materials/${id}/status`, {
    method: 'PATCH',
    token,
    body: JSON.stringify({ status }),
  })
}

export async function patchAiReferenceMaterial(
  token: string,
  id: number,
  body: {
    insurer?: string
    product?: string
    topic?: string
    category?: string | null
    keywords?: string[]
    summary?: string
    customerUsableInfo?: string
    effectiveFrom?: string | null
    effectiveTo?: string | null
  },
): Promise<AiReferenceMaterial> {
  return apiRequest<AiReferenceMaterial>(`/api/sms/ai-reference-materials/${id}`, {
    method: 'PATCH',
    token,
    body: JSON.stringify(body),
  })
}

export async function deleteAiReferenceMaterial(
  token: string,
  id: number,
): Promise<{ id: number; deleted: boolean }> {
  return apiRequest(`/api/sms/ai-reference-materials/${id}`, { method: 'DELETE', token })
}