import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import {
  approveAiRecurringOccurrence,
  createAiRecurringRule,
  deleteAiRecurringRule,
  fetchAiRecurringOccurrences,
  fetchAiRecurringRules,
  previewAiRecurringRule,
  updateAiRecurringRule,
} from '../api/smsAiRecurringApi'
import { fetchSmsRecipientGroups, type SmsRecipientGroupApiRow } from '../api/smsRecipientGroupsApi'
import { fetchSmsSenders } from '../api/smsApi'
import type {
  AiRecurringConfig,
  AiRecurringOccurrenceHistory,
  AiRecurringPreview,
  AiRecurringRule,
  AiRecurringTargetType,
} from '../types/smsAiRecurringTypes'
import type { SmsSender } from '../types/sms.types'
import { validateAiRecurringKeywords } from '../utils/smsAiRecurringKeywords'
import {
  filterRecipientGroupsByTargetType,
  patchConfigForTargetTypeChange,
  recipientGroupTypeQuery,
} from '../utils/smsAiRecurringTargetGroups'

export type SmsAutomationSection = 'classic' | 'ai_recurring' | 'reference'

export function createDefaultAiRecurringConfig(): AiRecurringConfig {
  const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
  return {
    keywords: ['아침 인사'],
    keywordMode: 'rotate',
    style: 'greeting',
    length: 'short',
    extraInstructions: '친근하고 부담 없는 안부 인사를 발송 날짜와 시간에 맞게 작성해 주세요. 이전 문구와 다른 표현을 사용하고, 보험상품이나 영업 문구는 넣지 마세요.',
    scheduleType: 'weekly',
    sendTime: '10:00',
    weekdays: [1],
    monthDay: 1,
    intervalN: 1,
    anchorStartDate: today,
    startDate: today,
    endDate: null,
    sendMode: 'confirm',
    generationMode: 'keyword',
    referencePeriodDays: 30,
    targetType: 'manual_group',
    groupId: null,
    senderNumberId: 0,
    occurrenceIndex: 0,
  }
}

function readPublicError(e: unknown): string {
  if (e instanceof Error) {
    return e.message
  }
  return '요청에 실패했습니다.'
}

export function useSmsAiRecurringState() {
  const { token } = useAuth()
  const [section, setSection] = useState<SmsAutomationSection>('classic')
  const [rules, setRules] = useState<AiRecurringRule[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [ruleName, setRuleName] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [config, setRawConfig] = useState<AiRecurringConfig>(() => createDefaultAiRecurringConfig())
  const [preview, setPreview] = useState<AiRecurringPreview | null>(null)
  const [previewEditBody, setPreviewEditBody] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewActionLoading, setPreviewActionLoading] = useState(false)
  const [groups, setGroups] = useState<SmsRecipientGroupApiRow[]>([])
  const [groupsLoading, setGroupsLoading] = useState(false)
  const [senders, setSenders] = useState<SmsSender[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [occurrences, setOccurrences] = useState<AiRecurringOccurrenceHistory[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)

  const targetGroups = useMemo(
    () => filterRecipientGroupsByTargetType(groups, config.targetType),
    [groups, config.targetType],
  )

  const selectedTargetGroup = useMemo(
    () => targetGroups.find((g) => g.id === config.groupId) ?? null,
    [targetGroups, config.groupId],
  )

  const reload = useCallback(async () => {
    if (!token?.trim()) {
      setRules([])
      return
    }
    setLoading(true)
    setError(null)
    try {
      const rows = await fetchAiRecurringRules(token)
      setRules(rows)
    } catch (e) {
      setError(readPublicError(e))
    } finally {
      setLoading(false)
    }
  }, [token])

  const reloadGroupsForTarget = useCallback(
    async (targetType: AiRecurringTargetType) => {
      if (!token?.trim()) {
        setGroups([])
        return
      }
      const queryType = recipientGroupTypeQuery(targetType)
      if (!queryType) {
        setGroups([])
        return
      }
      setGroupsLoading(true)
      try {
        setGroups(await fetchSmsRecipientGroups(token, { type: queryType }))
      } catch {
        setGroups([])
      } finally {
        setGroupsLoading(false)
      }
    },
    [token],
  )

  useEffect(() => {
    if (section !== 'ai_recurring' || !token?.trim()) {
      return
    }
    void reload()
    void (async () => {
      try {
        const senderRows = await fetchSmsSenders(token)
        setSenders(senderRows.filter((s) => s.status === 'verified'))
      } catch {
        setSenders([])
      }
    })()
  }, [section, reload, token])

  useEffect(() => {
    if (section !== 'ai_recurring') {
      return
    }
    void reloadGroupsForTarget(config.targetType)
  }, [section, config.targetType, reloadGroupsForTarget])

  const setConfig = useCallback((patch: AiRecurringConfig | ((prev: AiRecurringConfig) => AiRecurringConfig)) => {
    setRawConfig((prev) => {
      const next = typeof patch === 'function' ? patch(prev) : patch
      return next
    })
  }, [])

  const setTargetType = useCallback((nextType: AiRecurringTargetType) => {
    setRawConfig((prev) => ({
      ...prev,
      ...patchConfigForTargetTypeChange(prev.targetType, nextType, prev.groupId),
    }))
  }, [])

  const selectRule = useCallback(
    (id: number | null) => {
      setSelectedId(id)
      setIsCreating(false)
      setPreview(null)
      setPreviewEditBody('')
      if (id == null) return
      const rule = rules.find((r) => r.id === id)
      if (!rule) return
      setRuleName(rule.ruleName)
      setIsActive(rule.isActive)
      setRawConfig({
        ...rule.aiRecurring,
        keywords: rule.aiRecurring.keywords.length ? rule.aiRecurring.keywords : [''],
      })
    },
    [rules],
  )

  const startCreate = useCallback(() => {
    setSelectedId(null)
    setIsCreating(true)
    setRuleName('')
    setIsActive(true)
    setRawConfig(createDefaultAiRecurringConfig())
    setPreview(null)
    setPreviewEditBody('')
    setError(null)
  }, [])

  const cancelEdit = useCallback(() => {
    if (isCreating) {
      setIsCreating(false)
      setSelectedId(null)
      setPreview(null)
      setPreviewEditBody('')
      setError(null)
      return
    }
    if (selectedId != null) {
      selectRule(selectedId)
    }
  }, [isCreating, selectRule, selectedId])

  const saveRule = useCallback(async () => {
    if (!token?.trim()) return
    const keywordCheck = validateAiRecurringKeywords(config.keywords)
    if (!keywordCheck.ok) {
      setError(keywordCheck.message)
      return
    }
    if (!ruleName.trim()) {
      setError('규칙 이름을 입력해 주세요.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const body = {
        ruleName: ruleName.trim(),
        isActive,
        aiRecurring: { ...config, keywords: keywordCheck.keywords },
      }
      if (isCreating) {
        const created = await createAiRecurringRule(token, body)
        setIsCreating(false)
        setSelectedId(created.id)
      } else if (selectedId) {
        await updateAiRecurringRule(token, selectedId, body)
      }
      setNotice('저장했습니다.')
      await reload()
    } catch (e) {
      setError(readPublicError(e))
    } finally {
      setSaving(false)
    }
  }, [token, config, ruleName, isActive, isCreating, selectedId, reload])

  const removeRule = useCallback(async () => {
    if (!token?.trim() || !selectedId) return
    setSaving(true)
    setError(null)
    try {
      await deleteAiRecurringRule(token, selectedId)
      setSelectedId(null)
      setIsCreating(false)
      setNotice('삭제했습니다. 발송 이력은 유지됩니다.')
      await reload()
    } catch (e) {
      setError(readPublicError(e))
    } finally {
      setSaving(false)
    }
  }, [token, selectedId, reload])

  const loadHistory = useCallback(async () => {
    if (!token?.trim() || !selectedId) return
    setHistoryLoading(true)
    setError(null)
    try {
      setOccurrences(await fetchAiRecurringOccurrences(token, selectedId))
      setHistoryOpen(true)
    } catch (e) {
      setError(readPublicError(e))
    } finally {
      setHistoryLoading(false)
    }
  }, [token, selectedId])

  const approveOccurrence = useCallback(
    async (occurrenceId: number, messageBody: string, simulated: boolean) => {
      if (!token?.trim()) return
      await approveAiRecurringOccurrence(token, occurrenceId, {
        messageBody,
        realSend: !simulated,
      })
      setNotice(simulated ? '모의 발송을 완료했습니다.' : '실발송을 요청했습니다.')
      await loadHistory()
    },
    [token, loadHistory],
  )

  const applyPreviewResult = useCallback((data: AiRecurringPreview) => {
    setPreview(data)
    setPreviewEditBody(data.generationError ? '' : data.messageBody)
  }, [])

  const loadPreview = useCallback(
    async (regenerate = false) => {
      if (!token?.trim() || !selectedId || previewLoading || previewActionLoading) return
      setPreviewLoading(true)
      setError(null)
      try {
        const data = await previewAiRecurringRule(token, selectedId, { regenerate, draftConfig: config })
        applyPreviewResult(data)
      } catch (e) {
        setError(readPublicError(e))
      } finally {
        setPreviewLoading(false)
      }
    },
    [token, selectedId, previewLoading, previewActionLoading, applyPreviewResult, config],
  )

  const validatePreviewBody = useCallback(async () => {
    if (!token?.trim() || !selectedId || previewActionLoading) return
    setPreviewActionLoading(true)
    setError(null)
    try {
      const data = await previewAiRecurringRule(token, selectedId, {
        messageBody: previewEditBody,
      })
      applyPreviewResult(data)
      setNotice('내용을 확인했습니다.')
    } catch (e) {
      setError(readPublicError(e))
    } finally {
      setPreviewActionLoading(false)
    }
  }, [token, selectedId, previewEditBody, previewActionLoading, applyPreviewResult])

  const pinPreviewForNextOccurrence = useCallback(async () => {
    if (!token?.trim() || !selectedId || previewActionLoading) return
    setPreviewActionLoading(true)
    setError(null)
    try {
      const data = await previewAiRecurringRule(token, selectedId, {
        messageBody: previewEditBody,
        pinNextOccurrenceBody: true,
      })
      applyPreviewResult(data)
      await reload()
      setNotice('다음 회차에 이 문구를 사용하도록 저장했습니다.')
    } catch (e) {
      setError(readPublicError(e))
    } finally {
      setPreviewActionLoading(false)
    }
  }, [token, selectedId, previewEditBody, previewActionLoading, applyPreviewResult, reload])

  return {
    section,
    setSection,
    rules,
    loading,
    saving,
    error,
    notice,
    selectedId,
    isCreating,
    ruleName,
    setRuleName,
    isActive,
    setIsActive,
    config,
    setConfig,
    setTargetType,
    preview,
    previewEditBody,
    setPreviewEditBody,
    previewLoading,
    previewActionLoading,
    selectRule,
    startCreate,
    cancelEdit,
    saveRule,
    removeRule,
    loadPreview,
    validatePreviewBody,
    pinPreviewForNextOccurrence,
    groups,
    targetGroups,
    selectedTargetGroup,
    groupsLoading,
    senders,
    historyOpen,
    setHistoryOpen,
    occurrences,
    historyLoading,
    loadHistory,
    approveOccurrence,
    clearNotice: () => setNotice(null),
    clearError: () => setError(null),
    reload,
  }
}