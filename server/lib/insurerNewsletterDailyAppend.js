import { sqlFeedChannelExtraGuards } from './newsletterFeedChannelSql.js'

// A single transaction serializes all create requests for this GA/company.
// Use database time after lock acquisition and Seoul calendar dates, not client time.
export async function lockAndFindTodaysInsurerNewsletter(client, gaId, companyId) {
  await client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [gaId, companyId])
  const result = await client.query(`
    SELECT n.* FROM insurance_company_newsletters n
    WHERE n.ga_id = $1 AND n.company_id = $2
      AND n.deleted_at IS NULL AND n.status = 'PUBLISHED'
      AND COALESCE(NULLIF(TRIM(n.payload->>'newsChannel'), ''), 'INSURER') = 'INSURER'
      ${sqlFeedChannelExtraGuards('INSURER','n')}
      AND COALESCE(n.payload->>'customerVisible', 'false') <> 'true'
      AND COALESCE(n.payload->>'insurerSlug', '') <> 'customer-news'
      AND UPPER(COALESCE(n.payload->>'insurerCode', '')) <> 'CUSTOMER_NEWS'
      AND (n.created_at AT TIME ZONE 'Asia/Seoul')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date
    ORDER BY n.created_at ASC, n.id ASC LIMIT 1 FOR UPDATE
  `, [gaId, companyId])
  return result.rows[0] ?? null
}

export async function planInsurerNewsletterAppend(client, newsletterId, incoming) {
  const { rows } = await client.query(
    'SELECT object_key, sort_order FROM insurance_company_newsletter_attachments WHERE newsletter_id = $1 ORDER BY sort_order',
    [newsletterId],
  )
  const seen = new Set(rows.map(row => String(row.object_key ?? '').trim()).filter(Boolean))
  const startOrder = rows.reduce((max,row) => Math.max(max, Number(row.sort_order) || 0), -1) + 1
  const attachments = incoming.filter(row => {
    const key = String(row.objectKey ?? '').trim()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  return { startOrder, attachments }
}

export function mergeDailyNewsletterBody(existing, incoming) {
  const oldText = String(existing ?? '')
  const nextText = String(incoming ?? '').trim()
  if (!nextText || oldText.trim() === nextText) return oldText
  return oldText.trim() ? oldText + '\n\n' + nextText : nextText
}
