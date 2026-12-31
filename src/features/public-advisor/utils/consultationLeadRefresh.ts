export const CONSULTATION_LEADS_REFRESH_EVENT = 'insurance-consultation-leads-refresh'

export function dispatchConsultationLeadsRefresh() {
  window.dispatchEvent(new CustomEvent(CONSULTATION_LEADS_REFRESH_EVENT))
}