/**
 * 참고자료 선별 — 결정적 점수, 벡터 DB 금지.
 */

/**
 * @param {Date} ms
 * @param {string} ymd
 */
function ymdToMs(ymd) {
  return Date.parse(`${String(ymd).slice(0, 10)}T12:00:00+09:00`)
}

/**
 * @param {{
 *   id: number;
 *   insurer?: string;
 *   product?: string;
 *   topic?: string;
 *   keywords?: string[];
 *   summary?: string;
 *   customerUsableInfo?: string;
 *   normalizedText: string;
 *   status: string;
 *   effectiveFrom?: string | null;
 *   effectiveTo?: string | null;
 *   updatedAt?: string;
 *   createdAt?: string;
 * }} row
 * @param {string} kw
 */
function rowMatchesKeyword(row, kw) {
  const normalize = (v) => String(v ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '')
  const k = normalize(kw)
  const haystacks = [
    String(row.topic ?? ''),
    String(row.product ?? ''),
    String(row.summary ?? ''),
    String(row.customerUsableInfo ?? ''),
    String(row.normalizedText ?? ''),
    ...(Array.isArray(row.keywords) ? row.keywords : []).map(String),
  ]
  return haystacks.some((h) => normalize(h).includes(k))
}

/**
 * @param {typeof row} row
 * @param {string} nowYmd
 */
function isWithinEffectiveWindow(row, nowYmd) {
  const nowMs = ymdToMs(nowYmd)
  if (row.effectiveFrom) {
    const fromMs = ymdToMs(String(row.effectiveFrom).slice(0, 10))
    if (!Number.isNaN(fromMs) && fromMs > nowMs) {
      return false
    }
  }
  if (row.effectiveTo) {
    const endMs = Date.parse(`${String(row.effectiveTo).slice(0, 10)}T23:59:59+09:00`)
    if (!Number.isNaN(endMs) && endMs < nowMs) {
      return false
    }
  }
  return true
}

/**
 * @param {typeof row} row
 * @param {number | null} periodDays
 * @param {string} nowYmd
 */
function isWithinReferencePeriod(row, periodDays, nowYmd) {
  if (periodDays == null) {
    return true
  }
  const refIso = row.updatedAt ?? row.createdAt
  if (!refIso) {
    return false
  }
  const updated = Date.parse(refIso)
  if (Number.isNaN(updated)) {
    return false
  }
  const nowMs = ymdToMs(nowYmd)
  const days = (nowMs - updated) / (24 * 60 * 60 * 1000)
  return days <= periodDays
}

function insurerProductKey(row) {
  return `${String(row.insurer ?? '').trim().toLowerCase()}::${String(row.product ?? '').trim().toLowerCase()}::${String(row.topic ?? '').trim().toLowerCase()}`
}

function pickNewerMaterial(a, b) {
  const aFrom = a.effectiveFrom ? Date.parse(String(a.effectiveFrom).slice(0, 10)) : 0
  const bFrom = b.effectiveFrom ? Date.parse(String(b.effectiveFrom).slice(0, 10)) : 0
  if (aFrom !== bFrom) {
    return aFrom > bFrom ? a : b
  }
  const aUp = a.updatedAt ? Date.parse(a.updatedAt) : 0
  const bUp = b.updatedAt ? Date.parse(b.updatedAt) : 0
  if (aUp !== bUp) {
    return aUp > bUp ? a : b
  }
  return Number(a.id) >= Number(b.id) ? a : b
}

/**
 * @param {Array<{
 *   id: number;
 *   insurer?: string;
 *   product?: string;
 *   topic?: string;
 *   keywords?: string[];
 *   summary?: string;
 *   customerUsableInfo?: string;
 *   normalizedText: string;
 *   status: string;
 *   effectiveFrom?: string | null;
 *   effectiveTo?: string | null;
 *   updatedAt?: string;
 *   createdAt?: string;
 * }>} rows
 * @param {{
 *   keywords?: string[];
 *   periodDays?: number | null;
 *   nowYmd: string;
 *   limit?: number;
 * }} options
 */
export function selectReferenceMaterialsForGeneration(rows, options) {
  const keywords = [...new Set([...(options.keywords ?? []), ...String(options.extraInstructions ?? '').split(/[\s,，;；.。]+/).filter((k) => k.length >= 2)].map((k) => String(k).trim().toLowerCase()).filter(Boolean))]
  const limit = Math.min(Number(options.limit ?? 5) || 5, 8)

  const scored = []
  for (const row of rows ?? []) {
    if (String(row.status) !== 'available') {
      continue
    }
    if (!isWithinEffectiveWindow(row, options.nowYmd)) {
      continue
    }
    if (!isWithinReferencePeriod(row, options.periodDays ?? null, options.nowYmd)) {
      continue
    }

    let score = 0
    for (const kw of keywords) {
      if (rowMatchesKeyword(row, kw)) {
        score += 3
      }
    }
    if (score <= 0 && keywords.length > 0) {
      continue
    }
    scored.push({ row, score })
  }

  scored.sort((a, b) => b.score - a.score || Number(b.row.id) - Number(a.row.id))

  /** @type {Map<string, typeof row>} */
  const byInsurerProduct = new Map()
  for (const { row } of scored) {
    const key = insurerProductKey(row)
    const prev = byInsurerProduct.get(key)
    if (!prev) {
      byInsurerProduct.set(key, row)
      continue
    }
    byInsurerProduct.set(key, pickNewerMaterial(prev, row))
  }

  const deduped = [...byInsurerProduct.values()]
  // Preserve relevance order established by scored.sort above.
  return deduped.slice(0, limit)
}