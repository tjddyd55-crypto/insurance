import type { AiRecurringTargetType } from '../types/smsAiRecurringTypes'
import type { SmsRecipientGroupApiRow } from '../api/smsRecipientGroupsApi'

export function recipientGroupTypeQuery(
  targetType: AiRecurringTargetType,
): 'manual' | 'ai' | null {
  if (targetType === 'manual_group') return 'manual'
  if (targetType === 'ai_group') return 'ai'
  return null
}

export function filterRecipientGroupsByTargetType(
  groups: SmsRecipientGroupApiRow[],
  targetType: AiRecurringTargetType,
): SmsRecipientGroupApiRow[] {
  if (targetType === 'manual_group') {
    return groups.filter((g) => (g.groupType ?? 'MANUAL') === 'MANUAL')
  }
  if (targetType === 'ai_group') {
    return groups.filter((g) => g.groupType === 'AI')
  }
  return []
}

/** 대상 유형 변경 시 다른 유형의 groupId가 남지 않도록 초기화할지 여부와 새 config patch. */
export function patchConfigForTargetTypeChange(
  prevType: AiRecurringTargetType,
  nextType: AiRecurringTargetType,
  groupId: number | null,
): { targetType: AiRecurringTargetType; groupId: number | null } {
  const shouldReset = prevType !== nextType
  return {
    targetType: nextType,
    groupId: shouldReset || nextType === 'all_sendable' ? null : groupId,
  }
}

export function isAiGroupMemberEditingLocked(group: SmsRecipientGroupApiRow | null | undefined): boolean {
  return Boolean(group && group.groupType === 'AI' && group.conditionsSaved === true)
}