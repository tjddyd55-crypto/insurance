import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { ApiError } from '../../../lib/apiClient'
import {
  addSmsOptOut,
  deleteSmsSettings,
  fetchSmsBalance,
  fetchSmsOptOuts,
  fetchSmsSettings,
  removeSmsOptOut,
  saveSmsSettings,
  testSmsSend,
} from '../api/smsApi'
import { EMPTY_SMS_SETTINGS, normalizeSmsSettings, type SmsOptOut, type SmsSettings } from '../types/sms.types'

const AUTH_REQUIRED_MESSAGE = '로그인이 필요합니다. 다시 로그인해 주세요.'

export function useSmsAligoIntegrationState() {
  const { token } = useAuth()
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [authRequired, setAuthRequired] = useState(false)
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const [moduleDisabled, setModuleDisabled] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [settings, setSettings] = useState<SmsSettings | null>(null)
  const [optOuts, setOptOuts] = useState<SmsOptOut[]>([])
  const [balanceText, setBalanceText] = useState<string | null>(null)

  const [settingsForm, setSettingsForm] = useState({
    aligoUserIdChange: '',
    apiKeyChange: '',
    defaultSenderChange: '',
    adDisplayNameChange: '',
    testReceiver: '',
    testMessage: 'CRM 문자 연동 테스트입니다.',
  })

  const [optOutForm, setOptOutForm] = useState({ phone: '', reason: '' })

  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    setAuthRequired(false)
    setSettingsLoaded(false)
    setModuleDisabled(false)
    if (!token?.trim()) {
      setSettings(null)
      setOptOuts([])
      setAuthRequired(true)
      setError(AUTH_REQUIRED_MESSAGE)
      setLoading(false)
      return
    }
    try {
      const [settingsRes, optOutsRes] = await Promise.all([fetchSmsSettings(token), fetchSmsOptOuts(token)])
      const normalizedSettings = normalizeSmsSettings(settingsRes)
      setSettings(normalizedSettings)
      setSettingsLoaded(true)
      setOptOuts(Array.isArray(optOutsRes) ? optOutsRes : [])
      setSettingsForm((prev) => ({
        ...prev,
        aligoUserIdChange: '',
        apiKeyChange: '',
        defaultSenderChange: '',
        adDisplayNameChange: '',
      }))
    } catch (e) {
      if (e instanceof ApiError && e.code === 'sms_module_disabled') {
        setModuleDisabled(true)
        setSettings({ ...EMPTY_SMS_SETTINGS, moduleEnabled: false })
        setSettingsLoaded(true)
        setOptOuts([])
        setError(null)
      } else if (e instanceof ApiError && e.status === 401) {
        setAuthRequired(true)
        setSettings(null)
        setOptOuts([])
        setError(AUTH_REQUIRED_MESSAGE)
      } else {
        setSettings(null)
        setError(e instanceof Error ? e.message : '알리고 연동 정보를 불러오지 못했습니다.')
      }
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void reload()
  }, [reload])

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
      await reload()
    })
  }, [runBusy, settingsForm, settings, reload, token])

  const handleDeleteSettings = useCallback(async () => {
    await runBusy(async () => {
      const saved = await deleteSmsSettings(token)
      setSettings(saved)
      setSettingsLoaded(true)
      setNotice('알리고 연동을 해제했습니다.')
      await reload()
    })
  }, [runBusy, reload, token])

  const handleTestSend = useCallback(async () => {
    await runBusy(async () => {
      const sender = settings?.defaultSender?.trim() || settingsForm.defaultSenderChange.trim() || ''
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
      await reload()
    })
  }, [runBusy, settingsForm, settings, reload, token])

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

  const handleAddOptOut = useCallback(async () => {
    await runBusy(async () => {
      await addSmsOptOut(token, optOutForm)
      setOptOutForm({ phone: '', reason: '' })
      setNotice('수신거부 번호를 등록했습니다.')
      await reload()
    })
  }, [runBusy, optOutForm, reload, token])

  const handleRemoveOptOut = useCallback(
    async (id: number) => {
      await runBusy(async () => {
        await removeSmsOptOut(token, id)
        setNotice('수신거부 번호를 삭제했습니다.')
        await reload()
      })
    },
    [runBusy, reload, token],
  )

  return {
    loading,
    busy,
    error,
    authRequired,
    settingsLoaded,
    moduleDisabled,
    notice,
    settings,
    optOuts,
    balanceText,
    settingsForm,
    setSettingsForm,
    optOutForm,
    setOptOutForm,
    handleSaveSettings,
    handleDeleteSettings,
    handleTestSend,
    handleFetchBalance,
    handleAddOptOut,
    handleRemoveOptOut,
    reload,
  }
}

export type SmsAligoIntegrationViewProps = ReturnType<typeof useSmsAligoIntegrationState>