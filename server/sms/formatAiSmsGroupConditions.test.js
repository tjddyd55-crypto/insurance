import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildDefaultAiSmsGroupName,
  formatAiSmsGroupConditionLines,
} from './formatAiSmsGroupConditions.js'

test('formats gender and insurance age lines', () => {
  const lines = formatAiSmsGroupConditionLines(
    [
      { field: 'customer.gender', semanticKey: 'customer.gender', operator: 'EQ', value: 'male' },
      {
        field: 'customer.insuranceAge',
        semanticKey: 'customer.insuranceAge',
        operator: 'GTE',
        value: 50,
      },
    ],
    { ageBasisNote: '보험나이 기준' },
  )
  assert.match(lines.join(' '), /남성/)
  assert.match(lines.join(' '), /보험나이/)
  assert.match(lines.join(' '), /50/)
})

test('formats OR groups with readable labels', () => {
  const lines = formatAiSmsGroupConditionLines({
    filters: [{ field: 'customer.phone', semanticKey: 'customer.phone', operator: 'IS_EMPTY', value: null }],
    anyOf: [
      {
        filters: [
          { field: 'customer.gender', semanticKey: 'customer.gender', operator: 'EQ', value: 'male' },
          { field: 'customer.internationalAge', semanticKey: 'customer.internationalAge', operator: 'BETWEEN', value: 40, valueTo: 120 },
        ],
      },
      {
        filters: [
          { field: 'customer.gender', semanticKey: 'customer.gender', operator: 'EQ', value: 'female' },
          { field: 'customer.internationalAge', semanticKey: 'customer.internationalAge', operator: 'BETWEEN', value: 50, valueTo: 120 },
        ],
      },
    ],
  })
  assert.match(lines.join(' '), /또는/)
  assert.match(lines.join(' '), /연락처/)
})

test('buildDefaultAiSmsGroupName prefers suggestion', () => {
  const name = buildDefaultAiSmsGroupName(
  [{ field: 'customer.gender', semanticKey: 'customer.gender', operator: 'EQ', value: 'male' }],
    '맞춤 그룹',
  )
  assert.equal(name, '맞춤 그룹')
})
test('formats expanded PERIOD date ranges', () => {
  const lines = formatAiSmsGroupConditionLines(
    [
      {
        field: 'vehicle.renewalDate',
        semanticKey: 'vehicle.renewalDate',
        operator: 'PERIOD',
        value: '2026-12-01',
        valueTo: '2026-12-31',
      },
    ],
    {},
  )
  assert.match(lines.join(' '), /2026-12-01/)
  assert.match(lines.join(' '), /2026-12-31/)
})
