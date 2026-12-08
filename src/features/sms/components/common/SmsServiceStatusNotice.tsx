import { Link } from 'react-router-dom'
import type { SmsSettings } from '../../types/sms.types'
import {
  resolveSmsServiceStatus,
  SMS_SERVICE_STATUS_COPY,
  type ResolveSmsServiceStatusOptions,
} from '../../utils/resolveSmsServiceStatus'

export type SmsServiceStatusNoticeProps = {
  settings?: SmsSettings | null
  hideIntegrationLink?: boolean
} & ResolveSmsServiceStatusOptions

export function SmsServiceStatusNotice({
  settings,
  moduleDisabled,
  settingsLoaded,
  hideIntegrationLink = false,
}: SmsServiceStatusNoticeProps) {
  const kind = resolveSmsServiceStatus(settings, { moduleDisabled, settingsLoaded })

  if (kind === 'none') {
    return null
  }

  if (kind === 'system') {
    return (
      <div className="sms-module__alert sms-module__alert--error" role="alert">
        {SMS_SERVICE_STATUS_COPY.system}
      </div>
    )
  }

  if (kind === 'test') {
    return (
      <div className="sms-module__guide" role="status">
        <p>{SMS_SERVICE_STATUS_COPY.test}</p>
      </div>
    )
  }

  return (
    <div className="sms-module__guide" role="status">
      <p>
        {SMS_SERVICE_STATUS_COPY.not_connected}
        {!hideIntegrationLink ? (
          <>
            {' '}
            <Link className="sms-module__service-link" to={SMS_SERVICE_STATUS_COPY.integrationLinkTo}>
              {SMS_SERVICE_STATUS_COPY.integrationLinkLabel}
            </Link>
          </>
        ) : null}
      </p>
    </div>
  )
}