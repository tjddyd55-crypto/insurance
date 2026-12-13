const draftStatuses = ['draft', 'signature_pending', 'ready']
const editableRequestStatuses = [...draftStatuses, 'generated', 'downloaded']

export function isClaimRequestEditable(request) {
  return editableRequestStatuses.includes(request?.status) && request.faxStatus !== 'sent'
}

export function isClaimCaseEditable(claim) {
  return [...draftStatuses, 'generated'].includes(claim?.status) &&
    (claim.requests ?? []).every(isClaimRequestEditable)
}

const requestStatusesSql = editableRequestStatuses.map(status => `'${status}'`).join(', ')

export const editableRequestSql = `r.status IN (${requestStatusesSql}) AND r.fax_status IS DISTINCT FROM 'sent'`

export const editableCaseSql = `k.status IN ('draft', 'signature_pending', 'ready', 'generated')
  AND NOT EXISTS (
    SELECT 1 FROM insurance_claim_requests locked
    WHERE locked.case_id = k.id AND locked.ga_id = k.ga_id AND locked.deleted_at IS NULL
      AND (locked.status NOT IN (${requestStatusesSql}) OR locked.fax_status = 'sent')
  )`
