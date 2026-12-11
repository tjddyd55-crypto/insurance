import { useState, useEffect } from 'react'
import FormButton from '../../../../components/form/FormButton'
import { BaseDialog } from '../../../../components/dialog'
import type { SmsModuleViewProps } from '../../hooks/useSmsModuleState'
import { estimateSmsByteLength } from '../../utils/smsMessageMeta'
import type { SmsCampaignRecipient, SmsCampaignSummary } from '../../types/sms.types'

type Props = {
  variant: 'pc' | 'mobile'
  module: Pick<
    SmsModuleViewProps,
    'history' | 'busy' | 'prepareResendFromHistory' | 'navigateToSend' | 'setTab' | 'loadHistoryRecipients'
  >
}

function formatSendMode(item: SmsCampaignSummary): string {
  if (item.scheduledAt) {
    return '예약'
  }
  return '즉시'
}

function detectMessageTransport(item: SmsCampaignSummary): string {
  const counts = item.transportCounts
  if (counts && (counts.SMS || counts.LMS)) return [counts.SMS ? `SMS ${counts.SMS}` : '', counts.LMS ? `LMS ${counts.LMS}` : '', counts.unknown ? `미확인 ${counts.unknown}` : ''].filter(Boolean).join(' / ')
  return `${estimateSmsByteLength(item.message) > 90 ? 'LMS' : 'SMS'} (추정)`
}

export default function SmsHistoryWorkspace({ variant, module }: Props) {
  const { history, busy, prepareResendFromHistory, navigateToSend, setTab } = module
  const [detailItem, setDetailItem] = useState<SmsCampaignSummary | null>(null)

  const [recipients,setRecipients] = useState<SmsCampaignRecipient[]>([])
  const [selected,setSelected] = useState<number[]>([])
  const [detailError,setDetailError] = useState('')
  const [detailLoading,setDetailLoading] = useState(false)
  useEffect(() => {
    let live = true
    setRecipients([]); setSelected([]); setDetailError('')
    if (detailItem) { setDetailLoading(true); module.loadHistoryRecipients(detailItem.id).then(rows => { if(live) { setRecipients(rows); setSelected(rows.filter(r=>r.retryable && r.customerId!=null).map(r=>r.customerId!)) } }).catch(e=>{if(live) setDetailError(String(e.message ?? e))}).finally(()=>{if(live) setDetailLoading(false)}) }
    return () => { live=false }
  }, [detailItem, module.loadHistoryRecipients])
  const handleFailedRetry = () => { if (!detailItem || !selected.length || detailLoading) return; prepareResendFromHistory(detailItem, selected); setTab('send'); navigateToSend({mode:'immediate'}); setDetailItem(null) }
  const handleResend = (item: SmsCampaignSummary) => {
    prepareResendFromHistory(item)
    setTab('send')
    navigateToSend({ mode: item.scheduledAt ? 'reserved' : 'immediate' })
    setDetailItem(null)
  }

  const handleCopyToSend = (item: SmsCampaignSummary) => {
    prepareResendFromHistory(item)
    setTab('send')
    navigateToSend({ mode: 'immediate' })
    setDetailItem(null)
  }

  return (
    <>
      <section className={`sms-history-workspace sms-history-workspace--${variant}`}>
        <h2 className="sr-only">발송내역</h2>
        {history.length === 0 ? (
          <div className="sms-workspace-card">
            <p className="sms-module__muted">발송 이력이 없습니다.</p>
          </div>
        ) : (
          <div className="sms-workspace-card sms-history-table-wrap">
            <table id="sms-history-table" className="sms-history-table">
              <thead>
                <tr>
                  <th>발송일시</th>
                  <th>방식</th>
                  <th>제목</th>
                  <th>대상</th>
                  <th>성공</th>
                  <th>실패</th>
                  <th>제외</th>
                  <th>유형</th>
                  <th>상태</th>
                  <th>액션</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => (
                  <tr key={item.id}>
                    <td>{new Date(item.sentAt ?? item.createdAt).toLocaleString('ko-KR', { hour12: false })}</td>
                    <td>{formatSendMode(item)}</td>
                    <td>{item.title}</td>
                    <td>{item.targetCount}명</td>
                    <td>{item.successCount}</td>
                    <td>{item.failCount}</td>
                    <td>{item.skippedCount}</td>
                    <td>{detectMessageTransport(item)}</td>
                    <td>{item.status}</td>
                    <td>
                      <div className="sms-history-table__actions">
                        <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => setDetailItem(item)}>
                          상세
                        </FormButton>
                        <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => handleResend(item)}>
                          복사 후 재발송
                        </FormButton>
                        <FormButton htmlType="button" variant="secondary" disabled={busy || !item.failCount} onClick={() => setDetailItem(item)}>실패 건 재발송</FormButton>
                        <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => handleCopyToSend(item)}>
                          복사
                        </FormButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <BaseDialog
        open={detailItem != null}
        onClose={() => setDetailItem(null)}
        ariaLabel="발송내역 상세"
        panelPreset="largeForm"
        usePortal
        closeOnBackdrop={false}
      >
        <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, maxHeight: '86vh', overflow: 'hidden' }}>
          <header style={{ flexShrink: 0, padding: '1rem', borderBottom: '1px solid var(--border-default)' }}>
            <h2 className="text-lg font-semibold">발송내역 상세</h2>
          </header>
          <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'auto', padding: '1rem', overscrollBehavior: 'contain' }} tabIndex={0} aria-label="발송내역 및 고객별 결과">
        {detailItem ? (
          <><dl className="sms-history-detail">
            <div>
              <dt>발송 제목</dt>
              <dd>{detailItem.title}</dd>
            </div>
            <div>
              <dt>발송 방식</dt>
              <dd>{formatSendMode(detailItem)}</dd>
            </div>
            <div>
              <dt>대상 인원</dt>
              <dd>{detailItem.targetCount}명</dd>
            </div>
            <div>
              <dt>성공 / 실패 / 제외</dt>
              <dd>
                {detailItem.successCount} / {detailItem.failCount} / {detailItem.skippedCount}
              </dd>
            </div>
            <div>
              <dt>발송 시간</dt>
              <dd>{new Date(detailItem.sentAt ?? detailItem.createdAt).toLocaleString('ko-KR', { hour12: false })}</dd>
            </div>
            <div>
              <dt>문자 유형</dt>
              <dd>{detectMessageTransport(detailItem)}</dd>
            </div>
            <div>
              <dt>상태</dt>
              <dd>{detailItem.status}</dd>
            </div>
            <div>
              <dt>문자 내용</dt>
              <dd>
                <pre className="sms-history-detail__body">{detailItem.message}</pre>
              </dd>
            </div>
          </dl>
          <h3>고객별 발송 결과</h3>{detailLoading ? <p>조회 중</p> : null}{detailError ? <p>{detailError}</p> : null}
          <p>실패 고객만 선택할 수 있습니다. 결과가 불확실한 통신 오류는 알리고에서 확인하세요.</p>
          <button type="button" onClick={()=>setSelected(recipients.filter(r=>r.retryable && r.customerId!=null).map(r=>r.customerId!))}>실패 전체 선택</button><button type="button" onClick={()=>setSelected([])}>선택 해제</button>
          <table className="sms-history-table"><thead><tr><th>선택</th><th>고객</th><th>연락처</th><th>상태</th><th>사유</th></tr></thead><tbody>{recipients.map(r=><tr key={r.id}><td><input type="checkbox" disabled={!r.retryable || r.customerId==null} checked={r.customerId!=null && selected.includes(r.customerId)} onChange={e=>{const id=r.customerId;if(id!=null)setSelected(prev=>e.target.checked?[...new Set([...prev,id])]:prev.filter(x=>x!==id))}}/></td><td>{r.customerName}</td><td>{r.phoneMasked}</td><td>{r.status==='success'?'발송 접수':r.status==='failed'?'실패':r.status==='skipped'?'제외':'확인 중'}</td><td>{r.failReason || r.skipReason || (r.status==='failed'?'사유 확인 불가':'—')}</td></tr>)}</tbody></table></>
        ) : null}
          </div>
          <footer style={{ flexShrink: 0, padding: '0.75rem 1rem', borderTop: '1px solid var(--border-default)' }}>
          <div className="sms-template-dialog__actions">
            <FormButton htmlType="button" variant="secondary" onClick={() => setDetailItem(null)}>
              닫기
            </FormButton>
            {detailItem ? (
              <>
                <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => handleResend(detailItem)}>
                  본문 복사
                </FormButton>
                <FormButton htmlType="button" disabled={busy || detailLoading || !selected.length} onClick={handleFailedRetry}>선택 실패 고객 재발송 ({selected.length}명)</FormButton>
                <FormButton htmlType="button" disabled={busy} onClick={() => handleCopyToSend(detailItem)}>
                  복사해서 발송
                </FormButton>
              </>
            ) : null}
          </div>

          </footer>
        </div>
      </BaseDialog>
    </>
  )
}
