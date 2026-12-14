import { useCallback, useEffect, useId, useState } from 'react'
import { Button } from '../../../components/ui'
import Modal from '../../../components/ui/Modal'
import FileUploader from '../../../components/common/FileUploader'
import { useConfirmDialog } from '../../../components/dialog'
import StorageRenameDialog from '../../storage/components/StorageRenameDialog'
import type { StorageFileRow } from '../../storage/api/storageApi'
import {
  downloadCustomerCarFile,
  listCustomerCarFiles,
  removeCustomerCarFile,
  renameCustomerCarFile,
  uploadCustomerCarFiles,
  viewCustomerCarFile,
} from '../api/customerCarFilesApi'
import { mergeDisplayNameKeepingExtension } from '../utils/mergeStorageDisplayNameExtension'
import { formatCustomerCarAttachmentDate } from '../utils/formatCustomerCarAttachmentDate'
import useIsMobile from '../../../hooks/useIsMobile'

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
])
const UPLOAD_ACCEPT =
  'image/jpeg,image/png,application/pdf,.pdf,.xls,.xlsx,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv'

function validateCarAttachment(file: File): string | null {
  const mime = (file.type || '').toLowerCase()
  if (!ALLOWED_MIME.has(mime)) {
    return 'PDF·이미지 등 허용 형식만 업로드할 수 있습니다. (최대 25MB)'
  }
  if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) {
    return 'PDF·이미지 등 허용 형식만 업로드할 수 있습니다. (최대 25MB)'
  }
  return null
}

export type CustomerCarAttachmentsSectionProps = {
  customerId: number
  carId: number
  token: string | null
  disabled?: boolean
}

export function CustomerCarAttachmentsSection({
  customerId,
  carId,
  token,
  disabled = false,
}: CustomerCarAttachmentsSectionProps) {
  const sectionId = useId()
  const isMobile = useIsMobile()
  const { confirm, confirmDialog } = useConfirmDialog()

  const [collapsed, setCollapsed] = useState(true)
  const [files, setFiles] = useState<StorageFileRow[]>([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [selectedNames, setSelectedNames] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [renameTarget, setRenameTarget] = useState<StorageFileRow | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const [uploadModalError, setUploadModalError] = useState<string | null>(null)

  const canMutate = Boolean(token?.trim() && !disabled)

  const reload = useCallback(async () => {
    const tok = token?.trim()
    if (!tok) {
      setFiles([])
      return
    }
    setLoading(true)
    setError(null)
    try {
      const rows = await listCustomerCarFiles(tok, customerId, carId)
      setFiles(rows)
    } catch (e) {
      setFiles([])
      setError(e instanceof Error ? e.message : '첨부파일을 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [carId, customerId, token])

  useEffect(() => {
    void reload()
  }, [reload])

  const handleUploadFiles = useCallback(
    async (picked: File[]): Promise<boolean> => {
      const tok = token?.trim()
      if (!tok || !picked.length) {
        return false
      }
      setSelectedNames(picked.map((file) => file.name))
      setUploading(true)
      setUploadModalError(null)
      setCollapsed(false)
      try {
        const saved = await uploadCustomerCarFiles(tok, customerId, carId, picked)
        setFiles((prev) => [...saved, ...prev])
        return true
      } catch (e) {
        setUploadModalError(e instanceof Error ? e.message : '업로드에 실패했습니다.')
        return false
      } finally {
        setUploading(false)
        setSelectedNames([])
      }
    },
    [carId, customerId, token],
  )

  const handleInvalidBatch = useCallback((failures: { file: File; message: string }[]) => {
    const first = failures[0]?.message
    setUploadModalError(first || 'PDF·이미지 등 허용 형식만 업로드할 수 있습니다. (최대 25MB)')
  }, [])

  const closeUploadModal = useCallback(() => {
    if (uploading) {
      return
    }
    setUploadModalOpen(false)
    setUploadModalError(null)
  }, [uploading])

  const openUploadModal = useCallback(() => {
    setUploadModalError(null)
    setUploadModalOpen(true)
  }, [])

  const handleOpen = useCallback(
    async (file: StorageFileRow) => {
      const tok = token?.trim()
      if (!tok) {
        return
      }
      try {
        await viewCustomerCarFile(tok, file.id)
      } catch (e) {
        setError(e instanceof Error ? e.message : '열람에 실패했습니다.')
      }
    },
    [token],
  )

  const handleDownload = useCallback(
    async (file: StorageFileRow) => {
      const tok = token?.trim()
      if (!tok) {
        return
      }
      try {
        const href = await downloadCustomerCarFile(tok, file.id)
        const anchor = document.createElement('a')
        anchor.href = href
        anchor.rel = 'noopener noreferrer'
        anchor.download = file.displayName || file.fileName
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
      } catch (e) {
        setError(e instanceof Error ? e.message : '다운로드에 실패했습니다.')
      }
    },
    [token],
  )

  const handleRenameSubmit = useCallback(async () => {
    const tok = token?.trim()
    if (!tok || !renameTarget) {
      return
    }
    const next = mergeDisplayNameKeepingExtension(renameValue, renameTarget.originalName || renameTarget.fileName)
    if (!next) {
      return
    }
    try {
      const updated = await renameCustomerCarFile(tok, renameTarget.id, next)
      setFiles((prev) => prev.map((row) => (row.id === updated.id ? updated : row)))
      setRenameTarget(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : '이름 변경에 실패했습니다.')
    }
  }, [renameTarget, renameValue, token])

  const handleDelete = useCallback(
    async (file: StorageFileRow) => {
      const tok = token?.trim()
      if (!tok) {
        return
      }
      const label = file.displayName || file.fileName
      const ok = await confirm({
        title: '첨부파일 삭제',
        message: `「${label}」을(를) 삭제할까요?`,
        confirmLabel: '삭제',
        tone: 'danger',
      })
      if (!ok) {
        return
      }
      try {
        await removeCustomerCarFile(tok, file.id)
        setFiles((prev) => prev.filter((row) => row.id !== file.id))
      } catch (e) {
        setError(e instanceof Error ? e.message : '삭제에 실패했습니다.')
      }
    },
    [confirm, token],
  )

  const count = files.length
  const heading = count > 0 ? `첨부파일 (${count})` : '첨부파일'

  return (
    <section className="customer-car-attachments" aria-labelledby={sectionId}>
      <div className="customer-car-attachments__head">
        <button
          type="button"
          className="customer-car-attachments__toggle"
          id={sectionId}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          <span className="customer-car-attachments__toggle-label">{heading}</span>
          <span className="customer-car-attachments__toggle-icon" aria-hidden>
            {collapsed ? '▼' : '▲'}
          </span>
        </button>
        {canMutate ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="customer-car-attachments__upload-btn"
            disabled={uploading || loading}
            onClick={openUploadModal}
          >
            업로드
          </Button>
        ) : null}
      </div>
      {!collapsed ? (
        <div className="customer-car-attachments__body">
          {error ? (
            <p className="customer-car-attachments__error" role="alert">
              {error}
            </p>
          ) : null}
          {loading ? <p className="customer-car-attachments__empty">불러오는 중…</p> : null}
          {!loading && files.length === 0 ? (
            <p className="customer-car-attachments__empty">첨부된 파일이 없습니다.</p>
          ) : null}
          {!loading && files.length > 0 ? (
            <ul className="customer-car-attachments__list">
              {files.map((file) => {
                const name = file.displayName || file.fileName
                return (
                  <li key={file.id} className="customer-car-attachments__row">
                    <span className="customer-car-attachments__name" title={name}>
                      {name}
                    </span>
                    <span className="customer-car-attachments__date">
                      {formatCustomerCarAttachmentDate(file.createdAt)}
                    </span>
                    <div className="customer-car-attachments__actions">
                      <Button variant="secondary" size="sm" onClick={() => void handleOpen(file)}>
                        열람
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => void handleDownload(file)}>
                        다운로드
                      </Button>
                      {canMutate ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setRenameTarget(file)
                            setRenameValue(file.displayName || file.fileName)
                          }}
                        >
                          이름 변경
                        </Button>
                      ) : null}
                      {canMutate ? (
                        <Button variant="danger" size="sm" onClick={() => void handleDelete(file)}>
                          삭제
                        </Button>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
      <Modal
        open={uploadModalOpen}
        onClose={closeUploadModal}
        ariaLabel="첨부파일 업로드"
        panelClassName="max-w-lg customer-car-attachments__upload-modal"
        closeOnBackdrop={false}
        closeOnEsc={!uploading}
        onEscapeRequest={uploading ? undefined : closeUploadModal}
      >
        <div className="customer-car-attachments__upload-modal-head">
          <h3 className="customer-car-attachments__upload-modal-title">첨부파일 업로드</h3>
        </div>
        <div className="customer-car-attachments__uploader">
          <FileUploader
            accept={UPLOAD_ACCEPT}
            validateFile={validateCarAttachment}
            onFiles={(picked) => {
              void (async () => {
                const ok = await handleUploadFiles(picked)
                if (ok) {
                  setUploadModalOpen(false)
                  setUploadModalError(null)
                }
              })()
            }}
            onInvalidBatch={handleInvalidBatch}
            compact={!isMobile}
            disabled={uploading || loading}
            statusText={uploading ? '업로드 중…' : undefined}
            selectedNames={selectedNames}
            primaryHint="파일을 드래그하거나 클릭하여 업로드"
            hintLines={['JPG · PNG · PDF · XLS · XLSX · CSV, 파일당 최대 25MB']}
          />
        </div>
        {uploadModalError ? (
          <p className="customer-car-attachments__error customer-car-attachments__upload-modal-error" role="alert">
            {uploadModalError}
          </p>
        ) : null}
        <div className="customer-car-attachments__upload-modal-actions">
          <Button type="button" variant="secondary" size="sm" disabled={uploading} onClick={closeUploadModal}>
            닫기
          </Button>
        </div>
      </Modal>
      <StorageRenameDialog
        open={renameTarget != null}
        title="파일 이름 변경"
        value={renameValue}
        onChange={setRenameValue}
        onClose={() => setRenameTarget(null)}
        onSubmit={() => void handleRenameSubmit()}
        footerVariant="workspace"
      />
      {confirmDialog}
    </section>
  )
}
