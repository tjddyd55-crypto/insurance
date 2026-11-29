import { useRef } from 'react'
import { useConfirmDialog } from '../../../components/dialog'

export function useEducationDialogClose(onClose: () => void, busy: boolean, dirty: boolean) {
  const { confirm, confirmDialog } = useConfirmDialog()
  const confirmationPending = useRef(false)
  const confirmOnce = async (request: Parameters<typeof confirm>[0]) => {
    if (confirmationPending.current) return false
    confirmationPending.current = true
    try {
      return await confirm(request)
    } finally {
      confirmationPending.current = false
    }
  }
  const close = async () => {
    if (busy || confirmationPending.current) return
    if (!dirty || await confirmOnce({
      title: '닫기',
      message: '변경사항이 저장되지 않았습니다. 닫으시겠습니까?',
      confirmLabel: '닫기',
      cancelLabel: '계속 수정',
    })) onClose()
  }
  return { close: () => void close(), confirmOnce, confirmDialog }
}
