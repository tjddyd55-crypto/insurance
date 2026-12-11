import FormButton from '../../../../components/form/FormButton'
import { SMS_LEGACY_AI_GROUP_NOTICE } from '../../utils/smsLegacyAiGroupNotice'

type SmsLegacyAiGroupNoticeProps = {
  groupName?: string
  disabled?: boolean
  onRecreateConditions?: () => void
}

export default function SmsLegacyAiGroupNotice({
  groupName,
  disabled,
  onRecreateConditions,
}: SmsLegacyAiGroupNoticeProps) {
  return (
    <div className="sms-legacy-ai-group-notice">
      <p className="sms-module__muted">{SMS_LEGACY_AI_GROUP_NOTICE}</p>
      {onRecreateConditions ? (
        <FormButton
          htmlType="button"
          variant="secondary"
          disabled={disabled}
          onClick={onRecreateConditions}
        >
          조건 재설정{groupName ? ` (${groupName})` : ''}
        </FormButton>
      ) : null}
    </div>
  )
}