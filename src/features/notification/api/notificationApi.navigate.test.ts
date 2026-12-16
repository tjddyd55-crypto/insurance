import { describe, expect, it } from 'vitest'
import { USER_NOTIFICATION_TYPES } from '@insurance-shared/userNotificationCatalog.js'
import { buildNotificationNavigatePath } from './notificationApi'

describe('buildNotificationNavigatePath', () => {
  it('routes fax_send_failed to claim case detail', () => {
    const path = buildNotificationNavigatePath({
      id: '1',
      userId: 'u',
      gaId: 1,
      teamId: null,
      type: USER_NOTIFICATION_TYPES.FAX_SEND_FAILED,
      referenceId: 'case:42:job:abc',
      message: 'msg',
      isRead: false,
      isDismissed: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      customerId: null,
      customerName: null,
      targetDate: null,
      claimRequestId: null,
    })
    expect(path).toBe('/insurance-claim/cases/42/detail')
  })
})