import { useCallback, useEffect, useState } from 'react'

import {
  createMaterialShare,
  deleteMaterialShare,
  listMaterialShares,
  patchMaterialShare,
  type MaterialShareClientSettings,
  type MaterialShareListItem,
  type MaterialShareListResponse,
} from '../api'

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
  refresh: () => Promise<void>
  openCreate: () => void
  openEdit: (id: string) => void
  closeEditor: () => void
  onEditorSaved: () => Promise<void>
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

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2800)
  }, [])

  const refresh = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const data = await listMaterialShares(token)
      setItems(data.items)
      setUsage(data.usage)
      setSettings(data.settings)
      setFeatureEnabled(data.featureEnabled)
    } catch (err) {
      setError(err instanceof Error ? err.message : '목록을 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void refresh()
  }, [refresh])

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
    await refresh()
  }, [refresh])

  const createAndEdit = useCallback(async () => {
    if (!token) return
    try {
      const created = await createMaterialShare(token, { title: '새 자료' })
      setEditingId(created.id)
      setEditorOpen(true)
      await refresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : '자료를 만들지 못했습니다.')
    }
  }, [token, refresh, showToast])

  const toggleActive = useCallback(
    async (item: MaterialShareListItem) => {
      if (!token) return
      try {
        await patchMaterialShare(token, item.id, { isActive: !item.isActive })
        await refresh()
        showToast(item.isActive ? '비활성화했습니다.' : '활성화했습니다.')
      } catch (err) {
        showToast(err instanceof Error ? err.message : '변경에 실패했습니다.')
      }
    },
    [token, refresh, showToast],
  )

  const toggleDownload = useCallback(
    async (item: MaterialShareListItem) => {
      if (!token) return
      try {
        await patchMaterialShare(token, item.id, { allowDownload: !item.allowDownload })
        await refresh()
        showToast(item.allowDownload ? '다운로드를 허용하지 않습니다.' : '다운로드를 허용합니다.')
      } catch (err) {
        showToast(err instanceof Error ? err.message : '변경에 실패했습니다.')
      }
    },
    [token, refresh, showToast],
  )

  const remove = useCallback(
    async (item: MaterialShareListItem) => {
      if (!token) return false
      try {
        await deleteMaterialShare(token, item.id)
        await refresh()
        showToast('삭제했습니다.')
        return true
      } catch (err) {
        showToast(err instanceof Error ? err.message : '삭제에 실패했습니다.')
        return false
      }
    },
    [token, refresh, showToast],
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
    refresh,
    openCreate,
    openEdit,
    closeEditor,
    onEditorSaved,
    toggleActive,
    toggleDownload,
    remove,
    showToast,
    createAndEdit,
  }
}