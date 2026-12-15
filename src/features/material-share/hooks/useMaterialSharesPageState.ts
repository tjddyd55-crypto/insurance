import { useCallback, useEffect, useRef, useState } from 'react'

import {
  createMaterialShare,
  deleteMaterialShare,
  getMaterialShareDetail,
  listMaterialShares,
  patchMaterialShare,
  type MaterialShareClientSettings,
  type MaterialShareListItem,
  type MaterialShareListResponse,
} from '../api'
import { isConversionInProgress, isMaterialShareThumbGenerating } from '../materialShare.utils'

export type MaterialSharesPageState = {
  loading: boolean
  error: string
  items: MaterialShareListItem[]
  usage: MaterialShareListResponse['usage'] | null
  settings: MaterialShareClientSettings | null
  featureEnabled: boolean
  editorOpen: boolean
  editingId: string | null
  toast: string
  conversionNoteMaterialIds: ReadonlySet<string>
  refresh: () => Promise<void>
  refreshSilent: () => Promise<void>
  openCreate: () => void
  openEdit: (id: string) => void
  closeEditor: () => void
  onEditorSaved: () => Promise<void>
  setMaterialConversionPending: (materialId: string, pending: boolean) => void
  toggleActive: (item: MaterialShareListItem) => Promise<void>
  toggleDownload: (item: MaterialShareListItem) => Promise<void>
  remove: (item: MaterialShareListItem) => Promise<boolean>
  showToast: (message: string) => void
  createAndEdit: () => Promise<void>
}

export function useMaterialSharesPageState(token: string | null): MaterialSharesPageState {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [items, setItems] = useState<MaterialShareListItem[]>([])
  const [usage, setUsage] = useState<MaterialShareListResponse['usage'] | null>(null)
  const [settings, setSettings] = useState<MaterialShareClientSettings | null>(null)
  const [featureEnabled, setFeatureEnabled] = useState(true)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const [conversionNoteMaterialIds, setConversionNoteMaterialIds] = useState<Set<string>>(() => new Set())

  const conversionWatchRef = useRef<Set<string>>(new Set())

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2800)
  }, [])

  const applyListResponse = useCallback((data: MaterialShareListResponse) => {
    setItems(data.items)
    setUsage(data.usage)
    setSettings(data.settings)
    setFeatureEnabled(data.featureEnabled)
  }, [])

  const refresh = useCallback(async () => {
    if (!token) return
    const scrollY = window.scrollY
    setLoading(true)
    setError('')
    try {
      const data = await listMaterialShares(token)
      applyListResponse(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : '목록을 불러오지 못했습니다.')
    } finally {
      setLoading(false)
      requestAnimationFrame(() => {
        window.scrollTo(0, scrollY)
      })
    }
  }, [token, applyListResponse])

  const refreshSilent = useCallback(async () => {
    if (!token) return
    const scrollY = window.scrollY
    try {
      const data = await listMaterialShares(token)
      applyListResponse(data)
    } catch {
      /* 목록 폴링 실패는 조용히 무시 */
    }
    requestAnimationFrame(() => {
      window.scrollTo(0, scrollY)
    })
  }, [token, applyListResponse])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const setMaterialConversionPending = useCallback((materialId: string, pending: boolean) => {
    const id = String(materialId)
    if (pending) {
      conversionWatchRef.current.add(id)
    } else {
      conversionWatchRef.current.delete(id)
    }
    setConversionNoteMaterialIds(new Set(conversionWatchRef.current))
  }, [])

  const listHasThumbGenerating = items.some((item) =>
    isMaterialShareThumbGenerating(item.effectiveThumb?.status),
  )

  useEffect(() => {
    if (!token) return
    if (!listHasThumbGenerating && conversionWatchRef.current.size === 0) return

    const intervalId = window.setInterval(() => {
      void refreshSilent()
    }, 4000)
    return () => window.clearInterval(intervalId)
  }, [token, listHasThumbGenerating, refreshSilent])

  useEffect(() => {
    if (!token) return

    const tick = async () => {
      if (conversionWatchRef.current.size === 0) return
      const watchIds = [...conversionWatchRef.current]
      let listNeedsRefresh = false
      for (const materialId of watchIds) {
        try {
          const detail = await getMaterialShareDetail(token, materialId)
          const pending = detail.files.some(
            (f) => f.kind === 'office' && isConversionInProgress(f.conversionStatus),
          )
          if (!pending) {
            conversionWatchRef.current.delete(materialId)
            listNeedsRefresh = true
          }
        } catch {
          /* ignore */
        }
      }
      setConversionNoteMaterialIds(new Set(conversionWatchRef.current))
      if (listNeedsRefresh || conversionWatchRef.current.size > 0) {
        await refreshSilent()
      }
    }

    const intervalId = window.setInterval(() => {
      void tick()
    }, 5000)
    return () => window.clearInterval(intervalId)
  }, [token, refreshSilent])

  const openCreate = useCallback(() => {
    setEditingId(null)
    setEditorOpen(true)
  }, [])

  const openEdit = useCallback((id: string) => {
    setEditingId(id)
    setEditorOpen(true)
  }, [])

  const closeEditor = useCallback(() => {
    setEditorOpen(false)
    setEditingId(null)
  }, [])

  const onEditorSaved = useCallback(async () => {
    await refreshSilent()
  }, [refreshSilent])

  const createAndEdit = useCallback(async () => {
    if (!token) return
    try {
      const created = await createMaterialShare(token, { title: '새 자료' })
      setEditingId(created.id)
      setEditorOpen(true)
      await refreshSilent()
    } catch (err) {
      showToast(err instanceof Error ? err.message : '자료를 만들지 못했습니다.')
    }
  }, [token, refreshSilent, showToast])

  const toggleActive = useCallback(
    async (item: MaterialShareListItem) => {
      if (!token) return
      try {
        await patchMaterialShare(token, item.id, { isActive: !item.isActive })
        await refreshSilent()
        showToast(item.isActive ? '비활성화했습니다.' : '활성화했습니다.')
      } catch (err) {
        showToast(err instanceof Error ? err.message : '변경에 실패했습니다.')
      }
    },
    [token, refreshSilent, showToast],
  )

  const toggleDownload = useCallback(
    async (item: MaterialShareListItem) => {
      if (!token) return
      try {
        await patchMaterialShare(token, item.id, { allowDownload: !item.allowDownload })
        await refreshSilent()
        showToast(item.allowDownload ? '다운로드를 허용하지 않습니다.' : '다운로드를 허용합니다.')
      } catch (err) {
        showToast(err instanceof Error ? err.message : '변경에 실패했습니다.')
      }
    },
    [token, refreshSilent, showToast],
  )

  const remove = useCallback(
    async (item: MaterialShareListItem) => {
      if (!token) return false
      try {
        await deleteMaterialShare(token, item.id)
        conversionWatchRef.current.delete(item.id)
        setConversionNoteMaterialIds(new Set(conversionWatchRef.current))
        await refreshSilent()
        showToast('삭제했습니다.')
        return true
      } catch (err) {
        showToast(err instanceof Error ? err.message : '삭제에 실패했습니다.')
        return false
      }
    },
    [token, refreshSilent, showToast],
  )

  return {
    loading,
    error,
    items,
    usage,
    settings,
    featureEnabled,
    editorOpen,
    editingId,
    toast,
    conversionNoteMaterialIds,
    refresh,
    refreshSilent,
    openCreate,
    openEdit,
    closeEditor,
    onEditorSaved,
    setMaterialConversionPending,
    toggleActive,
    toggleDownload,
    remove,
    showToast,
    createAndEdit,
  }
}