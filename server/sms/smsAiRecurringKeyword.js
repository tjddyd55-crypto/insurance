/**
 * 키워드 순환·조합 (회차 인덱스 기준 결정적).
 */

/**
 * @param {string[]} keywords
 * @param {number} occurrenceIndex 0-based 회차
 * @param {'rotate' | 'combine'} mode
 */
export function selectKeywordsForOccurrence(keywords, occurrenceIndex, mode = 'rotate') {
  const list = (keywords ?? []).map((k) => String(k).trim()).filter(Boolean)
  if (!list.length) {
    return { primary: null, selected: [], mode }
  }
  const idx = Math.max(0, Number(occurrenceIndex) || 0)
  if (mode === 'combine') {
    const count = Math.min(3, list.length)
    const start = idx % list.length
    const selected = []
    for (let i = 0; i < count; i += 1) {
      selected.push(list[(start + i) % list.length])
    }
    return { primary: selected[0], selected, mode: 'combine' }
  }
  const primary = list[idx % list.length]
  return { primary, selected: [primary], mode: 'rotate' }
}