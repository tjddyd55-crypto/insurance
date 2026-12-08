import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { searchSmsBulkRecipients } from '../api/smsBulkRecipientsApi'
import {
  createSmsRecipientGroup,
  deleteSmsRecipientGroup,
  fetchSmsRecipientGroupMembers,
  fetchSmsRecipientGroups,
  type SmsRecipientGroupApiRow,
  updateSmsRecipientGroup,
} from '../api/smsRecipientGroupsApi'
import {
  EMPTY_SMS_BULK_FILTERS,
  type SmsBulkRecipientFilters,
  type SmsBulkSearchCustomer,
  type SmsRecipientGroupSummary,
  type SmsSelectedRecipient,
} from '../types/smsBulkRecipient.types'
import {
  buildAddResultMessage,
  buildCartAppendToGroupMessage,
  buildGroupAppendToCartMessage,
  summarizeSelectedRecipients,
} from '../utils/smsRecipientEligibility'
import { mergeCustomerIdsForGroup, mergeSmsRecipientSelections } from '../utils/smsRecipientSelection'
import { createSearchRequestSequencer } from '../utils/searchRequestSequencer'

export type SmsBulkRecipientViewFilter = 'all' | 'sendable' | 'excluded'
export type SmsBulkMobileTab = 'search' | 'selected' | 'groups'

export function useSmsBulkRecipientState() {
  const { token } = useAuth()
  const [filters, setFilters] = useState<SmsBulkRecipientFilters>({ ...EMPTY_SMS_BULK_FILTERS })
  const [searchResults, setSearchResults] = useState<SmsBulkSearchCustomer[]>([])
  const [searchTotalCount, setSearchTotalCount] = useState(0)
  const [selectedSearchIds, setSelectedSearchIds] = useState<Set<number>>(() => new Set())
  const [selectedCartIds, setSelectedCartIds] = useState<Set<number>>(() => new Set())
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<number>>(() => new Set())
  const [selectedGroupMemberIds, setSelectedGroupMemberIds] = useState<Set<number>>(() => new Set())
  const [selectedRecipients, setSelectedRecipients] = useState<SmsSelectedRecipient[]>([])
  const [recipientViewFilter, setRecipientViewFilter] = useState<SmsBulkRecipientViewFilter>('all')
  const [mobileTab, setMobileTab] = useState<SmsBulkMobileTab>('search')
  const [groups, setGroups] = useState<SmsRecipientGroupApiRow[]>([])
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null)
  const [groupMembers, setGroupMembers] = useState<SmsBulkSearchCustomer[]>([])
  const memberRequestRef = useRef(0)
  const activeGroupRef = useRef<number | null>(null)
  const [cartGroupSources, setCartGroupSources] = useState<{ id: number; name: string; customerIds: number[] }[]>([])
  const loadedGroupNames = useMemo(() => {
    const ids = new Set(selectedRecipients.map((row) => row.customerId))
    return cartGroupSources
      .filter((source) => source.customerIds.some((id) => ids.has(id)))
      .map((source) => groups.find((group) => group.id === source.id)?.name ?? source.name)
  }, [cartGroupSources, groups, selectedRecipients])

  // Prune provenance after removals so re-adding a searched customer does not revive an old source.
  useEffect(() => {
    const ids = new Set(selectedRecipients.map((row) => row.customerId))
    setCartGroupSources((prev) => prev.flatMap((source) => {
      const customerIds = source.customerIds.filter((id) => ids.has(id))
      return customerIds.length ? [{ ...source, customerIds }] : []
    }))
  }, [selectedRecipients])

  const [groupSearchQuery, setGroupSearchQuery] = useState('')
  const [searchBusy, setSearchBusy] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [groupActionBusy, setGroupActionBusy] = useState(false)
  const [actionNotice, setActionNoticeValue] = useState<string | null>(null)
  const [actionNoticeRevision, setActionNoticeRevision] = useState(0)
  // Repeated identical notices restart the local overlay toast's lifetime.
  const setActionNotice = useCallback((message: string | null) => {
    setActionNoticeValue(message)
    setActionNoticeRevision((revision) => revision + 1)
  }, [])
  const [groupSaveModalOpen, setGroupSaveModalOpen] = useState(false)
  const [newGroupModalOpen, setNewGroupModalOpen] = useState(false)
  const [groupEditModalOpen, setGroupEditModalOpen] = useState(false)
  const [groupCopyPreset, setGroupCopyPreset] = useState<{ name: string; description: string } | null>(null)

  const summary = useMemo(() => summarizeSelectedRecipients(selectedRecipients), [selectedRecipients])

  const visibleRecipients = useMemo(() => {
    if (recipientViewFilter === 'sendable') {
      return selectedRecipients.filter((r) => r.canSend)
    }
    if (recipientViewFilter === 'excluded') {
      return selectedRecipients.filter((r) => !r.canSend)
    }
    return selectedRecipients
  }, [recipientViewFilter, selectedRecipients])

  const sendableCustomerIds = useMemo(
    () => selectedRecipients.filter((r) => r.canSend).map((r) => r.customerId),
    [selectedRecipients],
  )

  const filteredGroups = useMemo(() => {
    const q = groupSearchQuery.trim().toLowerCase()
    if (!q) {
      return groups
    }
    return groups.filter(
      (group) =>
        group.name.toLowerCase().includes(q) ||
        group.description.toLowerCase().includes(q),
    )
  }, [groupSearchQuery, groups])

  const selectedGroup = useMemo(
    () => groups.find((group) => group.id === selectedGroupId) ?? null,
    [groups, selectedGroupId],
  )

  useEffect(() => {
    const valid = new Set(selectedRecipients.map((row) => row.customerId))
    setSelectedCartIds((prev) => {
      let changed = false
      const next = new Set<number>()
      for (const id of prev) {
        if (valid.has(id)) {
          next.add(id)
        } else {
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [selectedRecipients])

  useEffect(() => {
    const valid = new Set(groups.map((group) => group.id))
    setSelectedGroupIds((prev) => {
      let changed = false
      const next = new Set<number>()
      for (const id of prev) {
        if (valid.has(id)) {
          next.add(id)
        } else {
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [groups])

  useEffect(() => {
    const valid = new Set(groupMembers.map((row) => row.customerId))
    setSelectedGroupMemberIds((prev) => {
      let changed = false
      const next = new Set<number>()
      for (const id of prev) {
        if (valid.has(id)) {
          next.add(id)
        } else {
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [groupMembers])

  // runSearch 가 filters state 를 클로저로 잡으면 키 입력마다 함수 정체성이 바뀌어
  // mount 검색 effect 가 계속 재생성된다. 최신 filters 는 ref 로 읽어 정체성을 안정화한다.
  const filtersRef = useRef(filters)
  useEffect(() => {
    filtersRef.current = filters
  }, [filters])

  // 늦게 도착한 이전 검색 응답이 최신 응답(예: 초기화 결과)을 덮어쓰지 못하게 한다.
  const searchSequencerRef = useRef(createSearchRequestSequencer())

  const runSearch = useCallback(async (overrideFilters?: SmsBulkRecipientFilters) => {
    if (!token?.trim()) {
      return
    }
    const activeFilters = overrideFilters ?? filtersRef.current
    const requestId = searchSequencerRef.current.begin()
    setHasSearched(true)
    setSearchBusy(true)
    setActionNotice(null)
    try {
      const result = await searchSmsBulkRecipients(token, activeFilters)
      // 이 요청보다 최신 요청이 이미 시작됐다면 결과를 버린다(stale 응답 무시).
      if (!searchSequencerRef.current.isLatest(requestId)) {
        return
      }
      setSearchResults(result.customers)
      setSearchTotalCount(result.totalCount)
      setSelectedSearchIds(new Set())
    } catch (error) {
      if (!searchSequencerRef.current.isLatest(requestId)) {
        return
      }
      // 검색 실패 시 이전 결과가 남아 사용자를 혼동시키지 않도록 목록/카운트를 비운다.
      setSearchResults([])
      setSearchTotalCount(0)
      setSelectedSearchIds(new Set())
      setActionNotice(error instanceof Error ? error.message : '검색에 실패했습니다.')
    } finally {
      // stale 요청의 finally 는 busy 플래그를 건드리지 않는다(최신 요청만 로딩 상태 소유).
      if (searchSequencerRef.current.isLatest(requestId)) {
        setSearchBusy(false)
      }
    }
  }, [token])

  // [초기화]는 "검색 조건과 검색 결과를 모두 비우는" 동작이다. 전체 고객 재조회가 아니다.
  // 따라서 여기서 runSearch 를 호출하지 않는다(검색 API 요청을 보내지 않음).
  const resetFilters = useCallback(() => {
    const defaults = { ...EMPTY_SMS_BULK_FILTERS }
    // 진행 중이던 검색 응답이 나중에 도착해도 반영되지 않도록 요청 순번을 무효화한다.
    searchSequencerRef.current.begin()
    setFilters(defaults)
    filtersRef.current = defaults
    // 검색 조건/결과/선택/상태 메시지만 비운다.
    // (장바구니 selectedRecipients / 그룹 선택 selectedGroupId 는 건드리지 않아 유지된다.)
    setSelectedSearchIds(new Set())
    setSearchResults([])
    setSearchTotalCount(0)
    setSearchBusy(false)
    setActionNotice(null)
    setHasSearched(false)
  }, [])

  const toggleSearchCustomer = useCallback((customerId: number) => {
    setSelectedSearchIds((prev) => {
      const next = new Set(prev)
      if (next.has(customerId)) {
        next.delete(customerId)
      } else {
        next.add(customerId)
      }
      return next
    })
  }, [])

  const selectAllSearchResults = useCallback(() => {
    setSelectedSearchIds(new Set(searchResults.map((row) => row.customerId)))
  }, [searchResults])

  const clearSearchSelection = useCallback(() => {
    setSelectedSearchIds(new Set())
  }, [])

  const addSelectedToRecipients = useCallback(() => {
    const incoming = searchResults.filter((row) => selectedSearchIds.has(row.customerId))
    const { recipients, result } = mergeSmsRecipientSelections(selectedRecipients, incoming)
    setSelectedRecipients(recipients)
    setSelectedSearchIds(new Set())
    setActionNotice(buildAddResultMessage(result.addedCount, result.skipped))
    setMobileTab('selected')
  }, [searchResults, selectedRecipients, selectedSearchIds])

  const toggleCartCustomer = useCallback((customerId: number) => {
    setSelectedCartIds((prev) => {
      const next = new Set(prev)
      if (next.has(customerId)) {
        next.delete(customerId)
      } else {
        next.add(customerId)
      }
      return next
    })
  }, [])

  const selectAllVisibleCart = useCallback(() => {
    setSelectedCartIds(new Set(visibleRecipients.map((row) => row.customerId)))
  }, [visibleRecipients])

  const clearCartSelection = useCallback(() => {
    setSelectedCartIds(new Set())
  }, [])

  const removeSelectedRecipients = useCallback(() => {
    const removeCount = selectedCartIds.size
    if (removeCount === 0) {
      return
    }
    setSelectedRecipients((prev) => prev.filter((row) => !selectedCartIds.has(row.customerId)))
    setSelectedCartIds(new Set())
    setActionNotice(`${removeCount}명을 선택 대상에서 제거했습니다.`)
  }, [selectedCartIds])

  const removeRecipient = useCallback((customerId: number) => {
    setSelectedRecipients((prev) => prev.filter((row) => row.customerId !== customerId))
    setSelectedCartIds((prev) => {
      if (!prev.has(customerId)) {
        return prev
      }
      const next = new Set(prev)
      next.delete(customerId)
      return next
    })
  }, [])

  const clearRecipients = useCallback(() => {
    setSelectedRecipients([])
    setCartGroupSources([])
    memberRequestRef.current += 1
    setGroupActionBusy(false)
    setSelectedCartIds(new Set())
    setActionNotice(null)
  }, [])

  const reloadGroups = useCallback(async () => {
    if (!token?.trim()) {
      return
    }
    const rows = await fetchSmsRecipientGroups(token)
    setGroups(rows)
    if (selectedGroupId != null && !rows.some((row) => row.id === selectedGroupId)) {
      activeGroupRef.current = null
      memberRequestRef.current += 1
      setSelectedGroupId(null)
      setGroupMembers([])
    }
  }, [selectedGroupId, token])

  const loadGroupMembers = useCallback(
    async (groupId: number, select = false) => {
      if (!token?.trim()) return
      if (select) {
        activeGroupRef.current = groupId
        setSelectedGroupId(groupId)
        setGroupMembers([])
        setSelectedGroupMemberIds(new Set())
      }
      // A refresh from an older management action must not replace the latest selection.
      if (activeGroupRef.current !== groupId) return
      const requestId = ++memberRequestRef.current
      setGroupActionBusy(true)
      try {
        const data = await fetchSmsRecipientGroupMembers(token, groupId)
        if (requestId !== memberRequestRef.current) return
        setGroupMembers(data.customers)
        return data
      } catch (error) {
        if (requestId !== memberRequestRef.current) return
        throw error
      } finally {
        if (requestId === memberRequestRef.current) setGroupActionBusy(false)
      }
    },
    [token],
  )

  const toggleGroupSelection = useCallback((groupId: number) => {
    setSelectedGroupIds((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) {
        next.delete(groupId)
      } else {
        next.add(groupId)
      }
      return next
    })
  }, [])

  const selectAllFilteredGroups = useCallback(() => {
    setSelectedGroupIds(new Set(filteredGroups.map((group) => group.id)))
  }, [filteredGroups])

  const clearGroupSelection = useCallback(() => {
    setSelectedGroupIds(new Set())
  }, [])

  const removeSelectedGroups = useCallback(async () => {
    if (!token?.trim() || selectedGroupIds.size === 0) {
      return false
    }
    const ids = Array.from(selectedGroupIds)
    setGroupActionBusy(true)
    try {
      for (const groupId of ids) {
        await deleteSmsRecipientGroup(token, groupId)
      }
      if (selectedGroupId != null && ids.includes(selectedGroupId)) {
        activeGroupRef.current = null
        memberRequestRef.current += 1
        setSelectedGroupId(null)
        setGroupMembers([])
        setSelectedGroupMemberIds(new Set())
      }
      setSelectedGroupIds(new Set())
      setActionNotice(`${ids.length}개 그룹을 삭제했습니다.`)
      await reloadGroups()
      return true
    } finally {
      setGroupActionBusy(false)
    }
  }, [reloadGroups, selectedGroupId, selectedGroupIds, token])

  const toggleGroupMemberSelection = useCallback((customerId: number) => {
    setSelectedGroupMemberIds((prev) => {
      const next = new Set(prev)
      if (next.has(customerId)) {
        next.delete(customerId)
      } else {
        next.add(customerId)
      }
      return next
    })
  }, [])

  const selectAllGroupMembers = useCallback(() => {
    setSelectedGroupMemberIds(new Set(groupMembers.map((row) => row.customerId)))
  }, [groupMembers])

  const clearGroupMemberSelection = useCallback(() => {
    setSelectedGroupMemberIds(new Set())
  }, [])

  const removeSelectedGroupMembers = useCallback(
    async (groupId: number) => {
      if (!token?.trim() || selectedGroupMemberIds.size === 0) {
        return false
      }
      const removeCount = selectedGroupMemberIds.size
      setGroupActionBusy(true)
      try {
        const nextIds = groupMembers
          .filter((row) => !selectedGroupMemberIds.has(row.customerId))
          .map((row) => row.customerId)
        await updateSmsRecipientGroup(token, groupId, { customerIds: nextIds })
        setSelectedGroupMemberIds(new Set())
        setActionNotice(`${removeCount}명을 그룹에서 제거했습니다.`)
        await reloadGroups()
        await loadGroupMembers(groupId)
        return true
      } finally {
        setGroupActionBusy(false)
      }
    },
    [groupMembers, loadGroupMembers, reloadGroups, selectedGroupMemberIds, token],
  )

  const selectGroup = useCallback(
    async (groupId: number) => {
      await loadGroupMembers(groupId, true)
    },
    [loadGroupMembers],
  )

  const saveGroupFromCart = useCallback(
    async (input: { name: string; description: string }) => {
      if (!token?.trim()) {
        return
      }
      setGroupActionBusy(true)
      try {
        await createSmsRecipientGroup(token, {
          name: input.name,
          description: input.description,
          customerIds: selectedRecipients.map((r) => r.customerId),
        })
        setGroupSaveModalOpen(false)
        setActionNotice('그룹을 저장했습니다.')
        await reloadGroups()
      } finally {
        setGroupActionBusy(false)
      }
    },
    [reloadGroups, selectedRecipients, token],
  )

  const createGroup = useCallback(
    async (input: { name: string; description: string; mode: 'empty' | 'from_cart' }) => {
      if (!token?.trim()) {
        return
      }
      setGroupActionBusy(true)
      try {
        const customerIds =
          input.mode === 'from_cart' ? selectedRecipients.map((r) => r.customerId) : []
        const created = await createSmsRecipientGroup(token, {
          name: input.name,
          description: input.description,
          customerIds,
        })
        setNewGroupModalOpen(false)
        setGroupCopyPreset(null)
        setActionNotice(
          input.mode === 'from_cart'
            ? `그룹 "${created.name}"을(를) 현재 선택 대상 ${customerIds.length}명으로 만들었습니다.`
            : `빈 그룹 "${created.name}"을(를) 만들었습니다.`,
        )
        await reloadGroups()
        await selectGroup(created.id)
        setMobileTab('groups')
      } finally {
        setGroupActionBusy(false)
      }
    },
    [reloadGroups, selectGroup, selectedRecipients, token],
  )

  const recordGroupSource = useCallback((groupId: number, customers: SmsBulkSearchCustomer[], replace: boolean) => {
    const source = {
      id: groupId,
      name: groups.find((group) => group.id === groupId)?.name ?? String(groupId),
      customerIds: customers.map((row) => row.customerId),
    }
    setCartGroupSources((prev) => replace ? [source] : [
      ...prev.filter((entry) => entry.id !== groupId),
      { ...source, customerIds: [...new Set([
        ...(prev.find((entry) => entry.id === groupId)?.customerIds ?? []),
        ...source.customerIds,
      ])] },
    ])
  }, [groups])

  const appendGroupToCart = useCallback(
    async (groupId: number) => {
      const data = await loadGroupMembers(groupId, true)
      if (!data) return
      setSelectedRecipients((prev) => mergeSmsRecipientSelections(prev, data.customers).recipients)
      const { result } = mergeSmsRecipientSelections(selectedRecipients, data.customers)
      recordGroupSource(groupId, data.customers, false)
      setActionNotice(buildGroupAppendToCartMessage(data.customers.length, result.addedCount, result.skipped))
      setMobileTab('selected')
    },
    [loadGroupMembers, recordGroupSource, selectedRecipients],
  )

  const replaceCartWithGroup = useCallback(
    async (groupId: number) => {
      const data = await loadGroupMembers(groupId, true)
      if (!data) return false
      setSelectedRecipients(data.customers)
      recordGroupSource(groupId, data.customers, true)
      setActionNotice(`그룹 고객 ${data.customers.length}명으로 장바구니를 교체했습니다.`)
      setMobileTab('selected')
      return true
    },
    [loadGroupMembers, recordGroupSource],
  )

  // Search additions update only the saved group; cart contents and checks stay intact.
  const appendCustomersToGroup = useCallback(
    async (groupId: number, customerIds: number[]) => {
      if (!token?.trim() || customerIds.length === 0) return false
      setGroupActionBusy(true)
      try {
        const data = await fetchSmsRecipientGroupMembers(token, groupId)
        const ids = [...new Set(customerIds)]
        const { mergedIds, addedCount, alreadyInGroup } = mergeCustomerIdsForGroup(data.customerIds, ids)
        await updateSmsRecipientGroup(token, groupId, { customerIds: mergedIds })
        await reloadGroups()
        await loadGroupMembers(groupId)
        setActionNotice(buildCartAppendToGroupMessage(ids.length, addedCount, alreadyInGroup))
        return true
      } catch (error) {
        setActionNotice(error instanceof Error ? error.message : '구성원 추가에 실패했습니다.')
        return false
      } finally {
        setGroupActionBusy(false)
      }
    },
    [loadGroupMembers, reloadGroups, token, setActionNotice],
  )

  const appendCartToGroup = useCallback(
    async (groupId: number) => {
      if (!token?.trim() || selectedCartIds.size === 0) {
        return
      }
      setGroupActionBusy(true)
      try {
        const data = await fetchSmsRecipientGroupMembers(token, groupId)
        const checkedIds = selectedRecipients
          .filter((row) => selectedCartIds.has(row.customerId))
          .map((row) => row.customerId)
        const { mergedIds, addedCount, alreadyInGroup } = mergeCustomerIdsForGroup(data.customerIds, checkedIds)
        await updateSmsRecipientGroup(token, groupId, { customerIds: mergedIds })
        setSelectedCartIds(new Set())
        setActionNotice(buildCartAppendToGroupMessage(checkedIds.length, addedCount, alreadyInGroup))
        await reloadGroups()
        await loadGroupMembers(groupId)
      } finally {
        setGroupActionBusy(false)
      }
    },
    [loadGroupMembers, reloadGroups, selectedCartIds, selectedRecipients, token],
  )

  const replaceGroupWithCart = useCallback(
    async (groupId: number) => {
      if (!token?.trim()) {
        return false
      }
      setGroupActionBusy(true)
      try {
        const customerIds = selectedRecipients.map((r) => r.customerId)
        await updateSmsRecipientGroup(token, groupId, { customerIds })
        setActionNotice(`그룹 구성원을 현재 선택 대상 ${customerIds.length}명으로 교체했습니다.`)
        await reloadGroups()
        await loadGroupMembers(groupId)
        return true
      } finally {
        setGroupActionBusy(false)
      }
    },
    [loadGroupMembers, reloadGroups, selectedRecipients, token],
  )

  const updateGroupMeta = useCallback(
    async (groupId: number, input: { name: string; description: string }) => {
      if (!token?.trim()) {
        return
      }
      setGroupActionBusy(true)
      try {
        await updateSmsRecipientGroup(token, groupId, {
          name: input.name,
          description: input.description,
        })
        setGroupEditModalOpen(false)
        setActionNotice('그룹 정보를 수정했습니다.')
        await reloadGroups()
      } finally {
        setGroupActionBusy(false)
      }
    },
    [reloadGroups, token],
  )

  const removeGroupMember = useCallback(
    async (groupId: number, customerId: number) => {
      if (!token?.trim()) {
        return
      }
      setGroupActionBusy(true)
      try {
        const nextIds = groupMembers
          .map((row) => row.customerId)
          .filter((id) => id !== customerId)
        await updateSmsRecipientGroup(token, groupId, { customerIds: nextIds })
        setActionNotice('그룹 구성원을 제거했습니다.')
        await reloadGroups()
        await loadGroupMembers(groupId)
      } finally {
        setGroupActionBusy(false)
      }
    },
    [groupMembers, loadGroupMembers, reloadGroups, token],
  )

  const copyGroupToDraft = useCallback(
    async (groupId: number) => {
      if (!token?.trim()) {
        return
      }
      const group = groups.find((row) => row.id === groupId)
      if (!group) {
        return
      }
      setGroupActionBusy(true)
      try {
        const data = await fetchSmsRecipientGroupMembers(token, groupId)
        const { recipients } = mergeSmsRecipientSelections([], data.customers)
        setSelectedRecipients(recipients)
        recordGroupSource(groupId, recipients, true)
        setGroupCopyPreset({
          name: `${group.name} 복사본`,
          description: group.description,
        })
        setNewGroupModalOpen(true)
        setMobileTab('selected')
        setActionNotice(
          `"${group.name}" 그룹을 복사 초안으로 불러왔습니다. 구성원을 수정한 뒤 저장하면 새 그룹이 생성됩니다.`,
        )
      } finally {
        setGroupActionBusy(false)
      }
    },
    [groups, recordGroupSource, token],
  )

  const removeGroup = useCallback(
    async (groupId: number) => {
      if (!token?.trim()) {
        return false
      }
      setGroupActionBusy(true)
      try {
        await deleteSmsRecipientGroup(token, groupId)
        if (selectedGroupId === groupId) {
          activeGroupRef.current = null
          memberRequestRef.current += 1
          setSelectedGroupId(null)
          setGroupMembers([])
        }
        setActionNotice('그룹을 삭제했습니다.')
        await reloadGroups()
        return true
      } finally {
        setGroupActionBusy(false)
      }
    },
    [reloadGroups, selectedGroupId, token],
  )

  return {
    filters,
    setFilters,
    searchResults,
    searchTotalCount,
    selectedSearchIds,
    selectedCartIds,
    selectedGroupIds,
    selectedGroupMemberIds,
    selectedRecipients,
    visibleRecipients,
    loadedGroupNames,
    recipientViewFilter,
    setRecipientViewFilter,
    mobileTab,
    setMobileTab,
    groups,
    filteredGroups,
    selectedGroupId,
    selectedGroup,
    groupMembers,
    groupSearchQuery,
    setGroupSearchQuery,
    searchBusy,
    hasSearched,
    groupActionBusy,
    actionNotice,
    actionNoticeRevision,
    setActionNotice,
    groupSaveModalOpen,
    setGroupSaveModalOpen,
    newGroupModalOpen,
    setNewGroupModalOpen,
    groupEditModalOpen,
    setGroupEditModalOpen,
    groupCopyPreset,
    setGroupCopyPreset,
    summary,
    sendableCustomerIds,
    runSearch,
    resetFilters,
    toggleSearchCustomer,
    selectAllSearchResults,
    clearSearchSelection,
    addSelectedToRecipients,
    toggleCartCustomer,
    selectAllVisibleCart,
    clearCartSelection,
    removeSelectedRecipients,
    removeRecipient,
    clearRecipients,
    toggleGroupSelection,
    selectAllFilteredGroups,
    clearGroupSelection,
    removeSelectedGroups,
    toggleGroupMemberSelection,
    selectAllGroupMembers,
    clearGroupMemberSelection,
    removeSelectedGroupMembers,
    reloadGroups,
    selectGroup,
    saveGroupFromCart,
    createGroup,
    appendGroupToCart,
    replaceCartWithGroup,
    appendCartToGroup,
    appendCustomersToGroup,
    replaceGroupWithCart,
    updateGroupMeta,
    copyGroupToDraft,
    removeGroupMember,
    removeGroup,
  }
}

export type SmsBulkRecipientState = ReturnType<typeof useSmsBulkRecipientState>
