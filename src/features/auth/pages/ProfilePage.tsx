import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ApiError } from '../../../lib/apiClient'
import { normalizeKrMobile, validateKrMobileDigits } from '../../../lib/phoneNormalize'
import { FormButton, FormInput } from '../../../components/form'
import { Button, Modal } from '../../../components/ui'
import { buildPolicyHref } from '../../legal/legalPageNavigation'
import {
  fetchMe,
  patchMe,
  sendPhoneChangeCode,
  verifyPhoneChangeCode,
  type MeResponse,
} from '../authApi'
import { useAuth } from '../AuthProvider'
import { isGaMemberUser } from '../../entitlements/featureEntitlementPolicy'
import { canAccessSelfProfilePage } from '../roleGuards'
import { createTeam, fetchTeamMembers, joinTeam } from '../../team/api/teamApi'
import { DesktopUpdateSection } from '../../../components/DesktopUpdateSection'
import { UserGaExcelManagePanel } from '../../profile/components/UserGaExcelManagePanel'
import { CustomerExcelImportPanel } from '../../customers/components/CustomerExcelImportPanel'
import PCOnlySection from '../../../components/PCOnlySection'
import { SubscriptionStatusCard } from '../../subscription/components/SubscriptionStatusCard'
import { fetchReferralSummary, type ReferralSummaryResponse } from '../../referrals/referralApi'
import { fetchMyGaApproval, type MyGaApprovalRequest } from '../../ga-approval/gaApprovalApi'
import { isPublicGeneralAccount } from '../generalGa'
import { requestAccountDeletion } from '../../account/services/accountDeleteApi'
import { BaseDialog } from '../../../components/dialog/BaseDialog'
import { DialogActions } from '../../../components/dialog/DialogActions'
import { isBillingUiVisibleForUser } from '../../billing/storeReviewBillingAccess'
import { isSubscriptionSubjectRole } from '../../subscription/policy'
import ProfileBillingSection from './profile/ProfileBillingSection'

const CODE_TTL_SEC = 180
const RESEND_COOLDOWN_SEC = 60
const ACCOUNT_DELETE_CONFIRM_PHRASES = new Set(['삭제', '계정삭제'])

function isAccountDeletePhraseValid(value: string): boolean {
  const normalized = value.replace(/\s/g, '')
  return ACCOUNT_DELETE_CONFIRM_PHRASES.has(normalized)
}

export function ProfilePage() {
  const navigate = useNavigate()
  const { token, user, login, logout, isAuthenticated, refreshAccountState } = useAuth()
  const pageTitle = '내 정보 관리'
  const [me, setMe] = useState<MeResponse | null>(null)
  const [loadError, setLoadError] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [phoneInput, setPhoneInput] = useState('')
  const [phoneEditDigits, setPhoneEditDigits] = useState('')
  const [code, setCode] = useState('')
  const [phoneChangeProof, setPhoneChangeProof] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [infoMessage, setInfoMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [savingProfile, setSavingProfile] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [resendLeft, setResendLeft] = useState(0)
  const [debugCodeHint, setDebugCodeHint] = useState('')

  const [myTeamId, setMyTeamId] = useState<string | null>(null)
  const [createTeamOpen, setCreateTeamOpen] = useState(false)
  const [connectTeamOpen, setConnectTeamOpen] = useState(false)
  const [teamNameInput, setTeamNameInput] = useState('')
  const [joinTeamCodeInput, setJoinTeamCodeInput] = useState('')
  const [teamBusy, setTeamBusy] = useState(false)
  const [teamActionError, setTeamActionError] = useState('')
  const [teamActionInfo, setTeamActionInfo] = useState('')
  const [teamCodeCopied, setTeamCodeCopied] = useState(false)
  const [teamCopyNotice, setTeamCopyNotice] = useState('')
  const teamCopyFeedbackTimerRef = useRef<number | null>(null)

  const [referralSummary, setReferralSummary] = useState<ReferralSummaryResponse | null>(null)
  const [referralLoadError, setReferralLoadError] = useState('')
  const [referralCodeCopied, setReferralCodeCopied] = useState(false)
  const [referralCopyNotice, setReferralCopyNotice] = useState('')
  const referralCopyFeedbackTimerRef = useRef<number | null>(null)
  const [referralShareOpen, setReferralShareOpen] = useState(false)
  const [referralLinkCopied, setReferralLinkCopied] = useState(false)
  const [gaApproval, setGaApproval] = useState<MyGaApprovalRequest | null>(null)
  const [gaApprovalRefreshing, setGaApprovalRefreshing] = useState(false)

  const [accountDeleteOpen, setAccountDeleteOpen] = useState(false)
  const [accountDeletePhrase, setAccountDeletePhrase] = useState('')
  const [accountDeleteError, setAccountDeleteError] = useState('')
  const [accountDeleteBusy, setAccountDeleteBusy] = useState(false)

  const clearTeamCopyFeedbackTimer = () => {
    if (teamCopyFeedbackTimerRef.current != null) {
      window.clearTimeout(teamCopyFeedbackTimerRef.current)
      teamCopyFeedbackTimerRef.current = null
    }
  }

  const scheduleTeamCopyNotice = (message: string, ms: number) => {
    clearTeamCopyFeedbackTimer()
    setTeamCopyNotice(message)
    teamCopyFeedbackTimerRef.current = window.setTimeout(() => {
      setTeamCopyNotice('')
      teamCopyFeedbackTimerRef.current = null
    }, ms)
  }

  const clearReferralCopyFeedbackTimer = () => {
    if (referralCopyFeedbackTimerRef.current != null) {
      window.clearTimeout(referralCopyFeedbackTimerRef.current)
      referralCopyFeedbackTimerRef.current = null
    }
  }

  const scheduleReferralCopyNotice = (message: string, ms: number) => {
    clearReferralCopyFeedbackTimer()
    setReferralCopyNotice(message)
    referralCopyFeedbackTimerRef.current = window.setTimeout(() => {
      setReferralCopyNotice('')
      referralCopyFeedbackTimerRef.current = null
    }, ms)
  }

  const loadMyTeamId = useCallback(async () => {
    if (!token?.trim() || !user?.teamId?.trim()) {
      setMyTeamId(null)
      return
    }
    try {
      const data = await fetchTeamMembers(token)
      setMyTeamId(data.teamId)
    } catch {
      setMyTeamId(null)
    }
  }, [token, user?.teamId])

  useEffect(() => {
    void loadMyTeamId()
  }, [loadMyTeamId])

  useEffect(() => {
    return () => {
      if (teamCopyFeedbackTimerRef.current != null) {
        window.clearTimeout(teamCopyFeedbackTimerRef.current)
      }
      if (referralCopyFeedbackTimerRef.current != null) {
        window.clearTimeout(referralCopyFeedbackTimerRef.current)
      }
    }
  }, [])

  const copyTeamCode = async () => {
    clearTeamCopyFeedbackTimer()
    setTeamCopyNotice('')
    if (!myTeamId?.trim()) {
      scheduleTeamCopyNotice('팀이 없습니다', 2000)
      return
    }
    try {
      await navigator.clipboard.writeText(myTeamId)
      setTeamCodeCopied(true)
      teamCopyFeedbackTimerRef.current = window.setTimeout(() => {
        setTeamCodeCopied(false)
        teamCopyFeedbackTimerRef.current = null
      }, 1500)
    } catch {
      scheduleTeamCopyNotice('복사에 실패했습니다.', 2000)
    }
  }

  const personalReferralCode = (referralSummary?.referralCode ?? user?.username ?? '').trim()
  const personalReferralLink =
    typeof window !== 'undefined' && personalReferralCode
      ? `${window.location.origin}/register?ref=${encodeURIComponent(personalReferralCode)}`
      : ''

  const openReferralShare = () => {
    setReferralLinkCopied(false)
    setReferralShareOpen(true)
  }

  const copyReferralLink = async () => {
    clearReferralCopyFeedbackTimer()
    setReferralCopyNotice('')
    if (!personalReferralLink) {
      scheduleReferralCopyNotice('추천 링크를 만들 수 없습니다.', 2000)
      return
    }
    try {
      await navigator.clipboard.writeText(personalReferralLink)
      setReferralLinkCopied(true)
      scheduleReferralCopyNotice('추천 링크를 복사했습니다.', 2000)
    } catch {
      scheduleReferralCopyNotice('복사에 실패했습니다.', 2000)
    }
  }

  const shareReferralLink = async () => {
    if (!personalReferralLink) return
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'ONE FC 추천 가입',
          text: `ONE FC 가입 추천 코드: ${personalReferralCode}`,
          url: personalReferralLink,
        })
        return
      } catch {
        /* 취소·미지원 → 복사 */
      }
    }
    await copyReferralLink()
  }

  const copyReferralCode = async () => {
    clearReferralCopyFeedbackTimer()
    setReferralCopyNotice('')
    const code = (referralSummary?.referralCode ?? user?.username ?? '').trim()
    if (!code) {
      scheduleReferralCopyNotice('추천코드를 불러오지 못했습니다.', 2000)
      return
    }
    try {
      await navigator.clipboard.writeText(code)
      setReferralCodeCopied(true)
      referralCopyFeedbackTimerRef.current = window.setTimeout(() => {
        setReferralCodeCopied(false)
        referralCopyFeedbackTimerRef.current = null
      }, 1500)
    } catch {
      scheduleReferralCopyNotice('복사에 실패했습니다.', 2000)
    }
  }

  const openAccountDeleteModal = () => {
    setAccountDeletePhrase('')
    setAccountDeleteError('')
    setAccountDeleteOpen(true)
  }

  const closeAccountDeleteModal = () => {
    if (accountDeleteBusy) {
      return
    }
    setAccountDeleteOpen(false)
    setAccountDeletePhrase('')
    setAccountDeleteError('')
  }

  const submitAccountDeletion = async () => {
    if (!token?.trim() || accountDeleteBusy) {
      return
    }
    if (!isAccountDeletePhraseValid(accountDeletePhrase)) {
      setAccountDeleteError('확인 문구를 정확히 입력해 주세요. (삭제 또는 계정삭제)')
      return
    }
    setAccountDeleteBusy(true)
    setAccountDeleteError('')
    try {
      await requestAccountDeletion(token)
      setAccountDeleteOpen(false)
      logout()
      navigate('/login', { replace: true, state: { accountDeleted: true } })
    } catch (error) {
      const message =
        error instanceof ApiError && error.message.trim()
          ? error.message
          : '계정 삭제 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.'
      setAccountDeleteError(message)
    } finally {
      setAccountDeleteBusy(false)
    }
  }

  const onCreateTeamSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!token?.trim() || !user) {
      return
    }
    if (user.teamId?.trim()) {
      setTeamActionError('이미 팀에 소속되어 있습니다')
      return
    }
    setTeamBusy(true)
    setTeamActionError('')
    setTeamActionInfo('')
    try {
      const created = await createTeam(token, teamNameInput.trim() || undefined)
      setMyTeamId(created.teamId)
      login({ token, user: { ...user, teamId: created.teamId } })
      setTeamActionError('')
      setTeamNameInput('')
      setCreateTeamOpen(false)
      setTeamActionInfo('팀이 생성되었습니다.')
      await loadMyTeamId()
      void load()
    } catch (err) {
      setTeamActionError(err instanceof Error ? err.message : '팀 만들기에 실패했습니다.')
    } finally {
      setTeamBusy(false)
    }
  }

  const onJoinTeamSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!token?.trim() || !user) {
      return
    }
    if (user.teamId?.trim()) {
      setTeamActionError('이미 팀에 소속되어 있습니다')
      return
    }
    setTeamBusy(true)
    setTeamActionError('')
    setTeamActionInfo('')
    try {
      const joined = await joinTeam(token, joinTeamCodeInput.trim())
      setMyTeamId(joined.teamId)
      login({ token, user: { ...user, teamId: joined.teamId } })
      setTeamActionError('')
      setJoinTeamCodeInput('')
      setConnectTeamOpen(false)
      setTeamActionInfo('팀에 참여했습니다.')
      await loadMyTeamId()
      void load()
    } catch (err) {
      setTeamActionError(err instanceof Error ? err.message : '팀 참여에 실패했습니다.')
    } finally {
      setTeamBusy(false)
    }
  }

  useEffect(() => {
    if (secondsLeft <= 0) {
      return
    }
    const t = window.setInterval(() => {
      setSecondsLeft((s) => (s <= 1 ? 0 : s - 1))
    }, 1000)
    return () => window.clearInterval(t)
  }, [secondsLeft])

  useEffect(() => {
    if (resendLeft <= 0) {
      return
    }
    const t = window.setInterval(() => {
      setResendLeft((s) => (s <= 1 ? 0 : s - 1))
    }, 1000)
    return () => window.clearInterval(t)
  }, [resendLeft])

  const load = useCallback(async () => {
    if (!token) {
      return
    }
    setLoadError('')
    try {
      const row = await fetchMe(token)
      setMe(row)
      setDisplayName(row.display_name)
      if (user && row.id === user.id && row.display_name.trim() !== user.displayName.trim()) {
        login({
          token,
          user: {
            ...user,
            displayName: row.display_name.trim(),
            teamId: row.team_id?.trim() ? row.team_id.trim() : user.teamId,
          },
        })
      }
      setPhoneInput(row.phone_number)
      setPhoneEditDigits(row.phone_number)
      setPhoneChangeProof(null)
      setCode('')
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '프로필을 불러오지 못했습니다.')
    }
  }, [token, user, login])

  const loadReferralSummary = useCallback(async () => {
    if (!token) {
      return
    }
    setReferralLoadError('')
    try {
      const summary = await fetchReferralSummary(token)
      setReferralSummary(summary)
    } catch (e) {
      setReferralSummary(null)
      setReferralLoadError(e instanceof Error ? e.message : '추천 정보를 불러오지 못했습니다.')
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (user?.role !== 'USER') {
      setReferralSummary(null)
      setReferralLoadError('')
      return
    }
    void loadReferralSummary()
  }, [user?.role, loadReferralSummary])

  /** t291: 공용(GENERAL) 회원의 제휴 GA 가입 승인 상태 */
  useEffect(() => {
    if (!token || !isPublicGeneralAccount(user)) {
      setGaApproval(null)
      return
    }
    let cancelled = false
    fetchMyGaApproval(token)
      .then((row) => {
        if (cancelled) return
        setGaApproval(row)
        // 승인됐는데 세션이 아직 공용이면 재로그인 없이 세션 갱신
        if (row?.status === 'APPROVED') void refreshAccountState()
      })
      .catch(() => {
        if (!cancelled) setGaApproval(null)
      })
    return () => {
      cancelled = true
    }
  }, [token, user, refreshAccountState])

  const refreshGaApprovalStatus = async () => {
    if (!token) return
    setGaApprovalRefreshing(true)
    try {
      await refreshAccountState()
    } finally {
      setGaApprovalRefreshing(false)
    }
  }

  useEffect(() => {
    if (!token || !user || !me) {
      return
    }
    const nextTid = me.team_id?.trim() ? me.team_id.trim() : null
    const prevTid = user.teamId?.trim() ?? null
    // me가 아직 팀 반영 전일 수 있어, null로 세션을 내리지 않음. 소속이 확인될 때만 동기화.
    if (nextTid != null && prevTid !== nextTid) {
      login({ token, user: { ...user, teamId: nextTid } })
    }
  }, [me, token, user, login])

  if (!isAuthenticated || !token || !user) {
    return <Navigate to="/login" replace />
  }

  if (!canAccessSelfProfilePage(user.role)) {
    return <Navigate to="/dashboard" replace />
  }

  const showUserCrmProfileSections = user.role === 'USER'

  const normalizedEditPhone = normalizeKrMobile(phoneEditDigits)
  const phoneChangedPending =
    normalizedEditPhone !== '' && normalizedEditPhone !== normalizeKrMobile(me?.phone_number ?? '')

  const sendCode = async () => {
    if (!token) {
      return
    }
    setErrorMessage('')
    setInfoMessage('')
    const pErr = validateKrMobileDigits(normalizedEditPhone)
    if (pErr) {
      setErrorMessage(pErr)
      return
    }
    if (!phoneChangedPending) {
      setErrorMessage('변경할 휴대폰 번호를 입력해 주세요.')
      return
    }
    setSubmitting(true)
    try {
      const r = await sendPhoneChangeCode(token, normalizedEditPhone)
      setInfoMessage(r.message ?? '인증번호를 발급했습니다.')
      if (r.debugCode) {
        setDebugCodeHint(`(개발용) 인증번호: ${r.debugCode}`)
      } else {
        setDebugCodeHint('')
      }
      setSecondsLeft(CODE_TTL_SEC)
      setResendLeft(RESEND_COOLDOWN_SEC)
      setCode('')
      setPhoneChangeProof(null)
    } catch (e) {
      if (e instanceof ApiError) {
        setErrorMessage(e.message)
        if (e.retryAfterSec != null) {
          setResendLeft(e.retryAfterSec)
        }
      } else {
        setErrorMessage(e instanceof Error ? e.message : '요청에 실패했습니다.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const verifyCode = async () => {
    if (!token) {
      return
    }
    setErrorMessage('')
    setInfoMessage('')
    if (!/^\d{6}$/.test(code.trim())) {
      setErrorMessage('인증번호 6자리를 입력해 주세요.')
      return
    }
    setSubmitting(true)
    try {
      const r = await verifyPhoneChangeCode(token, normalizedEditPhone, code.trim())
      setPhoneChangeProof(r.phone_change_proof)
      setInfoMessage(r.message ?? '인증이 완료되었습니다. 저장을 눌러 반영합니다.')
    } catch (e) {
      if (e instanceof ApiError) {
        setErrorMessage(e.message)
      } else {
        setErrorMessage(e instanceof Error ? e.message : '인증에 실패했습니다.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!token) {
      return
    }
    setErrorMessage('')
    setInfoMessage('')
    const nameTrim = displayName.trim()
    if (!nameTrim) {
      setErrorMessage('이름을 입력해 주세요.')
      return
    }

    const payload: {
      display_name: string
      phone_number?: string
      phone_change_proof?: string
    } = { display_name: nameTrim }

    if (phoneChangedPending) {
      if (!phoneChangeProof) {
        setErrorMessage('휴대폰 번호 변경을 위해 인증을 완료해 주세요.')
        return
      }
      payload.phone_number = normalizedEditPhone
      payload.phone_change_proof = phoneChangeProof
    }

    setSavingProfile(true)
    try {
      const updated = await patchMe(token, payload)
      setMe(updated)
      setPhoneInput(updated.phone_number)
      setPhoneEditDigits(updated.phone_number)
      setPhoneChangeProof(null)
      setCode('')
      login({
        token,
        user: {
          ...user,
          displayName: updated.display_name,
          teamId: updated.team_id?.trim() ? updated.team_id.trim() : null,
        },
      })
      setInfoMessage('저장했습니다.')
    } catch (e) {
      if (e instanceof ApiError) {
        setErrorMessage(e.message)
      } else {
        setErrorMessage(e instanceof Error ? e.message : '저장에 실패했습니다.')
      }
    } finally {
      setSavingProfile(false)
    }
  }

  if (loadError) {
    return (
      <main className="page page--with-back profile-page">
        <h1>{pageTitle}</h1>
        <p className="status status--error">{loadError}</p>
        <FormButton htmlType="button" variant="secondary" className="button button--secondary" onClick={() => void load()}>
          다시 시도
        </FormButton>
      </main>
    )
  }

  if (!me) {
    return (
      <main className="page page--with-back profile-page">
        <h1>{pageTitle}</h1>
        <p className="status">불러오는 중…</p>
      </main>
    )
  }

  const hasTeam = Boolean(user.teamId?.trim())

  return (
    <main className="page page--with-back profile-page">
      <h1 className="profile-page__title">{pageTitle}</h1>
      {user.role === 'USER' ? (
        <p className="profile-page__status">
          <Link to="/profile/mobile-card">모바일 명함</Link>
        </p>
      ) : null}
      {isSubscriptionSubjectRole(user?.role) ? <SubscriptionStatusCard subscription={user?.subscription ?? null} /> : null}
      {gaApproval ? (
        <section className="profile-page__section" aria-live="polite">
          <h2 className="profile-page__section-title">제휴 GA 가입 승인</h2>
          <p className="profile-page__status">
            {gaApproval.status === 'PENDING'
              ? `${gaApproval.gaName} · 승인 대기 중`
              : gaApproval.status === 'APPROVED'
                ? `${gaApproval.gaName} · 승인 완료`
                : `${gaApproval.gaName} · 거절됨`}
          </p>
          {gaApproval.status === 'REJECTED' && gaApproval.rejectReason ? (
            <p className="profile-page__status profile-page__status--muted">사유: {gaApproval.rejectReason}</p>
          ) : null}
          {gaApproval.status !== 'REJECTED' ? (
            <FormButton
              htmlType="button"
              variant="action"
              className="profile-page__btn button--outline"
              disabled={gaApprovalRefreshing}
              onClick={() => void refreshGaApprovalStatus()}
            >
              {gaApprovalRefreshing ? '확인 중…' : '상태 새로고침'}
            </FormButton>
          ) : null}
        </section>
      ) : null}
      <DesktopUpdateSection />

      <section className="profile-page__section">
        <h2 className="profile-page__section-title">내 정보</h2>
        <form className="auth-form profile-page__form" onSubmit={(e) => void onSubmit(e)}>
              <label className="field">
                <span className="field__label">이름</span>
                <FormInput
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  autoComplete="name"
                  required
                />
              </label>

              <label className="field">
                <span className="field__label">아이디</span>
                <FormInput value={me.username} readOnly />
              </label>

              <div className="profile-page__affiliation" aria-label="소속 정보">
                <span className="field__label">소속</span>
                {isGaMemberUser({
                  gaCode: me.ga_code ?? user?.gaCode,
                  gaName: me.ga_name ?? user?.gaName,
                }) ? (
                  <dl className="profile-page__affiliation-list">
                    <div>
                      <dt>GA명</dt>
                      <dd>{me.ga_name?.trim() || user?.gaName || '—'}</dd>
                    </div>
                    <div>
                      <dt>GA 코드</dt>
                      <dd>{me.ga_code?.trim() || user?.gaCode || '—'}</dd>
                    </div>
                    {me.ga_group_name?.trim() ? (
                      <div>
                        <dt>GA 그룹</dt>
                        <dd>{me.ga_group_name.trim()}</dd>
                      </div>
                    ) : null}
                  </dl>
                ) : (
                  <p className="profile-page__affiliation-general">공용 (GA 미소속)</p>
                )}
              </div>

              <label className="field">
                <span className="field__label">휴대폰번호</span>
                <FormInput
                  format="phone"
                  value={phoneEditDigits}
                  onChange={(e) => {
                    setPhoneEditDigits(e.target.value)
                    setPhoneChangeProof(null)
                  }}
                  placeholder={phoneInput || undefined}
                  required
                />
              </label>

              {phoneChangedPending ? (
                <div className="field profile-page__phone-verify">
                  <span className="field__label">휴대폰 변경 인증</span>
                  <div className="profile-page__phone-verify-row">
                    <FormButton
                      htmlType="button"
                      variant="secondary"
                      className="profile-page__btn"
                      onClick={() => void sendCode()}
                      disabled={submitting || resendLeft > 0}
                    >
                      {resendLeft > 0 ? `재요청 (${resendLeft}s)` : '인증번호 요청'}
                    </FormButton>
                    {secondsLeft > 0 ? (
                      <span className="profile-page__status profile-page__status--muted">
                        유효 시간 {secondsLeft}s
                      </span>
                    ) : null}
                  </div>
                  <FormInput
                    className="profile-page__phone-code-input"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    inputMode="numeric"
                    placeholder="인증번호 6자리"
                    maxLength={6}
                  />
                  <FormButton
                    htmlType="button"
                    variant="secondary"
                    className="profile-page__btn profile-page__verify-btn"
                    onClick={() => void verifyCode()}
                    disabled={submitting || code.trim().length !== 6}
                  >
                    인증 확인
                  </FormButton>
                  {phoneChangeProof ? (
                    <p className="profile-page__status profile-page__status--success">
                      인증 완료 — 저장 시 새 번호가 반영됩니다.
                    </p>
                  ) : null}
                  {debugCodeHint ? <p className="profile-page__status profile-page__status--muted">{debugCodeHint}</p> : null}
                </div>
              ) : null}

              <div className="field profile-page__password-reset-field">
                <Link to="/password-reset" className="profile-page__btn button button--outline button--full">
                  비밀번호 재설정
                </Link>
              </div>

              {errorMessage ? <p className="profile-page__status profile-page__status--error">{errorMessage}</p> : null}
              {infoMessage ? <p className="profile-page__status">{infoMessage}</p> : null}

              <FormButton
                className="profile-page__btn button--full profile-page__submit"
                htmlType="submit"
                variant="primary"
                disabled={savingProfile || (phoneChangedPending && !phoneChangeProof)}
              >
                {savingProfile ? '저장 중…' : '저장'}
              </FormButton>
        </form>
      </section>

      {showUserCrmProfileSections ? (
        <>
          <section className="profile-page__section">
            <h2 className="profile-page__section-title">팀 관리</h2>
            <div className="profile-page__team-row">
              <FormButton
                htmlType="button"
                variant="action"
                className={`profile-page__btn button--outline profile-page__team-btn${hasTeam ? ' profile-page__btn--disabled' : ''}`}
                aria-disabled={hasTeam}
                onClick={() => {
                  if (hasTeam) {
                    setTeamActionError('이미 팀에 소속되어 있습니다')
                    return
                  }
                  setTeamActionError('')
                  setTeamActionInfo('')
                  setCreateTeamOpen(true)
                }}
              >
                팀 생성
              </FormButton>
              <FormButton
                htmlType="button"
                variant="action"
                className="profile-page__btn button--outline profile-page__team-btn"
                onClick={() => void copyTeamCode()}
              >
                {teamCodeCopied ? '복사됨 ✓' : '팀 코드 복사'}
              </FormButton>
              <FormButton
                htmlType="button"
                variant="action"
                className={`profile-page__btn button--outline profile-page__team-btn${hasTeam ? ' profile-page__btn--disabled' : ''}`}
                aria-disabled={hasTeam}
                onClick={() => {
                  if (hasTeam) {
                    setTeamActionError('이미 팀에 소속되어 있습니다')
                    return
                  }
                  setTeamActionError('')
                  setTeamActionInfo('')
                  setConnectTeamOpen(true)
                }}
              >
                팀 연결
              </FormButton>
            </div>
            {teamCopyNotice ? (
              <p className="profile-page__status profile-page__status--muted" role="status">
                {teamCopyNotice}
              </p>
            ) : null}
            {teamActionError ? (
              <p className="profile-page__status profile-page__status--error" role="alert">
                {teamActionError}
              </p>
            ) : null}
            {teamActionInfo ? (
              <p className="profile-page__status profile-page__status--muted" role="status">
                {teamActionInfo}
              </p>
            ) : null}
          </section>

          <section className="profile-page__section">
            <h2 className="profile-page__section-title">추천 코드</h2>
            <div className="profile-page__team-row profile-page__team-row--referral">
              <div className="profile-page__referral-code-display">
                <span className="profile-page__referral-code-label">고객등록 추천인 코드</span>
                <span className="profile-page__referral-code-value">
                  {referralSummary?.referralCode ?? user?.username ?? '—'}
                </span>
              </div>
              <FormButton
                htmlType="button"
                variant="action"
                className="profile-page__btn button--outline profile-page__team-btn"
                onClick={() => void copyReferralCode()}
              >
                {referralCodeCopied ? '복사됨 ✓' : '복사'}
              </FormButton>
              <FormButton
                htmlType="button"
                variant="action"
                className="profile-page__btn profile-page__team-btn"
                onClick={openReferralShare}
              >
                추천하기
              </FormButton>
            </div>
            {referralCopyNotice ? (
              <p className="profile-page__status profile-page__status--muted" role="status">
                {referralCopyNotice}
              </p>
            ) : null}
            {referralLoadError ? (
              <p className="profile-page__status profile-page__status--error" role="alert">
                {referralLoadError}
              </p>
            ) : null}
            <p className="profile-page__status profile-page__status--muted profile-page__status--spaced">
              로그인 아이디와 동일합니다. 고객등록 링크의 추천인(ref) 값으로 사용됩니다.
            </p>
            <p className="profile-page__status profile-page__status--muted">
              추천받은 사용자가 유료 이용 중일 때만 할인 대상입니다.
            </p>
            <p className="profile-page__status profile-page__status--muted">추천 할인은 최대 8명까지 적용됩니다.</p>

            <h3 className="profile-page__subsection-title">내가 추천한 사람</h3>
            {referralSummary?.referredUsers?.length ? (
              <ul className="profile-page__referral-list">
                {referralSummary.referredUsers.map((row, index) => (
                  <li key={`${row.name}-${index}`} className="profile-page__referral-list-item">
                    <span className="profile-page__referral-list-name">{row.name}</span>
                    <span className="profile-page__referral-list-sep">·</span>
                    <span className="profile-page__referral-list-status">{row.statusLabel}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="profile-page__status profile-page__status--muted">아직 추천한 사용자가 없습니다.</p>
            )}
          </section>
        </>
      ) : null}

      {isBillingUiVisibleForUser(user) && isSubscriptionSubjectRole(user?.role) ? <ProfileBillingSection token={token} /> : null}

      {showUserCrmProfileSections ? (
        <>
      <PCOnlySection fallback={null}>
        <section className="profile-page__section" data-testid="customer-excel-import-section">
          <h2 className="profile-page__section-title">고객 데이터 업로드</h2>
          <div className="profile-page__excel-toolbar">
            <CustomerExcelImportPanel
              token={token}
              onUploadsFinished={async () => {
                setInfoMessage('고객 데이터 업로드가 완료되었습니다.')
              }}
            />
          </div>
          <p className="profile-page__section-desc profile-page__section-desc--spaced">
            이름은 필수이며, 연락처와 주민번호 중 하나만 있어도 업로드할 수 있습니다. 샘플 다운로드 후 양식에
            맞게 작성한 파일을 업로드해 주세요.
          </p>
        </section>
      </PCOnlySection>

      <section className="profile-page__section">
        <h2 className="profile-page__section-title">GA 데이터 업로드</h2>
        <PCOnlySection
          fallback={<div className="profile-page__pc-only-notice">해당 기능은 PC에서만 사용 가능합니다.</div>}
        >
          <div className="profile-page__excel-toolbar">
            <UserGaExcelManagePanel token={token} />
          </div>
          <p className="profile-page__section-desc profile-page__section-desc--spaced">
            회사 DB 파일 업로드/조회는{' '}
            <Link to="/storage" className="profile-page__inline-link">
              내 저장공간
            </Link>
            에서 진행합니다.
          </p>
        </PCOnlySection>
      </section>

      <section className="profile-page__section profile-page__danger-section" aria-label="위험 작업">
        <h2 className="profile-page__section-title profile-page__section-title--danger">계정 초기화</h2>
        <p className="profile-page__section-desc profile-page__section-desc--danger">
          저장된 고객·상담·파일 등 계정 데이터가 삭제됩니다. 되돌릴 수 없습니다.
        </p>
        <div className="profile-page__account-actions">
          <Link
            to="/account/reset"
            className="profile-page__btn button button--danger profile-page__account-reset"
          >
            계정 초기화
          </Link>
          <button
            type="button"
            className="profile-page__btn account-delete-button profile-page__account-delete"
            onClick={openAccountDeleteModal}
          >
            계정 삭제
          </button>
        </div>
      </section>
        </>
      ) : null}

      <div className="profile-page__back-link">
        <Link to="/dashboard" className="profile-page__inline-link">
          대시보드로
        </Link>
      </div>

      <Modal
        open={createTeamOpen}
        onClose={() => {
          setTeamActionError('')
          setCreateTeamOpen(false)
        }}
        ariaLabel="팀 생성"
      >
        <div className="text-lg font-semibold mb-3 text-[var(--text-primary)]">팀 생성</div>
        <form onSubmit={(ev) => void onCreateTeamSubmit(ev)}>
          <label className="block text-sm text-[var(--text-secondary)] mb-2">
            팀 이름 (선택)
            <FormInput
              className="mt-1 w-full box-border border border-[var(--border-default)] rounded-md p-2 text-sm bg-[var(--bg-soft)] text-[var(--text-primary)]"
              value={teamNameInput}
              onChange={(ev) => setTeamNameInput(ev.target.value)}
              maxLength={120}
              placeholder="예: 강남1팀"
              autoComplete="off"
            />
          </label>
          {teamActionError ? (
            <p className="text-[var(--danger)] text-sm mb-2" role="alert">
              {teamActionError}
            </p>
          ) : null}
          <div className="flex gap-2 flex-wrap mt-2">
            <Button type="submit" disabled={teamBusy}>
              {teamBusy ? '처리 중…' : '생성'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={teamBusy}
              onClick={() => setCreateTeamOpen(false)}
            >
              취소
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={connectTeamOpen}
        onClose={() => {
          setTeamActionError('')
          setConnectTeamOpen(false)
        }}
        ariaLabel="팀 연결"
      >
        <div className="text-lg font-semibold mb-3 text-[var(--text-primary)]">팀 연결</div>
        <form onSubmit={(ev) => void onJoinTeamSubmit(ev)}>
          <label className="block text-sm text-[var(--text-secondary)] mb-2">
            팀 코드
            <FormInput
              className="mt-1 w-full box-border border border-[var(--border-default)] rounded-md p-2 text-sm bg-[var(--bg-soft)] text-[var(--text-primary)]"
              value={joinTeamCodeInput}
              onChange={(ev) => setJoinTeamCodeInput(ev.target.value)}
              placeholder="팀 코드 입력"
              autoComplete="off"
            />
          </label>
          {teamActionError ? (
            <p className="text-[var(--danger)] text-sm mb-2" role="alert">
              {teamActionError}
            </p>
          ) : null}
          <div className="flex gap-2 flex-wrap mt-2">
            <Button type="submit" disabled={teamBusy || !joinTeamCodeInput.trim()}>
              {teamBusy ? '처리 중…' : '연결'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={teamBusy}
              onClick={() => setConnectTeamOpen(false)}
            >
              취소
            </Button>
          </div>
        </form>
      </Modal>

      <BaseDialog
        open={referralShareOpen}
        onClose={() => setReferralShareOpen(false)}
        ariaLabel="추천하기"
        panelClassName="max-w-md"
        usePortal
      >
        <h3 className="text-lg font-semibold text-[var(--text-main)]">추천하기</h3>
        <div className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
          <p>
            추천 코드 <strong className="text-[var(--text-main)]">{personalReferralCode || '—'}</strong>
          </p>
          <p className="break-all rounded-md border border-[var(--border)] px-2 py-1.5 text-[var(--text-main)]">
            {personalReferralLink || '—'}
          </p>
          <p className="text-xs">링크로 가입하면 추천인이 자동 입력됩니다. 소속 GA와는 무관합니다.</p>
        </div>
        <DialogActions className="user-modal-actions">
          <Button type="button" variant="secondary" onClick={() => void copyReferralLink()}>
            {referralLinkCopied ? '복사됨 ✓' : '링크 복사'}
          </Button>
          <Button type="button" variant="primary" onClick={() => void shareReferralLink()}>
            공유
          </Button>
        </DialogActions>
      </BaseDialog>

      <BaseDialog
        open={accountDeleteOpen}
        onClose={closeAccountDeleteModal}
        ariaLabel="계정 삭제"
        closeOnBackdrop={false}
        closeOnEsc={!accountDeleteBusy}
        onEscapeRequest={closeAccountDeleteModal}
        panelClassName="max-w-lg"
        usePortal
        overlayClassName="!z-[100100]"
      >
        <h3 className="text-lg font-semibold text-[var(--text-main)]">계정 삭제</h3>
        <div className="mt-3 space-y-3 text-sm text-[var(--text-secondary)]">
          <p>
            계정을 삭제하면 로그인 계정과 이용 정보가 삭제 요청 처리됩니다. 고객·상담·파일 등 저장된 데이터도
            함께 삭제되거나 관련 법령 및 정산/보관 필요 기간 동안 제한적으로 보관될 수 있습니다. 삭제 처리 후에는
            이 계정으로 다시 로그인할 수 없습니다.
          </p>
          <p className="font-semibold text-[var(--text-main)]">정말 계정을 삭제하시겠습니까?</p>
          <label className="block">
            <span className="mb-1 block text-[var(--text-secondary)]">
              계속하려면 아래에 <strong className="text-[var(--text-main)]">삭제</strong> 또는{' '}
              <strong className="text-[var(--text-main)]">계정삭제</strong>를 입력하세요.
            </span>
            <FormInput
              value={accountDeletePhrase}
              onChange={(ev) => setAccountDeletePhrase(ev.target.value)}
              autoComplete="off"
              placeholder="삭제 또는 계정삭제"
              disabled={accountDeleteBusy}
            />
          </label>
          {accountDeleteError ? (
            <p className="text-[var(--danger)]" role="alert">
              {accountDeleteError}
            </p>
          ) : null}
        </div>
        <DialogActions className="user-modal-actions">
          <Button type="button" variant="secondary" onClick={closeAccountDeleteModal} disabled={accountDeleteBusy}>
            취소
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={() => void submitAccountDeletion()}
            disabled={accountDeleteBusy || !isAccountDeletePhraseValid(accountDeletePhrase)}
            loading={accountDeleteBusy}
          >
            계정 삭제 요청
          </Button>
        </DialogActions>
      </BaseDialog>

      <footer className="profile-page__legal-footer">
        <Link to={buildPolicyHref('/terms', '/profile')} className="profile-page__legal-link">
          이용약관
        </Link>
        <span className="profile-page__legal-sep" aria-hidden="true">
          ·
        </span>
        <Link to={buildPolicyHref('/privacy', '/profile')} className="profile-page__legal-link">
          개인정보처리방침
        </Link>
        <span className="profile-page__legal-sep" aria-hidden="true">
          ·
        </span>
        <Link
          to={buildPolicyHref('/account-deletion', '/profile')}
          className="profile-page__legal-link profile-page__legal-link--danger"
        >
          계정 삭제 요청
        </Link>
      </footer>
    </main>
  )
}
