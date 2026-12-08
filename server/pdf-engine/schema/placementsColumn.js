/**
 * DB placements JSON 컬럼 — 하위 호환 파싱/직렬화.
 * - 레거시: placement 배열만
 * - 확장: { placements: [...], textOutput?: {...} }
 */

import { normalizeTextOutput } from './textOutput.js'

/**
 * @param {unknown} raw
 * @returns {{ placements: unknown[], textOutput: import('./textOutput.js').TextOutputConfig | null }}
 */
export function parsePlacementsColumn(raw) {
  if (raw == null) {
    return { placements: [], textOutput: null }
  }
  if (Array.isArray(raw)) {
    return { placements: raw, textOutput: null }
  }
  if (typeof raw === 'object') {
    const src = /** @type {Record<string, unknown>} */ (raw)
    const items = Array.isArray(src.placements) ? src.placements : []
    let textOutput = null
    if (src.textOutput != null) {
      textOutput = normalizeTextOutput(src.textOutput)
      if (textOutput.mode === 'text') {
        textOutput = null
      }
    }
    return { placements: items, textOutput }
  }
  return { placements: [], textOutput: null }
}

/**
 * @param {unknown[]} placements
 * @param {import('./textOutput.js').TextOutputConfig | null | undefined} textOutput
 */
export function serializePlacementsColumn(placements, textOutput) {
  const list = Array.isArray(placements) ? placements : []
  const normalizedOutput =
    textOutput && textOutput.mode && textOutput.mode !== 'text'
      ? normalizeTextOutput(textOutput)
      : null
  if (!normalizedOutput) {
    return list
  }
  return {
    placements: list,
    textOutput: normalizedOutput,
  }
}