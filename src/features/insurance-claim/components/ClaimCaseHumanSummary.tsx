import type { ClaimCaseCommonData, ClaimCaseRecord } from '../api/claimCasesApi'
import { claimTypeLabel, isInternalClaimMappingFieldKey } from '../utils/claimCaseHelpers'

type Props = {
  caseRecord: ClaimCaseRecord
}

function personLine(name: string, phone: string, ssn: string): string {
  const parts = [name, phone, ssn].map((v) => String(v ?? '').trim()).filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : '—'
}

function formatNotifyTarget(raw: string): string {
  const key = String(raw ?? '').trim()
  if (key === 'contractor') return '계약자'
  if (key === 'planner') return '설계사'
  if (key === 'other') return '별도 지정'
  return '피보험자'
}

export function collectForbiddenInternalLabels(common: ClaimCaseCommonData): string[] {
  const forbidden: string[] = []
  const claimData = common.claimData ?? {}
  for (const key of Object.keys(claimData)) {
    if (isInternalClaimMappingFieldKey(key)) {
      forbidden.push(key)
    }
  }
  return forbidden
}

export default function ClaimCaseHumanSummary({ caseRecord }: Props) {
  const common = caseRecord.commonData
  const claimData = common.claimData ?? {}
  const payment = common.paymentData ?? {}
  const claimType = String(claimData.claimType ?? claimData.claim_type ?? '').trim()
  const showAccident = claimType === 'injury' || claimType === 'traffic'

  return (
    <div className="claim-case-human-summary">
      <section className="claim-case-human-summary__block">
        <h3>피보험자</h3>
        <p>{personLine(common.insured.name, common.insured.phone, common.insured.ssn)}</p>
        {common.insured.address ? <p>{common.insured.address}</p> : null}
      </section>

      <section className="claim-case-human-summary__block">
        <h3>계약자</h3>
        <p>
          {common.contractorMode === 'same'
            ? '피보험자와 동일'
            : personLine(common.contractor.name, common.contractor.phone, common.contractor.ssn)}
        </p>
      </section>

      <section className="claim-case-human-summary__block">
        <h3>수익자</h3>
        <p>
          {common.beneficiaryMode === 'insured'
            ? '피보험자와 동일'
            : common.beneficiaryMode === 'contractor'
              ? '계약자와 동일'
              : personLine(common.beneficiary.name, common.beneficiary.phone, common.beneficiary.ssn)}
        </p>
      </section>

      <section className="claim-case-human-summary__block">
        <h3>보상안내 받으실 분</h3>
        <p>{formatNotifyTarget(String(claimData.notifyTarget ?? claimData.notify_target ?? ''))}</p>
      </section>

      <section className="claim-case-human-summary__block">
        <h3>사고정보</h3>
        <p>유형: {claimTypeLabel(claimType) || '—'}</p>
        {showAccident ? (
          <p>
            사고일시:{' '}
            {String(
              claimData.accidentDatetime ?? claimData.accident_datetime ?? claimData.claim_accident_datetime ?? '',
            ).trim() || '—'}
          </p>
        ) : null}
        <p>
          {showAccident ? '사고경위 및 치료내용' : '치료내용'}:{' '}
          {String(claimData.description ?? claimData.claimDescription ?? '').trim() || '—'}
        </p>
      </section>

      <section className="claim-case-human-summary__block">
        <h3>보험금 수령계좌</h3>
        <p>
          {(payment.accountType ?? 'auto_debit') === 'auto_debit' || payment.accountType === 'auto_debit'
            ? '보험료 자동이체 계좌'
            : `${payment.bankName ?? ''} ${payment.accountNumber ?? ''} (${payment.accountHolder ?? ''})`.trim() ||
              '계좌 직접 입력'}
        </p>
      </section>
    </div>
  )
}