import { useEffect, useState } from 'react'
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

  const [searched, setSearched] = useState(false)
  useEffect(() => {
    if (!token || deepLinkId != null || !query.trim()) return
    let active = true
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setSearched(true)
      try {
        const found = await searchCustomers(token, query.trim(), { limit: 30 })
        if (active) setRows(found)
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : '검색에 실패했습니다.')
      } finally {
        if (active) setLoading(false)
      }
    }, 250)
    return () => { active = false; window.clearTimeout(timer) }
  }, [token, query, deepLinkId])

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
            setQuery(e.target.value)
            setRows([])
            setSearched(false)
            setLoading(false)
            setMessage('')
          }}
          placeholder="고객명 또는 연락처"
        />
        <FormButton htmlType="button" variant="secondary" onClick={() => navigate('/customers?mode=create')}>
          신규 고객 등록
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
            onSelect={(customer) => navigate(`/insurance-claim/cases/new?customerId=${customer.id}`)}
          />
        </div>
      ) : null}
    </ClaimPageShell>
  )
}
