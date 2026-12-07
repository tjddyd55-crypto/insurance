import { getInsuranceCompanyById } from './repository/insuranceClaimCompanyRepo.js'

const FAX_GUIDANCE =
  '보험회사 고객센터에 전화하여 보험금 청구용 팩스번호를 안내받아 주세요.'

function normalizeCompanyName(name) {
  return String(name ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/\(주\)|㈜/g, '')
}

function logLookupFailure(label, err) {
  const code = err && typeof err === 'object' && 'code' in err ? err.code : undefined
  console.error(`[claimFaxPrep] ${label} lookup failed`, { code })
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
    try {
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
    } catch (err) {
      logLookupFailure('general request', err)
    }
  }

  if (normName) {
    try {
      const contacts = await pool.query(
        `
      SELECT manager_name, position, phone_number
      FROM insurance_contacts
      WHERE (
        (ga_id = $1 AND owner_scope = 'GA')
        OR (user_id = $2 AND owner_scope = 'USER')
      )
        AND regexp_replace(replace(replace(company_name, '(주)', ''), '㈜', ''), '\\s', '', 'g') = $3
        AND (
          COALESCE(manager_name, '') || COALESCE(position, '')
        ) ~* '(고객센터|콜센터|청구)'
      ORDER BY id ASC
      LIMIT 20
      `,
        [gaId, userId, normName],
      )
      for (const row of contacts.rows) {
        const label = [row.manager_name, row.position].filter(Boolean).join(' ') || '고객센터'
        const phone = String(row.phone_number ?? '').trim()
        if (phone) {
          contactPhones.push({ label, phone })
        }
      }
    } catch (err) {
      logLookupFailure('contacts', err)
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