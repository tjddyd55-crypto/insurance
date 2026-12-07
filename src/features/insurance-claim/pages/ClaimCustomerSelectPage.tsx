import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FormButton, FormInput } from '../../../components/form'
import { useAuth } from '../../auth/AuthProvider'
import { searchCustomers } from '../../customers/api/customersApi'
import type { CustomerRecord } from '../../customers/domain/types'
import InsuranceClaimSubnav from '../components/InsuranceClaimSubnav'
import { maskPhoneForList, maskResidentNumber } from '../utils/claimCaseHelpers'
import '../insurance-claim-form.css'

function parseCustomerId(raw: string | null): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}

function birthLabel(customer: CustomerRecord): string {
  if (customer.birthDate) return customer.birthDate
  if (customer.ssn) return maskResidentNumber(customer.ssn).slice(0, 8)
  return '—'
}

export default function ClaimCustomerSelectPage() {
  const { token } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<CustomerRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')

  const deepLinkId = parseCustomerId(searchParams.get('customerId'))

  useEffect(() => {
    if (deepLinkId == null) return
    navigate(`/insurance-claim/customers/${deepLinkId}`, { replace: true })
  }, [deepLinkId, navigate])

  const runSearch = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setMessage('')
    try {
      const found = await searchCustomers(token, query, { limit: 30 })
      setRows(found)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '검색에 실패했습니다.')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [token, query])

  useEffect(() => {
    if (!token || deepLinkId != null) return
    void runSearch()
  }, [token, deepLinkId, runSearch])

  if (deepLinkId != null) {
    return null
  }

  return (
    <main className="page insurance-claim-page insurance-claim-customer-select-page">
      <InsuranceClaimSubnav />
      <header className="page-header">
        <h1>새 청구 · 고객 선택</h1>
        <p>청구할 고객을 검색한 뒤 선택해 주세요.</p>
      </header>

      <div className="insurance-claim-customer-select__search">
        <FormInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="고객명 또는 연락처"
          onKeyDown={(e) => {
            if (e.key === 'Enter') void runSearch()
          }}
        />
        <FormButton htmlType="button" variant="primary" onClick={() => void runSearch()} disabled={loading}>
          검색
        </FormButton>
      </div>

      {message ? <p className="claim-case-step__error">{message}</p> : null}

      <div className="insurance-claim-customer-select__list">
        {loading ? <p>불러오는 중…</p> : null}
        {!loading && rows.length === 0 ? <p>검색 결과가 없습니다.</p> : null}
        {rows.map((customer) => (
          <article key={customer.id} className="insurance-claim-customer-select__row">
            <div>
              <strong>{customer.name}</strong>
              <span className="insurance-claim-customer-select__meta">
                {maskPhoneForList(customer.phone)} · {birthLabel(customer)}
              </span>
            </div>
            <FormButton
              htmlType="button"
              variant="primary"
              onClick={() => navigate(`/insurance-claim/customers/${customer.id}`)}
            >
              고객 선택
            </FormButton>
          </article>
        ))}
      </div>

      <p className="insurance-claim-customer-select__footer">
        <Link to="/customers?mode=create">신규 고객 등록</Link>
      </p>
    </main>
  )
}