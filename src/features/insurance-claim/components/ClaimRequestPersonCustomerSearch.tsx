import { useEffect, useMemo, useState } from 'react'
import { FormButton, FormInput } from '../../../components/form'
import { getCustomerById, searchCustomers } from '../../customers/api/customersApi'
import { listCustomerRelations } from '../../customers/api/customerExtraApi'
import { listCustomerRelationGroups } from '../../customers/api/customerRelationGroupsApi'
import type { CustomerRecord } from '../../customers/domain/types'
import { CustomerRelationSearchResultList } from '../../customers/components/CustomerRelationSearchResultList'

export type ClaimRequestPersonCustomerSearchProps = {
  token?: string
  /** 청구 건의 피보험자(선택) 고객 id — 연계고객 조회·검색 결과 제외에 사용 */
  insuredCustomerId?: number
  excludeCustomerIds?: number[]
  onSelect: (customerId: number) => void
  placeholder?: string
  /** 계약자·수익자 등에서 연계고객 불러오기 버튼 노출 */
  showLinkedLoadButton?: boolean
  compact?: boolean
}

function toMinimalCustomerRecord(row: {
  id: number
  name: string
  phone?: string | null
  ssn?: string | null
}): CustomerRecord {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone ?? '',
    ssn: row.ssn ?? '',
  } as CustomerRecord
}

export default function ClaimRequestPersonCustomerSearch({
  token,
  insuredCustomerId,
  excludeCustomerIds = [],
  onSelect,
  placeholder = '고객명 또는 연락처 검색',
  showLinkedLoadButton = false,
  compact = false,
}: ClaimRequestPersonCustomerSearchProps) {
  const [query, setQuery] = useState('')
  const [searchPool, setSearchPool] = useState<CustomerRecord[]>([])
  const [searchBusy, setSearchBusy] = useState(false)
  const [linkedOpen, setLinkedOpen] = useState(false)
  const [linkedHits, setLinkedHits] = useState<CustomerRecord[]>([])
  const [linkedLabels, setLinkedLabels] = useState<Record<number, string>>({})
  const [linkedBusy, setLinkedBusy] = useState(false)

  const excludeSet = useMemo(() => {
    const ids = new Set<number>()
    for (const id of excludeCustomerIds) {
      if (Number.isInteger(id) && id > 0) ids.add(id)
    }
    if (insuredCustomerId != null && insuredCustomerId > 0) {
      ids.add(insuredCustomerId)
    }
    return ids
  }, [excludeCustomerIds, insuredCustomerId])

  useEffect(() => {
    if (!token?.trim()) {
      setSearchPool([])
      setSearchBusy(false)
      return
    }
    const q = query.trim()
    if (q.length < 1) {
      setSearchPool([])
      setSearchBusy(false)
      return
    }
    let cancelled = false
    const handle = window.setTimeout(() => {
      void (async () => {
        setSearchBusy(true)
        try {
          const customers = await searchCustomers(token, q, { limit: 50 })
          if (!cancelled) setSearchPool(customers)
        } catch {
          if (!cancelled) setSearchPool([])
        } finally {
          if (!cancelled) setSearchBusy(false)
        }
      })()
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [query, token])

  const searchHits = useMemo(() => {
    const out: CustomerRecord[] = []
    const seen = new Set<number>()
    for (const row of searchPool) {
      if (excludeSet.has(row.id)) continue
      if (seen.has(row.id)) continue
      seen.add(row.id)
      out.push(row)
    }
    return out
  }, [excludeSet, searchPool])

  const loadLinkedCustomers = async () => {
    if (!token?.trim() || insuredCustomerId == null || insuredCustomerId <= 0) {
      setLinkedHits([])
      setLinkedLabels({})
      return
    }
    setLinkedBusy(true)
    try {
      const [relations, groups] = await Promise.all([
        listCustomerRelations(token, insuredCustomerId).catch(() => []),
        listCustomerRelationGroups(token, insuredCustomerId).catch(() => []),
      ])
      const byId = new Map<number, CustomerRecord>()
      const labels: Record<number, string> = {}

      for (const rel of relations) {
        const id = rel.relatedCustomerId
        if (excludeSet.has(id)) continue
        if (!byId.has(id)) {
          byId.set(
            id,
            toMinimalCustomerRecord({
              id,
              name: rel.relatedName,
              phone: rel.relatedPhone,
            }),
          )
          labels[id] = '연계고객'
        }
      }

      for (const group of groups) {
        for (const member of group.members ?? []) {
          if (member.isCurrentCustomer) continue
          const id = member.customerId
          if (excludeSet.has(id)) continue
          if (!byId.has(id)) {
            byId.set(
              id,
              toMinimalCustomerRecord({
                id,
                name: member.name,
                phone: member.phone,
              }),
            )
          }
          const label = String(member.relationshipLabel ?? group.name ?? '').trim()
          if (label) labels[id] = label
        }
      }

      const details = await Promise.all([...byId.values()].map(async row => {
        const customer = await getCustomerById(token, row.id).catch(() => null)
        return customer ?? row
      }))
      setLinkedHits(details)
      setLinkedLabels(labels)
    } finally {
      setLinkedBusy(false)
    }
  }

  const toggleLinked = () => {
    const next = !linkedOpen
    setLinkedOpen(next)
    if (next) {
      void loadLinkedCustomers()
    }
  }

  const trimmedQuery = query.trim()
  const searchIdleHint =
    trimmedQuery.length < 1 ? '이름 또는 연락처를 입력하면 검색됩니다.' : null

  return (
    <div
      className={
        compact
          ? 'insurance-claim-form__customer-search claim-person-search claim-person-search--compact'
          : 'insurance-claim-form__customer-search claim-person-search'
      }
    >
      <div className="claim-person-search__row">
        <FormInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
        />
        {showLinkedLoadButton ? (
          <FormButton htmlType="button" variant="secondary" onClick={toggleLinked}>
            연계고객 불러오기
          </FormButton>
        ) : null}
      </div>

      <CustomerRelationSearchResultList
        hits={searchHits}
        busy={searchBusy && trimmedQuery.length >= 1}
        idleHint={searchIdleHint}
        emptyText="검색 결과가 없습니다."
        resolveStatus={() => ({})}
        onSelect={(hit) => onSelect(hit.id)}
        actionLabel="선택"
      />

      {showLinkedLoadButton && linkedOpen ? (
        <div className="claim-person-search__linked-panel">
          <p className="claim-person-search__linked-title">연계고객</p>
          <CustomerRelationSearchResultList
            hits={linkedHits}
            nameDisplay={row => {
              const gender = String(row.gender ?? '').toLowerCase()
              const digit = row.ssn?.replace(/\D/g, '')[6] ?? ''
              const male = ['male','m','남','남성'].includes(gender)
              const female = ['female','f','여','여성'].includes(gender)
              return row.name + ' · ' + (male ? '남' : female ? '여' : /^[13579]$/.test(digit) ? '남' : /^[02468]$/.test(digit) ? '여' : '성별 미등록')
            }}
            busy={linkedBusy}
            emptyText="등록된 연계고객이 없습니다."
            resolveStatus={(hit) => {
              const badge = linkedLabels[hit.id]
              return badge ? { badge } : {}
            }}
            onSelect={(hit) => onSelect(hit.id)}
            actionLabel="선택"
          />
        </div>
      ) : null}
    </div>
  )
}