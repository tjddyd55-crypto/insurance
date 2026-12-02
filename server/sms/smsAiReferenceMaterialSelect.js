/**
 * 참고자료 선별 — 결정적 점수, 벡터 DB 금지.
 */

/**
 * @param {Array<{
 *   id: number;
 *   insurer?: string;
 *   product?: string;
 *   topic?: string;
 *   normalizedText: string;
 *   status: string;
 *   effectiveTo?: string | null;
 *   updatedAt?: string;
 * }>} rows
 * @param {{
 *   keywords?: string[];
 *   periodDays?: number | null;
 *   nowYmd: string;
 *   limit?: number;
 * }} options
 */
export function selectReferenceMaterialsForGeneration(rows, options) {
  const keywords = (options.keywords ?? []).map((k) => String(k).trim().toLowerCase()).filter(Boolean)
  const limit = Math.min(Number(options.limit ?? 5) || 5, 8)
  const nowMs = Date.parse(`${options.nowYmd}T12:00:00+09:00`)

  const scored = []
  for (const row of rows ?? []) {
    if (String(row.status) !== 'available') {
      continue
    }
    if (row.effectiveTo) {
      const endMs = Date.parse(`${String(row.effectiveTo).slice(0, 10)}T23:59:59+09:00`)
      if (!Number.isNaN(endMs) && endMs < nowMs) {
        continue
      }
    }
    const text = String(row.normalizedText ?? '').toLowerCase()
    let score = 0
    for (const kw of keywords) {
      if (text.includes(kw)) {
        score += 3
      }
      if (String(row.topic ?? '').toLowerCase().includes(kw)) {
        score += 2
      }
    }
    if (score <= 0 && keywords.length > 0) {
      continue
    }
    if (options.periodDays != null && row.updatedAt) {
      const updated = Date.parse(row.updatedAt)
      if (!Number.isNaN(updated)) {
        const days = (nowMs - updated) / (24 * 60 * 60 * 1000)
        if (days <= options.periodDays) {
          score += 1
        }
      }
    }
    scored.push({ row, score })
  }

  scored.sort((a, b) => b.score - a.score || Number(b.row.id) - Number(a.row.id))
  return scored.slice(0, limit).map((s) => s.row)
}