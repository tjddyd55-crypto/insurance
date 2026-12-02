/** SSOT: SMS AI 그룹 의료정보 기반 대상 선정 기능 플래그 */
export function isSmsAiGroupMedicalFilterEnabled(env = process.env) {
  return String(env?.SMS_AI_GROUP_MEDICAL_FILTER_ENABLED ?? '').trim().toLowerCase() === 'true'
}

export const SMS_AI_GROUP_MEDICAL_FILTER_DISABLED_MESSAGE =
  '의료정보 기반 문자 대상 선정은 현재 비활성화되어 있습니다(운영 승인 필요).'