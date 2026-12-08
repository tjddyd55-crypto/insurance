import { describe, expect, it } from 'vitest'
import {
  filterRecipientGroupsByTargetType,
  patchConfigForTargetTypeChange,
  recipientGroupTypeQuery,
} from './smsAiRecurringTargetGroups'
import type { SmsRecipientGroupApiRow } from '../api/smsRecipientGroupsApi'

const rows: SmsRecipientGroupApiRow[] = [
  { id: 1, name: 'M', description: '', recipientCount: 1, lastSentAt: null, createdAt: null, updatedAt: null, groupType: 'MANUAL' },
  { id: 2, name: 'A', description: '', recipientCount: 2, lastSentAt: null, createdAt: null, updatedAt: null, groupType: 'AI', conditionsSaved: true },
]

describe('recipientGroupTypeQuery', () => {
  it('maps target types to API query', () => {
    expect(recipientGroupTypeQuery('manual_group')).toBe('manual')
    expect(recipientGroupTypeQuery('ai_group')).toBe('ai')
    expect(recipientGroupTypeQuery('all_sendable')).toBe(null)
  })
})

describe('filterRecipientGroupsByTargetType', () => {
  it('filters manual vs ai', () => {
    expect(filterRecipientGroupsByTargetType(rows, 'manual_group').map((g) => g.id)).toEqual([1])
    expect(filterRecipientGroupsByTargetType(rows, 'ai_group').map((g) => g.id)).toEqual([2])
  })
})

describe('patchConfigForTargetTypeChange', () => {
  it('resets groupId when target type changes', () => {
    expect(patchConfigForTargetTypeChange('manual_group', 'ai_group', 1)).toEqual({
      targetType: 'ai_group',
      groupId: null,
    })
    expect(patchConfigForTargetTypeChange('ai_group', 'all_sendable', 2)).toEqual({
      targetType: 'all_sendable',
      groupId: null,
    })
    expect(patchConfigForTargetTypeChange('ai_group', 'ai_group', 2)).toEqual({
      targetType: 'ai_group',
      groupId: 2,
    })
  })
})