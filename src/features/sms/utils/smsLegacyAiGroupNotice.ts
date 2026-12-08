import type { SmsRecipientGroupApiRow } from '../api/smsRecipientGroupsApi'

export const SMS_LEGACY_AI_GROUP_NOTICE =
  '저장된 AI 조건이 없는 이전 AI 그룹입니다. 현재 저장된 구성원으로만 발송되며, 최신 고객 자동 반영을 원하면 AI 그룹 만들기로 조건을 다시 설정하세요.'

export function isLegacyAiRecipientGroup(
  group: SmsRecipientGroupApiRow | null | undefined,
): boolean {
  return Boolean(group?.groupType === 'AI' && group.legacyStaticMembers === true)
}