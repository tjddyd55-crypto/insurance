import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FormButton, FormInput } from '../../../components/form'
import { useAuth } from '../../auth/AuthProvider'
import { CustomerRelationSearchResultList } from '../../customers/components/CustomerRelationSearchResultList'
import { searchCustomers } from '../../customers/api/customersApi'
import type { CustomerRecord } from '../../customers/domain/types'
import ClaimPageShell from '../components/ClaimPageShell'
import { maskPhoneForList } from '../utils/claimCaseHelpers'
import '../insurance-claim-form.css'

function parseCustomerId(raw: string | null): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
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

  const requestId = useRef(0)
  const [searched, setSearched] = useState(false)
  const runSearch = async () => {
    if (!token || !query.trim()) return
    const id = ++requestId.current
    setLoading(true)
    setSearched(true)
    setMessage('')
    try {
      const found = await searchCustomers(token, query, { limit: 30 })
      if (id === requestId.current) setRows(found)
    } catch (error) {
      if (id === requestId.current) {
        setRows([])
        setMessage(error instanceof Error ? error.message : '검색에 실패했습니다.')
      }
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }

  if (deepLinkId != null) {
    return null
  }

  return (
    <ClaimPageShell
      title="새 청구 · 고객 선택"
      subtitle="청구할 고객을 검색한 뒤 선택해 주세요."
      className="insurance-claim-customer-select-page"
    >

      <div className="insurance-claim-customer-select__search">
        <FormInput
          value={query}
          onChange={(e) => {
            requestId.current += 1
            setQuery(e.target.value)
            setRows([])
            setSearched(false)
            setLoading(false)
            setMessage('')
          }}
          placeholder="고객명 또는 연락처"
          onKeyDown={(e) => {
            if (e.key === 'Enter') void runSearch()
          }}
        />
        <FormButton htmlType="button" variant="primary" onClick={() => void runSearch()} disabled={loading || !query.trim()}>
          검색
        </FormButton>
      </div>

      {message ? <p className="claim-case-step__error">{message}</p> : null}

      {searched && !message ? (
        <div className="claim-person-search">
          <CustomerRelationSearchResultList
            hits={rows}
            busy={loading}
            phoneDisplay={(row) => maskPhoneForList(row.phone)}
            resolveStatus={() => ({})}
            onSelect={(customer) => navigate(`/insurance-claim/customers/${customer.id}`)}
          />
        </div>
      ) : null}
      <div className="insurance-claim-customer-select__footer">
        <FormButton htmlType="button" variant="secondary" onClick={() => navigate('/customers?mode=create')}>
          신규 고객 등록
        </FormButton>
      </div>
    </ClaimPageShell>
  )
}
