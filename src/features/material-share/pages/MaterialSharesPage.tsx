import { useCallback } from 'react'

import ResponsiveLayout from '../../../components/ResponsiveLayout'
import { useConfirmDialog } from '../../../components/dialog'
import { copyTextToClipboard } from '../../../lib/clipboard'
import { useAuth } from '../../auth/AuthProvider'
import type { MaterialShareListItem } from '../api'
import { useMaterialSharesPageState } from '../hooks/useMaterialSharesPageState'
import { buildMaterialSharePublicPageUrl } from '../materialShare.utils'
import MaterialSharesMobileView from './material-shares/MaterialSharesMobileView'
import MaterialSharesPCView from './material-shares/MaterialSharesPCView'
import type { MaterialSharesViewProps } from './material-shares/materialSharesViewProps'

export default function MaterialSharesPage() {
  const { token } = useAuth()
  const state = useMaterialSharesPageState(token)
  const { confirm, confirmDialog } = useConfirmDialog()

  const onCopyUrl = useCallback(
    async (item: MaterialShareListItem) => {
      const url = buildMaterialSharePublicPageUrl(item.shareToken)
      const ok = await copyTextToClipboard(url)
      state.showToast(ok ? '주소를 복사했습니다.' : '복사하지 못했습니다.')
    },
    [state],
  )

  const onPreview = useCallback((item: MaterialShareListItem) => {
    const url = buildMaterialSharePublicPageUrl(item.shareToken)
    window.open(url, '_blank', 'noopener,noreferrer')
  }, [])

  const onDelete = useCallback(
    async (item: MaterialShareListItem) => {
      const ok = await confirm({
        title: '자료 삭제',
        message: `「${item.title}」을(를) 삭제하시겠습니까? 되돌릴 수 없습니다.`,
      })
      if (!ok) return
      await state.remove(item)
    },
    [confirm, state],
  )

  const viewProps: MaterialSharesViewProps = {
    state,
    token,
    settings: state.settings,
    onCopyUrl,
    onPreview,
    onDelete,
    confirmDialog,
  }

  return <ResponsiveLayout PC={MaterialSharesPCView} Mobile={MaterialSharesMobileView} viewProps={viewProps} />
}