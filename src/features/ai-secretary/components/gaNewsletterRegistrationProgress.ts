type Status = 'pending' | 'review' | 'ready' | 'published' | 'uncertain'
export function summarizeNewsletterRegistration(rows: readonly { code: string; status: Status }[]) {
  const published = rows.filter(row => row.status === 'published')
  return { complete: rows.length > 0 && published.length === rows.length, published: published.length, companies: new Set(published.map(row => row.code)).size }
}
