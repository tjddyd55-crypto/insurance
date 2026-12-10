import { useCallback, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import {
  createSmsAiRecipientGroup,
  previewSmsAiRecipientGroup,
  type SmsAiGroupPreviewResult,
} from '../api/smsAiRecipientGroupApi'
import type { SmsBulkSearchCustomer, SmsCustomerContractScope } from '../types/smsBulkRecipient.types'
import {
  canCreateAiSmsGroup,
  partitionAiSmsGroupCustomers,
  selectedSendableCustomerIds,
} from '../utils/smsAiGroupCustomerListPresentation'

function randomIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `sms-ai-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function useSmsAiGroupState(options?: { onGroupCreated?: (groupId: number) => void }) {
  const { token } = useAuth()
  const [queryText, setQueryText] = useState('')
  const [contractStatus, setContractStatus] = useState<SmsCustomerContractScope>('CONTRACTED')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<SmsAiGroupPreviewResult | null>(null)
  const [groupName, setGroupName] = useState('')
  const [excludedIds, setExcludedIds] = useState<Set<number>>(() => new Set())
  const [listOpen, setListOpen] = useState(false)
  const [listMode, setListMode] = useState<'sendable' | 'restricted' | 'needs_review'>('sendable')
  const idempotencyKeyRef = useRef<string>(randomIdempotencyKey())

  const partitioned = useMemo(
    () => partitionAiSmsGroupCustomers(preview?.customers ?? []),
    [preview],
  )
  const selectedCustomerIds = useMemo(
    () => selectedSendableCustomerIds(partitioned.sendable, excludedIds),
    [excludedIds, partitioned.sendable],
  )
  const canCreate = canCreateAiSmsGroup(selectedCustomerIds.length, preview?.previewToken)

  const resetPreview = useCallback(() => {
    setPreview(null)
    setGroupName('')
    setExcludedIds(new Set())
    setListMode('sendable')
    idempotencyKeyRef.current = randomIdempotencyKey()
  }, [])

  const prepareLegacyRecreate = useCallback(
    (prefillName: string) => {
      resetPreview()
      setQueryText('')
      setError(null)
      setGroupName(String(prefillName ?? '').trim())
    },
    [resetPreview],
  )

  const runPreview = useCallback(async () => {
    if (!token?.trim()) return
    const text = queryText.trim()
    if (!text) {
      setError('고객 조건을 입력해 주세요.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await previewSmsAiRecipientGroup(token, text, contractStatus)
      setPreview(result)
      setGroupName(result.suggestedGroupName)
      setExcludedIds(new Set())
      setListMode('sendable')
      idempotencyKeyRef.current = randomIdempotencyKey()
      if (result.empty) {
        setError('조건에 맞는 고객이 없습니다. 조건을 바꿔 다시 시도해 주세요.')
      }
    } catch (e) {
      setPreview(null)
      setError(e instanceof Error ? e.message : '조건 분석에 실패했습니다. 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }, [contractStatus, queryText, token])

  const sendableIdSet = useMemo(
    () => new Set(partitioned.sendable.map((customer) => customer.customerId)),
    [partitioned.sendable],
  )

  const toggleExclude = useCallback((customerId: number) => {
    if (!sendableIdSet.has(customerId)) {
      return
    }
    setExcludedIds((prev) => {
      const next = new Set(prev)
      if (next.has(customerId)) {
        next.delete(customerId)
      } else {
        next.add(customerId)
      }
      return next
    })
  }, [sendableIdSet])

  const selectAllSendable = useCallback(() => {
    setExcludedIds(new Set())
  }, [])

  const selectNoneSendable = useCallback(() => {
    setExcludedIds(new Set(partitioned.sendable.map((customer) => customer.customerId)))
  }, [partitioned.sendable])

  const openCustomerList = useCallback((mode: 'sendable' | 'restricted' | 'needs_review') => {
    setListMode(mode)
    setListOpen(true)
  }, [])

  const createGroup = useCallback(async () => {
    if (!token?.trim() || !preview?.previewToken) return
    const name = groupName.trim()
    if (!name) {
      setError('그룹명을 입력해 주세요.')
      return
    }
    const customerIds = selectedCustomerIds
    if (!canCreate) {
      setError('그룹에 넣을 발송 가능 고객이 없습니다.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const created = await createSmsAiRecipientGroup(token, {
        name,
        description: 'AI 그룹 만들기로 생성',
        customerIds,
        previewToken: preview.previewToken,
        idempotencyKey: idempotencyKeyRef.current,
      })
      const groupId = created.group?.id ?? created.groupId
      if (groupId != null) {
        options?.onGroupCreated?.(groupId)
      }
      resetPreview()
      setQueryText('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '그룹 생성에 실패했습니다. 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }, [canCreate, groupName, options, preview, resetPreview, selectedCustomerIds, token])

  return {
    queryText,
    contractStatus,
    changeContractStatus: (value: SmsCustomerContractScope) => {
      setContractStatus(value)
      resetPreview()
    },
    setQueryText,
    busy,
    error,
    setError,
    preview,
    groupName,
    setGroupName,
    sendableCustomers: partitioned.sendable,
    restrictedCustomers: partitioned.restricted,
    needsReviewCustomers: preview?.needsReviewCustomers ?? [],
    needsReviewCount: preview?.needsReviewCount ?? 0,
    medicalClassificationCounts: preview?.medicalClassificationCounts ?? null,
    selectedCount: selectedCustomerIds.length,
    canCreate,
    listOpen,
    setListOpen,
    listMode,
    setListMode,
    openCustomerList,
    excludedIds,
    runPreview,
    createGroup,
    toggleExclude,
    selectAllSendable,
    selectNoneSendable,
    resetPreview,
    prepareLegacyRecreate,
  }
}

export type SmsAiGroupState = ReturnType<typeof useSmsAiGroupState>
export type { SmsBulkSearchCustomer }