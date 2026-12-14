import { useCallback, useContext, useMemo, useState } from 'react'
import { useBlocker, useLocation, useNavigate, type BlockerFunction } from 'react-router'
import { useAuth } from '../features/auth/AuthProvider'
import { getBackNavigationBlock, isCustomerCreateMode } from '../navigation/backNavigationPolicy'
import { DraftDepartureGuardContext } from '../navigation/draftDepartureGuard'
import { FormDialog } from './dialog'
import { FormButton } from './form'
import { ExitConfirmDialog } from './ExitConfirmDialog'

export function AppExitConfirm() {
  const draftGuard = useContext(DraftDepartureGuardContext)
  const [saving, setSaving] = useState(false)
  const { isAuthenticated } = useAuth()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const searchStr = search ?? ''

  const shouldBlockExit: BlockerFunction = useCallback(
    ({ currentLocation, nextLocation, historyAction }) => {
      if (!isAuthenticated) return false
      if ((currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search)
        && draftGuard?.current?.shouldBlock()) return true
      if (historyAction !== 'POP') return false
      const path = currentLocation.pathname
      const search = currentLocation.search ?? ''
      return getBackNavigationBlock(path, search).shouldBlock
    },
    [draftGuard, isAuthenticated],
  )
  const blocker = useBlocker(shouldBlockExit)

  const message = useMemo(() => {
    if (blocker.state !== 'blocked') {
      return ''
    }
    return getBackNavigationBlock(pathname, searchStr).message
  }, [blocker.state, pathname, searchStr])

  if (blocker.state !== 'blocked') {
    return null
  }

  const draft = draftGuard?.current
  if (draft) {
    return (
      <FormDialog open title="저장하지 않은 변경사항이 있습니다." closeOnEsc onClose={() => { if (!saving) blocker.reset() }}
        footer={<div className="flex flex-wrap items-center justify-end gap-2">
          <FormButton variant="secondary" disabled={saving} onClick={() => blocker.reset()}>취소</FormButton>
          <FormButton variant="secondary" disabled={saving} onClick={() => {
            draft.discard()
            blocker.proceed()
          }}>그냥 나가기</FormButton>
          <FormButton variant="primary" loading={saving} onClick={async () => {
            setSaving(true)
            try {
              if (await draft.save()) blocker.proceed()
              else blocker.reset()
            } finally {
              setSaving(false)
            }
          }}>저장하고 나가기</FormButton>
        </div>}>
        <p>작성 중인 내용이 있습니다. 변경사항을 저장하시겠습니까?</p>
        {draft.hasPendingSignature && <p className="mt-2 text-sm">
          서명자가 청구서와 개인정보 동의서를 확인하고 동의한 경우에만 저장하고 나가세요.</p>}
      </FormDialog>
    )
  }

  return (
    <ExitConfirmDialog
      message={message}
      title="뒤로 이동 확인"
      onCancel={() => blocker.reset()}
      onConfirm={() => {
        // customer create mode: do not POP; route policy decides list navigation.
        if (isCustomerCreateMode(pathname, searchStr)) {
          blocker.reset()
          navigate('/customers')
          return
        }
        blocker.proceed()
      }}
    />
  )
}
