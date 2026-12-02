/**
 * 결정적 n-gram Jaccard 유사도 (반복 문자 방지).
 */

export function normalizeSmsTextForSimilarity(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/\{[^}]+\}/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function buildCharacterNgrams(text, n = 3) {
  const grams = new Set()
  const compact = text.replace(/\s/g, '')
  if (compact.length < n) {
    if (compact) {
      grams.add(compact)
    }
    return grams
  }
  for (let i = 0; i <= compact.length - n; i += 1) {
    grams.add(compact.slice(i, i + n))
  }
  return grams
}

export function jaccardSimilarity(a, b, n = 3) {
  const na = normalizeSmsTextForSimilarity(a)
  const nb = normalizeSmsTextForSimilarity(b)
  if (!na || !nb) {
    return 0
  }
  if (na === nb) {
    return 1
  }
  const ga = buildCharacterNgrams(na, n)
  const gb = buildCharacterNgrams(nb, n)
  if (!ga.size || !gb.size) {
    return 0
  }
  let inter = 0
  for (const g of ga) {
    if (gb.has(g)) {
      inter += 1
    }
  }
  const union = ga.size + gb.size - inter
  return union > 0 ? inter / union : 0
}

/**
 * @param {string} candidate
 * @param {string[]} recentBodies
 * @param {number} threshold
 */
export function isTooSimilarToRecent(candidate, recentBodies, threshold = 0.72) {
  for (const prior of recentBodies ?? []) {
    if (jaccardSimilarity(candidate, prior) >= threshold) {
      return true
    }
  }
  return false
}