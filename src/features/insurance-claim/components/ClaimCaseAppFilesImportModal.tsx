import { useCallback, useEffect, useMemo, useState } from 'react'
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
  onClose: () => void
  onConfirm: (fileIds: number[]) => void
}

export default function ClaimCaseAppFilesImportModal({
  open,
  token,
  customerId,
  attached,
  busy,
  onClose,
  onConfirm,
}: Props) {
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
      for (const f of g.files) {
        if (!alreadyAttached.has(f.id)) ids.push(f.id)
      }
    }
    return ids
  }, [sortedGroups, alreadyAttached])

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
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : '불러오기 실패')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, token, customerId])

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
      if (prev.size >= allSelectableIds.length) return new Set()
      return new Set(allSelectableIds)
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

  const openViewer = useCallback(
    (fileId: number, fileName: string) => {
      setViewer({ fileId, fileName })
    },
    [],
  )

  return (
    <>
      <BaseDialog open={open} onClose={onClose} ariaLabel="고객 앱 첨부자료 불러오기" closeOnBackdrop={false} panelPreset="largeForm">
        <div className="claim-app-files-import">
          <h2 className="claim-app-files-import__title">고객 앱 첨부자료 불러오기</h2>
          {loading ? <p>불러오는 중…</p> : null}
          {error ? <p className="claim-case-step__error">{error}</p> : null}
          {!loading && sortedGroups.length === 0 ? (
            <p className="claim-app-files-import__empty">불러올 고객 첨부자료가 없습니다.</p>
          ) : null}
          {allSelectableIds.length > 0 ? (
            <label className="claim-app-files-import__checkbox-row">
              <input
                type="checkbox"
                checked={selected.size === allSelectableIds.length && allSelectableIds.length > 0}
                onChange={toggleAll}
              />
              전체 선택
            </label>
          ) : null}
          {sortedGroups.map((group) => (
            <section key={group.id} className="claim-app-files-import__group">
              <h3 className="claim-app-files-import__group-title">
                접수 {formatKstDateDisplay(group.submittedAt) || '날짜 미상'} · {group.title || '청구 접수'}
              </h3>
              <ul className="claim-app-files-import__files">
                {group.files.map((file) => {
                  const isAttached = isCustomerAppFileAttached(attached, file.id)
                  return (
                    <li key={file.id} className="claim-app-files-import__file">
                      <button
                        type="button"
                        className="claim-app-files-import__thumb-btn"
                        onClick={() => openViewer(file.id, file.fileName)}
                        aria-label={`${file.fileName} 미리보기`}
                      >
                        <ClaimAuthBlobImage
                          token={token}
                          className="claim-app-files-import__thumb"
                          fetchBlob={() => fetchCustomerClaimAppFileBlob(token, customerId, file.id)}
                        />
                      </button>
                      <div className="claim-app-files-import__meta">
                        <span className="claim-app-files-import__name">{file.fileName}</span>
                        <span className="claim-app-files-import__detail">
                          {formatKstDateDisplay(file.uploadedAt) || '날짜 미상'} · {file.contentType || '파일'}
                        </span>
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
            </section>
          ))}
          <footer className="claim-app-files-import__footer">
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