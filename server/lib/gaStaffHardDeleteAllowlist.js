/**
 * GA_STAFF 영구 삭제 시 정리(또는 CASCADE 허용) 가능한 계정 전용 테이블.
 * 업무·고객·결제·소식지 등은 포함하지 않는다. 신규 FK 테이블은 기본 차단(fail-closed).
 *
 * @type {ReadonlySet<string>}
 */
export const GA_STAFF_DELETE_ACCOUNT_DATA_ALLOWLIST = new Set([
  // 로그인 세션·기기·푸시 (initDb, issue § 상위 관리자 카탈로그)
  'user_auth_sessions',
  'user_registered_devices',
  'user_push_devices',
  // 알림·UI 기본 설정
  'notification_settings',
  'user_notification_settings',
  'user_notice_dismissals',
  'user_schedule_view_prefs',
  'user_excel_column_settings',
  // OAuth 연동 임시 state
  'service_integration_oauth_states',
  // 문자 인증 잔여 (계정 전용 — admin 사용자 soft delete 와 동일)
  'sms_verification_codes',
  'sms_verification_logs',
])

/** users 자기참조: 다른 계정을 초대한 경우 RESTRICT → 삭제 차단 대상 컬럼 */
export const USERS_SELF_REF_BLOCK_COLUMNS = new Set(['invited_by_user_id'])