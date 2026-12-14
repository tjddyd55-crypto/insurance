// Unknown states fail closed. A completed mock is not an insurer submission.
const unsubmitted = "('draft','signature_pending','ready','generated','downloaded')"
const requestAllowed = alias => `${alias}.status IN ${unsubmitted}
  AND ${alias}.fax_status IN ('not_ready','pending','failed')`
const noDelivery = key => `NOT EXISTS (
  SELECT 1 FROM fax_jobs f WHERE ${key} AND
  (f.completed_at IS NULL OR (f.provider <> 'mock' AND
   (f.status NOT IN ('FAILED','CANCELED') OR f.sent > 0)))
)`

export const deletableLegacySql = `r.case_id IS NULL AND ${requestAllowed('r')}
  AND ${noDelivery('f.ga_id=r.ga_id AND f.request_id=r.id')}`

export const deletableCaseSql = `k.id IS NOT NULL AND k.status IN ${unsubmitted}
  AND ${noDelivery('f.ga_id=k.ga_id AND f.case_id=k.id')}
  AND NOT EXISTS (
    SELECT 1 FROM insurance_claim_requests child
    WHERE child.case_id=k.id AND child.ga_id=k.ga_id AND child.deleted_at IS NULL
      AND (child.customer_id IS DISTINCT FROM k.customer_id OR
           (k.customer_id IS NULL AND child.created_by IS DISTINCT FROM k.created_by) OR
           (${requestAllowed('child')}) IS NOT TRUE)
  )`
