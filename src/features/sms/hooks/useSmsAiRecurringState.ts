import { useCallback, useEffect, useState } from 'react'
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
import { fetchSmsRecipientGroups } from '../api/smsRecipientGroupsApi'
import { fetchSmsSenders } from '../api/smsApi'
import type {
  AiRecurringConfig,
  AiRecurringOccurrenceHistory,
  AiRecurringPreview,
  AiRecurringRule,
} from '../types/smsAiRecurringTypes'
import type { SmsSender } from '../types/sms.types'
import type { SmsRecipientGroupSummary } from '../types/smsBulkRecipient.types'

export type SmsAutomationSection = 'classic' | 'ai_recurring' | 'reference'

export function createDefaultAiRecurringConfig(): AiRecurringConfig {
  const today = new Date().toISOString().slice(0, 10)
  return {
    keywords: ['', '', '', ''],
    keywordMode: 'rotate',
    style: 'friendly',
    length: 'normal',
    extraInstructions: null,
    scheduleType: 'weekly',
    sendTime: '10:00',
    weekdays: [1],
    monthDay: 1,
    intervalN: 1,
    anchorStartDate: today,
    startDate: today,
    endDate: null,
    sendMode: 'confirm',
    generationMode: 'mixed',
    referencePeriodDays: 30,
    targetType: 'manual_group',
    groupId: null,
    senderNumberId: 0,
    occurrenceIndex: 0,
  }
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
  const [config, setConfig] = useState<AiRecurringConfig>(() => createDefaultAiRecurringConfig())
  const [preview, setPreview] = useState<AiRecurringPreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [groups, setGroups] = useState<SmsRecipientGroupSummary[]>([])
  const [senders, setSenders] = useState<SmsSender[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [occurrences, setOccurrences] = useState<AiRecurringOccurrenceHistory[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)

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
      setError(e instanceof Error ? e.message : '목록을 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (section !== 'ai_recurring' || !token?.trim()) {
      return
    }
    void reload()
    void (async () => {
      try {
        const [groupRows, senderRows] = await Promise.all([
          fetchSmsRecipientGroups(token),
          fetchSmsSenders(token),
        ])
        setGroups(groupRows)
        setSenders(senderRows.filter((s) => s.status === 'verified'))
      } catch {
        setGroups([])
        setSenders([])
      }
    })()
  }, [section, reload, token])

  const selectRule = useCallback(
    (id: number | null) => {
      setSelectedId(id)
      setIsCreating(false)
      setPreview(null)
      if (id == null) return
      const rule = rules.find((r) => r.id === id)
      if (!rule) return
      setRuleName(rule.ruleName)
      setIsActive(rule.isActive)
      setConfig({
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
    setConfig(createDefaultAiRecurringConfig())
    setPreview(null)
  }, [])

  const saveRule = useCallback(async () => {
    if (!token?.trim()) return
    const keywords = config.keywords.map((k) => k.trim()).filter(Boolean)
    if (!ruleName.trim() || keywords.length === 0) {
      setError('이름과 키워드(최소 1개)를 입력해 주세요.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const body = {
        ruleName: ruleName.trim(),
        isActive,
        aiRecurring: { ...config, keywords },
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
      setError(e instanceof Error ? e.message : '저장에 실패했습니다.')
    } finally {
      setSaving(false)
    }
  }, [token, config, ruleName, isActive, isCreating, selectedId, reload])

  const removeRule = useCallback(async () => {
    if (!token?.trim() || !selectedId) return
    setSaving(true)
    try {
      await deleteAiRecurringRule(token, selectedId)
      setSelectedId(null)
      setNotice('삭제했습니다. 발송 이력은 유지됩니다.')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '삭제에 실패했습니다.')
    } finally {
      setSaving(false)
    }
  }, [token, selectedId, reload])

  const loadHistory = useCallback(async () => {
    if (!token?.trim() || !selectedId) return
    setHistoryLoading(true)
    try {
      setOccurrences(await fetchAiRecurringOccurrences(token, selectedId))
      setHistoryOpen(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : '이력 조회에 실패했습니다.')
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

  const loadPreview = useCallback(async () => {
    if (!token?.trim() || !selectedId) return
    setPreviewLoading(true)
    try {
      const data = await previewAiRecurringRule(token, selectedId)
      setPreview(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : '미리보기 생성에 실패했습니다.')
    } finally {
      setPreviewLoading(false)
    }
  }, [token, selectedId])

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
    preview,
    previewLoading,
    selectRule,
    startCreate,
    saveRule,
    removeRule,
    loadPreview,
    groups,
    senders,
    historyOpen,
    setHistoryOpen,
    occurrences,
    historyLoading,
    loadHistory,
    approveOccurrence,
    clearNotice: () => setNotice(null),
    reload,
  }
}