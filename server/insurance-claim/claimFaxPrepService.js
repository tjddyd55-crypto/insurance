import { getInsuranceCompanyById } from './repository/insuranceClaimCompanyRepo.js'

const FAX_GUIDANCE =
  '보험회사 고객센터에 전화하여 보험금 청구용 팩스번호를 안내받아 주세요.'

function normalizeCompanyName(name) {
  return String(name ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/\(주\)|㈜/g, '')
}

/**
 * @param {import('pg').Pool} pool
 * @param {number} gaId
 * @param {string} userId
 * @param {object} request
 */
export async function buildClaimFaxPrepPayload(pool, gaId, userId, request) {
  const company = await getInsuranceCompanyById(pool, request.insuranceCompanyId)
  const adminFax = String(company?.faxNumber ?? '').trim() || null

  let faxNumber = request.faxNumber ?? null
  let faxNumberSource = request.faxNumberSource ?? null
  if (!faxNumber && adminFax) {
    faxNumber = adminFax
    faxNumberSource = 'admin'
  }

  /** @type {Array<{ label: string, phone: string }>} */
  const contactPhones = []
  const normName = normalizeCompanyName(company?.companyName ?? request.insuranceCompanyName)

  if (normName) {
    const general = await pool.query(
      `
      SELECT g.phone
      FROM insurance_general_request g
      INNER JOIN insurance_company_master m ON m.id = g.company_id
      WHERE regexp_replace(replace(replace(m.company_name, '(주)', ''), '㈜', ''), '\\s', '', 'g') = $1
      LIMIT 1
      `,
      [normName],
    )
    const phone = String(general.rows[0]?.phone ?? '').trim()
    if (phone) {
      contactPhones.push({ label: '보험금 청구 안내', phone })
    }
  }

  const contacts = await pool.query(
    `
    SELECT manager_name, position, phone1, phone2, phone3
    FROM insurance_contacts
    WHERE ga_id = $1
      AND (
        user_id = $2
        OR (user_id IS NULL AND ga_id = $1)
      )
      AND (
        COALESCE(manager_name, '') || COALESCE(position, '')
      ) ~* '(고객센터|콜센터|청구)'
    ORDER BY id ASC
    LIMIT 20
    `,
    [gaId, userId],
  )
  for (const row of contacts.rows) {
    const label = [row.manager_name, row.position].filter(Boolean).join(' ') || '고객센터'
    for (const ph of [row.phone1, row.phone2, row.phone3]) {
      const phone = String(ph ?? '').trim()
      if (phone) {
        contactPhones.push({ label, phone })
      }
    }
  }

  return {
    adminFaxNumber: adminFax,
    source: adminFax ? 'admin' : faxNumberSource,
    faxNumber: faxNumber ?? null,
    confirmedAt: request.faxConfirmedAt ?? null,
    faxStatus: request.faxStatus ?? 'not_ready',
    guidance: adminFax ? null : FAX_GUIDANCE,
    contactPhones,
  }
}