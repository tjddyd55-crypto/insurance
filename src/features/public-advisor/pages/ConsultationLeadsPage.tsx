/* eslint-disable no-restricted-syntax -- 목록 카드·필터 탭·pap-btn 액션은 BEM/레이아웃 전용 네이티브 button(FormButton 이 카드 높이·반경을 덮어씀). */
import { ConfirmDialog } from '../../../components/dialog/ConfirmDialog'
import useIsMobile from '../../../hooks/useIsMobile'
import { useAuth } from '../../auth/AuthProvider'
import {
  consultationChannelLabel,
  consultationLeadStatusBadgeModifier,
  consultationLeadStatusLabel,
} from '../api/advisorConsultationLeadsApi'
import {
  consultationLeadMessagePreview,
  formatConsultationLeadDateTime,
  useConsultationLeadsState,
} from '../hooks/useConsultationLeadsState'
import { formatKrPhoneNumberForDisplay } from '../utils/formatKrPhoneNumber'
import '../consultation-leads.css'

export default function ConsultationLeadsPage() {
  const { token } = useAuth()
  const isMobile = useIsMobile()
  const state = useConsultationLeadsState({ token })

  const {
    selectedId,
    statusFilter,
    items,
    counts,
    loading,
    listError,
    detailError,
    actionError,
    deleteError,
    detail,
    detailLoading,
    patching,
    deleting,
    deleteConfirmOpen,
    phoneDisplay,
    confirmToggleLabel,
    selectLead,
    changeStatusFilter,
    toggleConfirmStatus,
    requestDelete,
    cancelDelete,
    confirmDelete,
  } = state

  return (
    <main
      className={`page consultation-leads-page consultation-leads-page${isMobile ? '--mobile' : '--pc'}`}
    >
      <h1>상담 신청</h1>
      <p className="consultation-leads-page__hint">모바일 명함을 통해 접수된 상담 신청만 표시됩니다.</p>
      {listError ? (
        <p className="consultation-leads-page__alert consultation-leads-page__alert--error" role="alert">
          {listError}
        </p>
      ) : null}

      <div className="consultation-leads-layout">
        <section className="consultation-leads-list" aria-label="상담 신청 목록">
          <div className="consultation-leads-filters" role="tablist" aria-label="상담 신청 상태 필터">
            {(
              [
                ['all', '전체', counts.all],
                ['new', '미확인', counts.new],
                ['checked', '확인', counts.checked],
              ] as const
            ).map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={statusFilter === value}
                className={`consultation-leads-filters__btn${statusFilter === value ? ' consultation-leads-filters__btn--active' : ''}`}
                onClick={() => changeStatusFilter(value)}
              >
                {label}
                <span className="consultation-leads-filters__count">{count}</span>
              </button>
            ))}
          </div>

          {loading ? <p className="consultation-leads-list__loading">불러오는 중…</p> : null}
          {!loading && items.length === 0 ? <p className="consultation-leads-list__empty">해당하는 상담 신청이 없습니다.</p> : null}
          <ul className="consultation-leads-list__items">
            {items.map((row) => {
              const badge = consultationLeadStatusBadgeModifier(row.status)
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    className={`consultation-leads-card${row.id === selectedId ? ' consultation-leads-card--active' : ''}${badge === 'new' ? ' consultation-leads-card--new' : ''}`}
                    onClick={() => selectLead(row.id)}
                  >
                    <div className="consultation-leads-card__top">
                      <span
                        className={`consultation-leads-card__status consultation-leads-card__status--${badge}`}
                      >
                        {consultationLeadStatusLabel(row.status)}
                      </span>
                      <time dateTime={row.createdAt ?? ''}>{formatConsultationLeadDateTime(row.createdAt)}</time>
                    </div>
                    <strong>{row.visitorName}</strong>
                    <p className="consultation-leads-card__phone">
                      {formatKrPhoneNumberForDisplay(row.phoneDisplay || row.phoneNormalized)}
                    </p>
                    <p className="consultation-leads-card__message">{consultationLeadMessagePreview(row.message)}</p>
                    <span className="consultation-leads-card__channel">
                      {consultationChannelLabel(row.contactChannel)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="consultation-leads-detail" aria-label="상담 신청 상세">
          {detailLoading ? (
            <p className="consultation-leads-detail__empty">불러오는 중…</p>
          ) : !detail ? (
            <p className="consultation-leads-detail__empty">
              {detailError || '목록에서 상담 신청을 선택해 주세요.'}
            </p>
          ) : (
            <>
              <ConsultationLeadDetailHeader detailStatus={detail.status} visitorName={detail.visitorName} />
              <dl className="consultation-leads-detail__facts">
                <div>
                  <dt>접수일시</dt>
                  <dd>{formatConsultationLeadDateTime(detail.createdAt)}</dd>
                </div>
                <div>
                  <dt>연락처</dt>
                  <dd>
                    <a href={`tel:${detail.phoneNormalized}`}>{phoneDisplay}</a>
                  </dd>
                </div>
                <div>
                  <dt>연락 희망</dt>
                  <dd>{consultationChannelLabel(detail.contactChannel)}</dd>
                </div>
                <div>
                  <dt>문의 내용</dt>
                  <dd className="consultation-leads-detail__message">{detail.message}</dd>
                </div>
                <div>
                  <dt>개인정보 동의</dt>
                  <dd>{detail.privacyConsent ? '동의함' : '—'}</dd>
                </div>
                <div>
                  <dt>동의일시</dt>
                  <dd>{formatConsultationLeadDateTime(detail.privacyConsentAt)}</dd>
                </div>
                <div>
                  <dt>약관 버전</dt>
                  <dd>{detail.privacyPolicyVersion || '—'}</dd>
                </div>
                <div>
                  <dt>상태</dt>
                  <dd>
                    <span
                      className={`consultation-leads-detail__status consultation-leads-detail__status--${consultationLeadStatusBadgeModifier(detail.status)}`}
                    >
                      {consultationLeadStatusLabel(detail.status)}
                    </span>
                  </dd>
                </div>
              </dl>
              {actionError ? (
                <p className="consultation-leads-page__alert consultation-leads-page__alert--error" role="alert">
                  {actionError}
                </p>
              ) : null}
              <div className="consultation-leads-detail__actions">
                <a className="pap-btn pap-btn--primary" href={`tel:${detail.phoneNormalized}`}>
                  전화하기
                </a>
                <a className="pap-btn pap-btn--secondary" href={`sms:${detail.phoneNormalized}`}>
                  문자하기
                </a>
                <button
                  type="button"
                  className="pap-btn pap-btn--secondary"
                  disabled={patching || deleting}
                  onClick={() => void toggleConfirmStatus()}
                >
                  {confirmToggleLabel}
                </button>
                <button
                  type="button"
                  className="pap-btn pap-btn--danger"
                  disabled={patching || deleting}
                  onClick={requestDelete}
                >
                  삭제
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="상담 신청 삭제"
        message={
          deleteError ? (
            <>
              이 상담 신청을 삭제합니다. 방문자의 개인정보가 서버에서 제거되며 되돌릴 수 없습니다. 삭제하시겠습니까?
              <p className="consultation-leads-page__alert consultation-leads-page__alert--error" role="alert">
                {deleteError}
              </p>
            </>
          ) : (
            '이 상담 신청을 삭제합니다. 방문자의 개인정보가 서버에서 제거되며 되돌릴 수 없습니다. 삭제하시겠습니까?'
          )
        }
        confirmLabel="삭제"
        cancelLabel="취소"
        tone="danger"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={cancelDelete}
      />
    </main>
  )
}

function ConsultationLeadDetailHeader(props: { visitorName: string; detailStatus: string }) {
  const badge = consultationLeadStatusBadgeModifier(props.detailStatus)
  return (
    <h2 className="consultation-leads-detail__title">
      <span>{props.visitorName}</span>
      <span className={`consultation-leads-detail__title-badge consultation-leads-detail__title-badge--${badge}`}>
        {consultationLeadStatusLabel(props.detailStatus)}
      </span>
    </h2>
  )
}