import { cellToString } from './normalizeValues.js'

function maskDigitsKeepShape(value, visibleTail = 0) {
  const s = cellToString(value)
  if (!s) {
    return ''
  }
  const digits = s.replace(/\D/g, '')
  if (digits.length >= 8) {
    const head = s.slice(0, Math.min(4, s.length))
    return `${head.replace(/\d/g, (d, i) => (i < 3 ? d : '*'))}****${visibleTail ? digits.slice(-visibleTail) : ''}`
  }
  return s.replace(/\d/g, '*')
}

function maskName(value) {
  const s = cellToString(value).trim()
  if (s.length <= 1) {
    return '*'
  }
  if (s.length === 2) {
    return `${s[0]}*`
  }
  return `${s[0]}${'*'.repeat(Math.max(1, s.length - 2))}${s[s.length - 1]}`
}

function maskAddress(value) {
  const s = cellToString(value).trim()
  if (s.length <= 6) {
    return `${s.slice(0, 2)}****`
  }
  return `${s.slice(0, 6)}****`
}

/**
 * @param {unknown} value
 * @param {'phone'|'ssn'|'name'|'address'|'generic'} kind
 */
export function maskCellForAi(value, kind = 'generic') {
  const s = cellToString(value).trim()
  if (!s) {
    return ''
  }
  if (kind === 'name') {
    return maskName(s)
  }
  if (kind === 'address') {
    return maskAddress(s)
  }
  if (kind === 'phone') {
    return maskDigitsKeepShape(s, 0)
  }
  if (kind === 'ssn') {
    return maskDigitsKeepShape(s, 0)
  }
  if (/\d{6,}/.test(s.replace(/\D/g, ''))) {
    return maskDigitsKeepShape(s, 0)
  }
  if (/[가-힣]{2,}/.test(s)) {
    return maskName(s)
  }
  return s
}

/**
 * @param {unknown[]} row
 * @param {Array<{ index: number, target: string }>} hints
 */
export function maskRowForAi(row, hints = []) {
  const hintByIndex = new Map(hints.map((h) => [h.index, h.target]))
  return row.map((cell, index) => {
    const target = hintByIndex.get(index)
    if (target === 'name') {
      return maskCellForAi(cell, 'name')
    }
    if (target === 'phone') {
      return maskCellForAi(cell, 'phone')
    }
    if (target === 'ssn') {
      return maskCellForAi(cell, 'ssn')
    }
    if (target === 'address' || target === 'addressDetail' || target === 'businessAddress') {
      return maskCellForAi(cell, 'address')
    }
    return maskCellForAi(cell, 'generic')
  })
}