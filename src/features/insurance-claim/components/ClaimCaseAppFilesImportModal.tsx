import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BaseDialog } from '../../../components/dialog'
import { FormButton } from '../../../components/form'
import {
  fetchCustomerClaimAppFileBlob,
  listCustomerClaimAppRequests,
  type ClaimCaseAttachment,
  type CustomerClaimAppRequestGroup,
} from '../api/claimCasesApi'
import { isCustomerAppFileAttached } from '../utils/claimAttachmentListReducer'
import { formatKstDateDisplay } from '../../../utils/displayDateTime'
import ClaimDocumentViewer, { type ClaimDocumentViewerSource } from './ClaimDocumentViewer'
import ClaimAuthBlobImage from './ClaimAuthBlobImage'

type Props = {
  open: boolean
  token: string
  customerId: number
  attached: ClaimCaseAttachment[]
  busy: boolean
  highlightRequestId?: number
  onClose: () => void
  onConfirm: (fileIds: number[]) => void
}

function groupSelectableIds(
  group: CustomerClaimAppRequestGroup,
  alreadyAttached: Set<number>,
): number[] {
  return group.files.filter((f) => !alreadyAttached.has(f.id)).map((f) => f.id)
}

export default function ClaimCaseAppFilesImportModal({
  open,
  token,
  customerId,
  attached,
  busy,
  highlightRequestId,
  onClose,
  onConfirm,
}: Props) {
  const highlightRef = useRef<HTMLElement | null>(null)
  const [groups, setGroups] = useState<CustomerClaimAppRequestGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Set<number>>(() => new Set())
  const [viewer, setViewer] = useState<{ fileId: number; fileName: string } | null>(null)

  const alreadyAttached = useMemo(() => {
    const ids = new Set<number>()
    for (const item of attached) {
      if (item.customerFileId != null) ids.add(item.customerFileId)
    }
    return ids
  }, [attached])

  const sortedGroups = useMemo(() => {
    return [...groups].sort((a, b) => {
      const ta = a.submittedAt ? Date.parse(a.submittedAt) : 0
      const tb = b.submittedAt ? Date.parse(b.submittedAt) : 0
      return tb - ta
    })
  }, [groups])

  const allSelectableIds = useMemo(() => {
    const ids: number[] = []
    for (const g of sortedGroups) {
      ids.push(...groupSelectableIds(g, alreadyAttached))
    }
    return ids
  }, [sortedGroups, alreadyAttached])

  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!open || !token) return
    let cancelled = false
    setLoading(true)
    setError('')
    setSelected(new Set())
    void listCustomerClaimAppRequests(token, customerId)
      .then((res) => {
        if (!cancelled) setGroups(res.requests)
      })
      .catch(() => {
        if (!cancelled) setError('고객 첨부자료를 불러오지 못했습니다. 다시 시도해 주세요.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, token, customerId, reloadKey])

  useEffect(() => {
    if (!open || highlightRequestId == null) return
    const id = window.requestAnimationFrame(() => {
      highlightRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    })
    return () => window.cancelAnimationFrame(id)
  }, [open, highlightRequestId, groups])

  const toggle = (fileId: number, disabled: boolean) => {
    if (disabled) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(fileId)) next.delete(fileId)
      else next.add(fileId)
      return next
    })
  }

  const toggleAll = () => {
    setSelected((prev) => {
      if (prev.size >= allSelectableIds.length && allSelectableIds.length > 0) return new Set()
      return new Set(allSelectableIds)
    })
  }

  const toggleGroup = (group: CustomerClaimAppRequestGroup) => {
    const ids = groupSelectableIds(group, alreadyAttached)
    if (ids.length === 0) return
    setSelected((prev) => {
      const allInGroup = ids.every((id) => prev.has(id))
      const next = new Set(prev)
      if (allInGroup) {
        for (const id of ids) next.delete(id)
      } else {
        for (const id of ids) next.add(id)
      }
      return next
    })
  }

  const viewerSources: ClaimDocumentViewerSource[] = viewer
    ? [
        {
          kind: viewer.fileName.toLowerCase().endsWith('.pdf') ? 'pdf' : 'image',
          title: viewer.fileName,
          fetchBlob: () => fetchCustomerClaimAppFileBlob(token, customerId, viewer.fileId),
        },
      ]
    : []

  const openViewer = useCallback((fileId: number, fileName: string) => {
    setViewer({ fileId, fileName })
  }, [])

  return (
    <>
      <BaseDialog
        open={open}
        onClose={onClose}
        ariaLabel="고객 첨부자료 불러오기"
        closeOnBackdrop={false}
        panelPreset="largeForm"
        panelClassName="claim-app-files-import-panel"
      >
        <div className="claim-modal-shell claim-app-files-import">
          <header className="claim-modal-shell__header">
            <h2 className="claim-app-files-import__title">고객 첨부자료 불러오기</h2>
            <button
              type="button"
              className="claim-modal-shell__close"
              aria-label="닫기"
              disabled={busy}
              onClick={onClose}
            >
              ×
            </button>
          </header>

          <div className="claim-modal-shell__body claim-app-files-import__body">
            {loading ? <p>불러오는 중…</p> : null}
            {error ? (
              <div className="claim-app-files-import__error">
                <p className="claim-case-step__error">{error}</p>
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => setReloadKey((k) => k + 1)}
                >
                  다시 불러오기
                </button>
              </div>
            ) : null}
            {!loading && !error && sortedGroups.length === 0 ? (
              <p className="claim-app-files-import__empty">불러올 고객 첨부자료가 없습니다.</p>
            ) : null}
            {allSelectableIds.length > 0 ? (
              <label className="claim-app-files-import__checkbox-row claim-app-files-import__select-all">
                <input
                  type="checkbox"
                  checked={selected.size === allSelectableIds.length && allSelectableIds.length > 0}
                  onChange={toggleAll}
                />
                전체 선택
              </label>
            ) : null}
            {sortedGroups.map((group) => {
              const groupIds = groupSelectableIds(group, alreadyAttached)
              const groupAllSelected =
                groupIds.length > 0 && groupIds.every((id) => selected.has(id))
              const memoLine = [group.title, group.memo].filter(Boolean).join(' · ')
              const isHighlight = highlightRequestId != null && group.id === highlightRequestId
              return (
                <section
                  key={group.id}
                  ref={isHighlight ? highlightRef : undefined}
                  className={`claim-app-files-import__group${isHighlight ? ' claim-app-files-import__group--highlight' : ''}`}
                >
                  <h3 className="claim-app-files-import__group-title">
                    접수 {formatKstDateDisplay(group.submittedAt) || '날짜 미상'}
                    {memoLine ? ` · ${memoLine}` : ''}
                  </h3>
                  {groupIds.length > 0 ? (
                    <label className="claim-app-files-import__checkbox-row claim-app-files-import__group-select">
                      <input
                        type="checkbox"
                        checked={groupAllSelected}
                        onChange={() => toggleGroup(group)}
                      />
                      이 접수 전체 선택
                    </label>
                  ) : null}
                  {group.files.length === 0 ? (
                    <p className="claim-app-files-import__group-empty">첨부 가능한 자료가 없습니다.</p>
                  ) : (
                    <ul className="claim-app-files-import__files">
                      {group.files.map((file) => {
                        const isAttached = isCustomerAppFileAttached(attached, file.id)
                        return (
                          <li key={file.id} className="claim-app-files-import__file">
                            <button
                              type="button"
                              className="claim-app-files-import__thumb-btn"
                              onClick={() => openViewer(file.id, file.fileName)}
                              aria-label={`${file.fileName} 확대보기`}
                            >
                              <ClaimAuthBlobImage
                                token={token}
                                className="claim-app-files-import__thumb"
                                fetchBlob={() =>
                                  fetchCustomerClaimAppFileBlob(token, customerId, file.id)
                                }
                              />
                            </button>
                            <div className="claim-app-files-import__meta">
                              <span className="claim-app-files-import__name">{file.fileName}</span>
                              <span className="claim-app-files-import__detail">
                                {file.contentType || '파일'}
                              </span>
                              <button
                                type="button"
                                className="claim-app-files-import__zoom-link"
                                onClick={() => openViewer(file.id, file.fileName)}
                              >
                                확대보기
                              </button>
                              {isAttached ? (
                                <span className="claim-app-files-import__badge">첨부됨</span>
                              ) : (
                                <label className="claim-app-files-import__checkbox-row">
                                  <input
                                    type="checkbox"
                                    checked={selected.has(file.id)}
                                    disabled={isAttached}
                                    onChange={() => toggle(file.id, isAttached)}
                                  />
                                  선택
                                </label>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </section>
              )
            })}
          </div>

          <footer className="claim-modal-shell__footer claim-app-files-import__footer">
            <span className="claim-app-files-import__selected-count">선택 {selected.size}개</span>
            <div className="claim-app-files-import__footer-actions">
              <FormButton htmlType="button" variant="secondary" onClick={onClose} disabled={busy}>
                취소
              </FormButton>
              <FormButton
                htmlType="button"
                variant="primary"
                disabled={busy || selected.size === 0}
                onClick={() => onConfirm([...selected])}
              >
                선택 첨부
              </FormButton>
            </div>
          </footer>
        </div>
      </BaseDialog>
      <ClaimDocumentViewer
        open={viewer != null}
        onClose={() => setViewer(null)}
        sources={viewerSources}
      />
    </>
  )
}