import { formatAiSmsGroupConditionLines } from './formatAiSmsGroupConditions.js'

/**
 * @param {number} count
 */
export function bucketTargetCount(count) {
  const n = Number(count) || 0
  if (n === 0) {
    return '0'
  }
  if (n <= 10) {
    return '1-10'
  }
  if (n <= 50) {
    return '11-50'
  }
  if (n <= 200) {
    return '51-200'
  }
  return '200+'
}

/**
 * @param {Array<{ insuranceAge?: number | null; gender?: string | null }>} customers
 */
export function computeAudienceDistribution(customers) {
  const ageBands = new Map()
  const genderCounts = { male: 0, female: 0, other: 0 }

  for (const c of customers ?? []) {
    const age = Number(c.insuranceAge)
    if (Number.isFinite(age) && age >= 0) {
      const decade = Math.floor(age / 10) * 10
      const label = `${decade}대`
      ageBands.set(label, (ageBands.get(label) ?? 0) + 1)
    }
    const g = String(c.gender ?? '').toLowerCase()
    if (g === 'male') {
      genderCounts.male += 1
    } else if (g === 'female') {
      genderCounts.female += 1
    } else {
      genderCounts.other += 1
    }
  }

  return {
    ageBands: [...ageBands.entries()].map(([band, count]) => ({ band, count })),
    genderCounts,
  }
}

/**
 * @param {{
 *   targetType: string;
 *   groupId?: number | null;
 *   groupName?: string | null;
 *   groupType?: string | null;
 *   aiQuery?: object | null;
 *   matchedCount?: number;
 *   sendable?: Array<{ insuranceAge?: number | null; gender?: string | null }>;
 * }} input
 */
export function buildTargetAggregateForPrompt(input) {
  const targetType = String(input.targetType ?? '')
  const sendable = input.sendable ?? []
  const dist = computeAudienceDistribution(sendable)
  const lines = []

  lines.push(`대상 유형: ${targetType}`)
  if (input.groupName) {
    lines.push(`대상 그룹: ${input.groupName}${input.groupId ? ` (#${input.groupId})` : ''}`)
  }
  if (input.groupType) {
    lines.push(`그룹 유형: ${input.groupType}`)
  }
  if (input.aiQuery) {
    const cond = formatAiSmsGroupConditionLines(input.aiQuery)
    if (cond.length) {
      lines.push('적용 조건(집계):')
      for (const c of cond.slice(0, 8)) {
        lines.push(`- ${c}`)
      }
    }
  }
  lines.push(`발송 가능 인원 규모: ${bucketTargetCount(sendable.length)} (대략 ${sendable.length}명)`)
  if (dist.ageBands.length) {
    lines.push(
      `연령대 분포(건수): ${dist.ageBands.map((b) => `${b.band} ${b.count}명`).join(', ')}`,
    )
  }
  const g = dist.genderCounts
  if (g.male + g.female + g.other > 0) {
    lines.push(`성별 분포(건수): 남 ${g.male}, 여 ${g.female}, 기타/미상 ${g.other}`)
  }

  return lines.join('\n')
}