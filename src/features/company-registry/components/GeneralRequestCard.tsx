import { FormButton } from '../../../components/form'
import { cleanPhone, formatPhone } from '../../contacts/utils/phone'
import { decodeGeneralRequest, hasGeneralRequest } from '../domain/generalRequestFields'
import type { CompanyDirectoryEntry } from '../domain/types'
import { copyToClipboard } from '../utils/clipboard'
import { CompanyCardInsurerTitle } from './CompanyCardInsurerTitle'

export function GeneralRequestCard({
  entry,
  onCopyFeedback,
  logoPath,
}: {
  entry: CompanyDirectoryEntry
  onCopyFeedback?: (message: string) => void
  logoPath?: string
}) {
  const g = decodeGeneralRequest(entry.general)
  const copy = (value: string) => void copyToClipboard(value).then(ok => onCopyFeedback?.(ok ? '복사되었습니다.' : '복사하지 못했습니다.'))
  const rows = [
    { label: '담당자', value: g.manager, kind: 'text' },
    { label: '전화번호', value: g.phone, kind: 'tel' },
    { label: 'FAX', value: g.fax, kind: 'fax' },
    { label: '이메일', value: g.email, kind: 'email' },
    { label: '업무시간', value: g.businessHours, kind: 'text' },
    { label: '전화 상담', value: g.callHours, kind: 'text' },
    { label: '팩스 접수', value: g.faxHours, kind: 'text' },
    { label: '기존 고객센터', value: entry.customerCenter, kind: 'tel' },
    { label: '기존 전산문의', value: entry.systemPhone, kind: 'tel' },
    { label: '기존 인콜', value: entry.incallNumber, kind: 'tel' },
    { label: '방문일', value: entry.visitInfo, kind: 'text' },
  ].filter(row => row.value.trim())
  return <article className="company-card">
    <div className="company-card__header">
      <CompanyCardInsurerTitle companyName={entry.name} logoPath={logoPath} />
    </div>
    <div className="company-info-block">
      {rows.map(row => {
        const phone = row.kind === 'tel' || row.kind === 'fax'
        const value = phone ? formatPhone(row.value) : row.value
        return <div className="info-row" key={row.label}>
          <span className="label">{row.label}</span>
          <span className="value" style={{ overflowWrap: 'anywhere' }}>{value}</span>
          <div className="info-row-actions actions-mini">
            {row.kind === 'tel' && cleanPhone(row.value) ? <a href={`tel:${cleanPhone(row.value)}`} aria-label="전화 연결">📞</a> : null}
            {row.kind === 'email' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.value) ? <a href={`mailto:${encodeURIComponent(row.value)}`} aria-label="메일 작성">✉</a> : null}
            {row.kind !== 'text' ? <FormButton htmlType="button" aria-label={row.label + ' 복사'} onClick={() => copy(value)}>📋</FormButton> : null}
          </div>
        </div>
      })}
      {[['설계의뢰 방법', g.method], ['업무 안내 및 특이사항', g.notes]].map(([label, value]) => value.trim() ? <div key={label} style={{ padding: '8px 0' }}><strong>{label}</strong><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{value}</p></div> : null)}
      {!hasGeneralRequest(g) ? <p>등록된 설계의뢰 정보가 없습니다.</p> : null}
      {entry.contacts?.filter(p => p.name || p.phone || p.position).map((p, i) => <div className="info-row" key={p.id || i}>
        <span className="label">{[p.position, p.name].filter(Boolean).join(' ') || '기존 담당자'}</span>
        <span className="value">{formatPhone(p.phone)}</span>
        <div className="info-row-actions actions-mini">{cleanPhone(p.phone) ? <><a href={`tel:${cleanPhone(p.phone)}`}>📞</a><FormButton htmlType="button" onClick={() => copy(formatPhone(p.phone))} aria-label="담당자 전화번호 복사">📋</FormButton></> : null}</div>
      </div>)}
    </div>
  </article>
}
