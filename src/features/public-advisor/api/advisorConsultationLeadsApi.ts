import { apiRequest } from '../../../lib/apiClient'

/** 화면·쓰기용 정규 상태. */
export type AdvisorConsultationLeadStatus = 'new' | 'checked'

export type AdvisorConsultationLeadListFilter = 'all' | 'new' | 'checked'

export type AdvisorConsultationLeadCounts = {
  all: number
  new: number
  checked: number
}

export type AdvisorConsultationLead = {
  id: string
  advisorUserId: string
  visitorName: string
  phoneNormalized: string
  phoneDisplay: string
  message: string
  contactChannel: 'phone' | 'sms' | 'kakao' | string
  privacyConsent: boolean
  privacyConsentAt: string | null
  privacyPolicyVersion: string
  status: AdvisorConsultationLeadStatus
  checkedAt: string | null
  completedAt: string | null
  createdAt: string | null
  updatedAt: string | null
}

export function normalizeConsultationLeadStatus(status: string | null | undefined): AdvisorConsultationLeadStatus {
  const s = String(status ?? '').trim().toLowerCase()
  if (s === 'checked' || s === 'completed') return 'checked'
  return 'new'
}

function normalizeLead(item: AdvisorConsultationLead): AdvisorConsultationLead {
  return { ...item, status: normalizeConsultationLeadStatus(item.status) }
}

export async function fetchAdvisorConsultationLeads(token: string, filter: AdvisorConsultationLeadListFilter = 'all') {
  const query = filter === 'all' ? '' : `?status=${encodeURIComponent(filter)}`
  const res = await apiRequest<{
    items: AdvisorConsultationLead[]
    newCount: number
    counts?: AdvisorConsultationLeadCounts
  }>(`/api/me/advisor-consultation-leads${query}`, { token })
  return {
    ...res,
    items: res.items.map(normalizeLead),
    counts: res.counts ?? {
      all: res.items.length,
      new: res.newCount ?? 0,
      checked: 0,
    },
  }
}

export async function fetchAdvisorConsultationLead(token: string, id: string) {
  const res = await apiRequest<{ item: AdvisorConsultationLead }>(
    `/api/me/advisor-consultation-leads/${encodeURIComponent(id)}`,
    { token },
  )
  return { item: normalizeLead(res.item) }
}

export async function patchAdvisorConsultationLead(
  token: string,
  id: string,
  body: { status: AdvisorConsultationLeadStatus | 'completed' },
) {
  const res = await apiRequest<{ item: AdvisorConsultationLead }>(
    `/api/me/advisor-consultation-leads/${encodeURIComponent(id)}`,
    { method: 'PATCH', token, body: JSON.stringify(body) },
  )
  return { item: normalizeLead(res.item) }
}

export async function deleteAdvisorConsultationLead(token: string, id: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/me/advisor-consultation-leads/${encodeURIComponent(id)}`,
    { method: 'DELETE', token },
  )
}

export function consultationLeadStatusLabel(status: AdvisorConsultationLeadStatus | string): string {
  switch (normalizeConsultationLeadStatus(status)) {
    case 'new':
      return '미확인'
    case 'checked':
      return '확인'
    default:
      return String(status)
  }
}

export function consultationLeadStatusBadgeModifier(status: AdvisorConsultationLeadStatus | string): string {
  return normalizeConsultationLeadStatus(status) === 'new' ? 'new' : 'checked'
}

export function consultationChannelLabel(channel: string): string {
  switch (channel) {
    case 'phone':
      return '전화'
    case 'sms':
      return '문자'
    case 'kakao':
      return '카카오톡'
    default:
      return channel
  }
}