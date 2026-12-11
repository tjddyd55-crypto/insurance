import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import {
  addSmsOptOut,
  cancelSmsCampaign,
  createSmsCampaign,
  createSmsTemplate,
  deleteSmsSettings,
  deleteSmsTemplate,
  updateSmsTemplate,
  fetchSmsBalance,
  fetchSmsCampaigns,
  fetchSmsCampaignProgress,
  fetchSmsHistory,
  fetchSmsCampaignRecipients,
  fetchSmsOptOuts,
  fetchSmsSenders,
  fetchSmsSettings,
  fetchSmsTemplates,
  previewSmsCampaign,
  removeSmsOptOut,
  saveSmsSettings,
  sendSingleSms,
  sendSmsCampaign,
  testSmsSend,
} from '../api/smsApi'
import { ApiError } from '../../../lib/apiClient'
import {
  EMPTY_SMS_SETTINGS,
  normalizeSmsSettings,
  type SmsCampaignPreview,
  type SmsCampaignProgress,
  type SmsCampaignSummary,
  type SmsModuleTab,
  type SmsOptOut,
  type SmsSender,
  type SmsSettings,
  type SmsTemplate,
} from '../types/sms.types'
import type { SmsPreviewAttachment } from '../utils/smsMessageMeta'

export type SmsModuleState = ReturnType<typeof useSmsModuleState>

export type SmsModuleViewProps = SmsModuleState & {
  sendMode: 'immediate' | 'reserved'
  navigateToSend: (options?: { mode?: 'immediate' | 'reserved' }) => void
}

const AUTH_REQUIRED_MESSAGE = '로그인이 필요합니다. 다시 로그인해 주세요.'

export function useSmsModuleState(initialTab: SmsModuleTab = 'send') {
  const { token } = useAuth()
  const [tab, setTab] = useState<SmsModuleTab>(initialTab)

  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [authRequired, setAuthRequired] = useState(false)
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const [moduleDisabled, setModuleDisabled] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const [settings, setSettings] = useState<SmsSettings | null>(null)
  const [senders, setSenders] = useState<SmsSender[]>([])
  const [templates, setTemplates] = useState<SmsTemplate[]>([])
  const [history, setHistory] = useState<SmsCampaignSummary[]>([])
  const [campaigns, setCampaigns] = useState<SmsCampaignSummary[]>([])
  const [optOuts, setOptOuts] = useState<SmsOptOut[]>([])
  const [balanceText, setBalanceText] = useState<string | null>(null)
  const [preview, setPreview] = useState<SmsCampaignPreview | null>(null)
  const [previewAcknowledged, setPreviewAcknowledged] = useState(false)
  const previewSignature = useRef('')
  const sendingRef = useRef(false)
  const [progressCampaignId, setProgressCampaignId] = useState<number | null>(null)
  const [sendPreparing, setSendPreparing] = useState(false)
  const [sendProgress, setSendProgress] = useState<SmsCampaignProgress | null>(null)
  const [progressWarning, setProgressWarning] = useState('')
  const [sendRequestUncertain, setSendRequestUncertain] = useState(false)
  const progressOwner = useRef(token)
  useEffect(() => {
    if (progressOwner.current === token) return
    progressOwner.current = token
    setCampaigns([])
    setProgressCampaignId(null)
    setSendPreparing(false)
    setSendProgress(null)
    setProgressWarning('')
    setSendRequestUncertain(false)
  }, [token])

  useEffect(() => {
    if (!token || loading || progressCampaignId !== null || sendPreparing || sendingRef.current) return
    const active = campaigns.find(c => c.status === 'sending')
    if (active) {
      setSendProgress(null)
      setProgressCampaignId(active.id)
    }
  }, [token, campaigns, progressCampaignId, sendPreparing, loading])

  useEffect(() => {
    if (progressCampaignId === null || !token) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = async () => {
      try {
        const data = await fetchSmsCampaignProgress(token, progressCampaignId)
        if (!live) return
        setSendProgress(data)
        setProgressWarning('')
        if (['completed', 'failed', 'canceled'].includes(data.status)) {
          setSendRequestUncertain(false)
          setCampaigns(prev => prev.map(c => c.id === data.id ? {
            ...c, status: data.status, successCount: data.acceptedCount,
            failCount: data.failedCount, skippedCount: data.excludedCount,
          } : c))
          return
        }
      } catch {
        if (!live) return
        setProgressWarning('진행 상태를 다시 조회하고 있습니다. 중복 발송하지 마세요.')
      }
      if (live) timer = setTimeout(refresh, 2000)
    }
    void refresh()
    return () => { live = false; if (timer !== undefined) clearTimeout(timer) }
  }, [token, progressCampaignId])

  const dismissSendProgress = useCallback(() => {
    setProgressCampaignId(null)
    setSendProgress(null)
    setProgressWarning('')
    setSendRequestUncertain(false)
  }, [])
  const [retryTarget, setRetryTarget] = useState<{ campaignId: number; customerIds: number[] } | null>(null)

  const [settingsForm, setSettingsForm] = useState({
    aligoUserIdChange: '',
    apiKeyChange: '',
    defaultSenderChange: '',
    adDisplayNameChange: '',
    testReceiver: '',
    testMessage: 'CRM 문자 연동 테스트입니다.',
  })

  const [sendForm, setSendForm] = useState({
    senderNumber: '',
    receiver: '',
    message: '',
    messageType: 'info' as 'info' | 'ad',
    imageAttachment: null as SmsPreviewAttachment,
  })

  const [bulkForm, setBulkForm] = useState({
    title: '단체문자',
    senderNumber: '',
    message: '',
    customerIdsText: '',
    scheduledAt: '',
    messageType: 'info' as 'info' | 'ad',
    imageAttachment: null as SmsPreviewAttachment,
  })

  const [templateForm, setTemplateForm] = useState({
    title: '',
    message: '',
    messageType: 'info' as 'info' | 'ad',
    imageAttachment: null as SmsPreviewAttachment,
  })

  const [optOutForm, setOptOutForm] = useState({ phone: '', reason: '' })

  const verifiedSenders = useMemo(
    () => senders.filter((s) => s.status === 'verified'),
    [senders],
  )

  const reloadCore = useCallback(async () => {
    setLoading(true)
    setError(null)
    setAuthRequired(false)
    setSettingsLoaded(false)
    setModuleDisabled(false)
    if (!token?.trim()) {
      setSettings(null)
      setSenders([])
      setTemplates([])
      setHistory([])
      setCampaigns([])
      setOptOuts([])
      setAuthRequired(true)
      setError(AUTH_REQUIRED_MESSAGE)
      setLoading(false)
      return
    }
    try {
      const [settingsRes, sendersRes, templatesRes, historyRes, campaignsRes, optOutsRes] =
        await Promise.all([
          fetchSmsSettings(token),
          fetchSmsSenders(token),
          fetchSmsTemplates(token),
          fetchSmsHistory(token),
          fetchSmsCampaigns(token),
          fetchSmsOptOuts(token),
        ])
      const normalizedSettings = normalizeSmsSettings(settingsRes)
      const normalizedSenders = Array.isArray(sendersRes) ? sendersRes : []
      setSettings(normalizedSettings)
      setSettingsLoaded(true)
      setSenders(normalizedSenders)
      setTemplates(Array.isArray(templatesRes) ? templatesRes : [])
      setHistory(Array.isArray(historyRes) ? historyRes : [])
      setCampaigns(Array.isArray(campaignsRes) ? campaignsRes : [])
      setOptOuts(Array.isArray(optOutsRes) ? optOutsRes : [])
      setSettingsForm((prev) => ({
        ...prev,
        aligoUserIdChange: '',
        apiKeyChange: '',
        defaultSenderChange: '',
        adDisplayNameChange: '',
      }))
      const defaultSender =
        normalizedSenders.find((s) => s.isDefault && s.status === 'verified')?.senderNumber ??
        normalizedSenders.find((s) => s.status === 'verified')?.senderNumber ??
        normalizedSettings.defaultSender ??
        ''
      setSendForm((prev) => ({ ...prev, senderNumber: prev.senderNumber || defaultSender }))
      setBulkForm((prev) => ({ ...prev, senderNumber: prev.senderNumber || defaultSender }))
    } catch (e) {
      if (e instanceof ApiError && e.code === 'sms_module_disabled') {
        setModuleDisabled(true)
        setSettings({ ...EMPTY_SMS_SETTINGS, moduleEnabled: false })
        setSettingsLoaded(true)
        setSenders([])
        setTemplates([])
        setHistory([])
        setCampaigns([])
        setOptOuts([])
        setError(null)
      } else if (e instanceof ApiError && e.status === 401) {
        setAuthRequired(true)
        setSettings(null)
        setSenders([])
        setTemplates([])
        setHistory([])
        setCampaigns([])
        setOptOuts([])
        setError(AUTH_REQUIRED_MESSAGE)
      } else {
        setSettings(null)
        setError(e instanceof Error ? e.message : '문자 데이터를 불러오지 못했습니다.')
      }
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void reloadCore()
  }, [reloadCore])

  const runBusy = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : '요청 처리에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }, [])

  const handleSaveSettings = useCallback(async () => {
    await runBusy(async () => {
      const aligoUserId =
        settingsForm.aligoUserIdChange.trim() || settings?.aligoUserId?.trim() || ''
      const defaultSender =
        settingsForm.defaultSenderChange.trim() || settings?.defaultSender?.trim() || ''
      const apiKey = settingsForm.apiKeyChange.trim() || undefined
      const adDisplayName = settingsForm.adDisplayNameChange.trim() || undefined

      if (!aligoUserId) {
        throw new Error('알리고 아이디를 입력해 주세요.')
      }
      if (!defaultSender) {
        throw new Error('알리고에 등록된 발신번호를 입력해 주세요.')
      }
      if (!settings?.configured && !apiKey) {
        throw new Error('API Key를 입력해 주세요.')
      }

      const saved = await saveSmsSettings(token, {
        aligoUserId,
        apiKey,
        defaultSender,
        adDisplayName,
      })
      setSettings(saved)
      setSettingsLoaded(true)
      setSettingsForm((prev) => ({
        ...prev,
        aligoUserIdChange: '',
        apiKeyChange: '',
        defaultSenderChange: '',
        adDisplayNameChange: '',
      }))
      setNotice('알리고 연동 설정과 기본 발신번호가 저장되었습니다.')
      await reloadCore()
    })
  }, [runBusy, settingsForm, settings, reloadCore, token])

  const handleDeleteSettings = useCallback(async () => {
    await runBusy(async () => {
      const saved = await deleteSmsSettings(token)
      setSettings(saved)
      setSettingsLoaded(true)
      setNotice('알리고 연동을 해제했습니다.')
      await reloadCore()
    })
  }, [runBusy, reloadCore, token])

  const handleTestSend = useCallback(async () => {
    await runBusy(async () => {
      const sender =
        settings?.defaultSender?.trim() ||
        settingsForm.defaultSenderChange.trim() ||
        sendForm.senderNumber
      const result = await testSmsSend(token, {
        senderNumber: sender,
        receiver: settingsForm.testReceiver.trim(),
        message: settingsForm.testMessage.trim(),
      })
      if (!result.success) {
        throw new Error(result.errorMessage ?? '테스트 발송에 실패했습니다.')
      }
      setNotice(
        (result as { notice?: string }).notice ??
          ((result as { verifiedApplied?: boolean }).verifiedApplied
            ? '테스트 발송에 성공했습니다. 발신번호가 검증 상태로 변경되었습니다.'
            : '테스트 발송 결과를 저장했습니다. mock/testmode는 verified 처리되지 않습니다.'),
      )
      await reloadCore()
    })
  }, [runBusy, settingsForm, settings, sendForm.senderNumber, reloadCore, token])

  const handleFetchBalance = useCallback(async () => {
    await runBusy(async () => {
      const result = await fetchSmsBalance(token)
      if (!result.success) {
        throw new Error(
          result.errorMessage ??
            '잔액 조회에 실패했습니다. API Key, 서버 IP 등록, 알리고 계정 상태를 확인해 주세요.',
        )
      }
      setBalanceText(result.balanceText ?? '(단문) 0건 (장문) 0건 (그림) 0건')
    })
  }, [runBusy, token])

  const handleSendSingle = useCallback(async () => {
    await runBusy(async () => {
      const result = await sendSingleSms(token, {
        senderNumber: sendForm.senderNumber,
        receiver: sendForm.receiver,
        message: sendForm.message,
        messageType: sendForm.messageType,
      })
      if (!result.success) {
        throw new Error(result.errorMessage ?? '문자 발송에 실패했습니다.')
      }
      setNotice(`문자를 발송했습니다. (이력 ID: ${result.campaignId ?? '-'})`)
      setSendForm((prev) => ({ ...prev, message: '' }))
      await reloadCore()
    })
  }, [runBusy, sendForm, reloadCore, token])

  const parseCustomerIds = useCallback((raw: string) => {
    return raw
      .split(/[\s,;]+/)
      .map((v) => Number(v.trim()))
      .filter((n) => Number.isInteger(n) && n > 0)
  }, [])

  const handlePreviewBulk = useCallback(async () => {
    setPreviewAcknowledged(false)
    setPreview(null)
    previewSignature.current = ''
    await runBusy(async () => {
      const previewResult = await previewSmsCampaign(token, {
        senderNumber: bulkForm.senderNumber,
        message: bulkForm.message,
        customerIds: retryTarget?.customerIds ?? parseCustomerIds(bulkForm.customerIdsText),
        retryCampaignId: retryTarget?.campaignId,
        messageType: bulkForm.messageType,
      })
      previewSignature.current = JSON.stringify([bulkForm, retryTarget])
      setPreview(previewResult)
      setPreviewAcknowledged(true)
    })
  }, [runBusy, bulkForm, parseCustomerIds, token, retryTarget])

  const handleCreateBulk = useCallback(async (scheduled: boolean) => {
    if (sendingRef.current) return
    if (!scheduled && ((sendRequestUncertain && !['completed', 'failed', 'canceled'].includes(sendProgress?.status ?? '')) || sendProgress?.status === 'sending' || (progressCampaignId !== null && !sendProgress))) {
      setError('기존 문자 발송 결과를 먼저 확인해 주세요. 중복 발송하지 마세요.')
      return
    }
    if (!scheduled && (!previewAcknowledged || previewSignature.current !== JSON.stringify([bulkForm, retryTarget]))) {
      setError('단체문자 즉시 발송 전에 발송 미리보기를 실행해 주세요.')
      return
    }
    sendingRef.current = true
    if (!scheduled) {
      setSendPreparing(true)
      setProgressCampaignId(null)
      setSendProgress(null)
      setProgressWarning('')
      setSendRequestUncertain(false)
    }
    try { await runBusy(async () => {
      const created = await createSmsCampaign(token, {
        title: bulkForm.title,
        senderNumber: bulkForm.senderNumber,
        message: bulkForm.message,
        customerIds: retryTarget?.customerIds ?? parseCustomerIds(bulkForm.customerIdsText),
        retryCampaignId: retryTarget?.campaignId,
        scheduledAt: scheduled ? bulkForm.scheduledAt || null : null,
        messageType: bulkForm.messageType,
      })
      if (created.status === 'scheduled') {
        setNotice('예약 캠페인을 저장했습니다. 자동 발송 worker는 후속 작업 예정입니다.')
      } else {
        setProgressCampaignId(created.campaignId)
        setSendPreparing(false)
        try {
          const sent = await sendSmsCampaign(token, created.campaignId, previewAcknowledged)
          setNotice(`단체문자 처리 완료 — 발송 접수 ${sent.successCount} / 실패 ${sent.failCount} / 제외 ${sent.skippedCount}`)
        } catch (e) {
          setSendRequestUncertain(true)
          setPreviewAcknowledged(false)
          setPreview(null)
          previewSignature.current = ''
          throw new Error('발송 요청의 결과를 아직 확인할 수 없습니다. 진행 상태 또는 발송내역을 확인하세요. 중복 발송하지 마세요.')
        }
      }
      setPreview(null)
      setPreviewAcknowledged(false)
      setRetryTarget(null)
      await reloadCore()
    }) } finally { sendingRef.current = false; setSendPreparing(false) }
  }, [runBusy, bulkForm, parseCustomerIds, previewAcknowledged, reloadCore, token, retryTarget, sendRequestUncertain, sendProgress, progressCampaignId])

  const handleCancelCampaign = useCallback(
    async (campaignId: number) => {
      await runBusy(async () => {
        await cancelSmsCampaign(token, campaignId)
        setNotice('예약/초안 캠페인을 취소했습니다.')
        await reloadCore()
      })
    },
    [runBusy, reloadCore, token],
  )

  const handleLoadTemplateToSend = useCallback((template: SmsTemplate) => {
    setBulkForm((prev) => ({
      ...prev,
      message: template.message,
      messageType: template.messageType,
    }))
    setNotice('템플릿을 문자 작성 영역에 불러왔습니다.')
  }, [])

  const loadHistoryRecipients = useCallback((id: number) => fetchSmsCampaignRecipients(token, id), [token])
  const prepareResendFromHistory = useCallback((item: SmsCampaignSummary, customerIds?: number[]) => {
    setRetryTarget(customerIds?.length ? { campaignId: item.id, customerIds } : null)
    setBulkForm((prev) => ({
      ...prev,
      title: `${item.title} (재발송)`,
      customerIdsText: '',
      message: item.message,
      messageType: item.messageType,
      senderNumber: item.senderNumber || prev.senderNumber,
    }))
    setPreview(null)
    setPreviewAcknowledged(false)
    setNotice('발송 내역을 문자발송 화면에 불러왔습니다. 대상 그룹과 내용을 확인한 뒤 발송하세요.')
  }, [])

  const handleSaveTemplate = useCallback(async () => {
    const title = templateForm.title.trim()
    const message = templateForm.message.trim()
    if (!title || !message) {
      setError('템플릿명과 본문을 입력해 주세요.')
      return null
    }
    let created: SmsTemplate | null = null
    await runBusy(async () => {
      created = await createSmsTemplate(token, {
        title,
        message,
        messageType: templateForm.messageType,
      })
      setTemplateForm({ title: '', message: '', messageType: 'info', imageAttachment: null })
      setNotice('템플릿을 저장했습니다.')
      await reloadCore()
    })
    return created
  }, [runBusy, templateForm, reloadCore, token])

  const handleCreateTemplateFromForm = useCallback(async (): Promise<SmsTemplate | null> => {
    const title = templateForm.title.trim()
    const message = templateForm.message.trim()
    if (!title || !message) {
      setError('템플릿명과 본문을 입력해 주세요.')
      return null
    }
    let created: SmsTemplate | null = null
    await runBusy(async () => {
      created = await createSmsTemplate(token, {
        title,
        message,
        messageType: templateForm.messageType,
      })
      setNotice('새 템플릿으로 저장되었습니다.')
      await reloadCore()
    })
    return created
  }, [runBusy, templateForm, reloadCore, token])

  const handleSaveTemplateFromComposer = useCallback(
    async (input: { title: string; message: string; messageType: 'info' | 'ad' }) => {
      const title = input.title.trim()
      const message = input.message.trim()
      if (!title || !message) {
        setError('템플릿명과 본문을 입력해 주세요.')
        return
      }
      await runBusy(async () => {
        await createSmsTemplate(token, {
          title,
          message,
          messageType: input.messageType,
        })
        setNotice('템플릿을 저장했습니다.')
        await reloadCore()
      })
    },
    [runBusy, reloadCore, token],
  )

  const handleDeleteTemplate = useCallback(
    async (id: number) => {
      await runBusy(async () => {
        await deleteSmsTemplate(token, id)
        setNotice('템플릿을 삭제했습니다.')
        await reloadCore()
      })
    },
    [runBusy, reloadCore, token],
  )

  const handleUpdateTemplate = useCallback(
    async (id: number, input: { title: string; message: string; messageType: 'info' | 'ad' }) => {
      await runBusy(async () => {
        try {
          await updateSmsTemplate(token, id, input)
          setNotice('템플릿이 수정되었습니다.')
          await reloadCore()
        } catch {
          setError('템플릿 수정에 실패했습니다.')
        }
      })
    },
    [runBusy, reloadCore, token],
  )

  const handleAddOptOut = useCallback(async () => {
    await runBusy(async () => {
      await addSmsOptOut(token, optOutForm)
      setOptOutForm({ phone: '', reason: '' })
      setNotice('수신거부 번호를 등록했습니다.')
      await reloadCore()
    })
  }, [runBusy, optOutForm, reloadCore, token])

  const handleRemoveOptOut = useCallback(
    async (id: number) => {
      await runBusy(async () => {
        await removeSmsOptOut(token, id)
        setNotice('수신거부 번호를 삭제했습니다.')
        await reloadCore()
      })
    },
    [runBusy, reloadCore, token],
  )

  const scheduledCampaigns = useMemo(
    () => campaigns.filter((c) => c.status === 'scheduled' || c.status === 'draft'),
    [campaigns],
  )

  return {
    tab,
    setTab,
    loading,
    busy,
    error,
    authRequired,
    settingsLoaded,
    moduleDisabled,
    notice,
    settings,
    senders,
    verifiedSenders,
    templates,
    history,
    campaigns,
    progressCampaignId,
    sendPreparing,
    sendProgress,
    progressWarning,
    sendRequestUncertain,
    dismissSendProgress,
    scheduledCampaigns,
    optOuts,
    balanceText,
    preview,
    previewAcknowledged: previewAcknowledged && previewSignature.current === JSON.stringify([bulkForm, retryTarget]),
    retryTarget,
    setRetryTarget,
    loadHistoryRecipients,
    settingsForm,
    setSettingsForm,
    sendForm,
    setSendForm,
    bulkForm,
    setBulkForm,
    templateForm,
    setTemplateForm,
    optOutForm,
    setOptOutForm,
    reloadCore,
    handleSaveSettings,
    handleDeleteSettings,
    handleTestSend,
    handleFetchBalance,
    handleSendSingle,
    handlePreviewBulk,
    handleCreateBulk,
    handleCancelCampaign,
    handleLoadTemplateToSend,
    prepareResendFromHistory,
    handleSaveTemplate,
    handleCreateTemplateFromForm,
    handleSaveTemplateFromComposer,
    handleDeleteTemplate,
    handleUpdateTemplate,
    handleAddOptOut,
    handleRemoveOptOut,
  }
}
