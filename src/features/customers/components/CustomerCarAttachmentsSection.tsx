import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { FormButton } from '../../../components/form'
import { useConfirmDialog } from '../../../components/dialog'
import StorageRenameDialog from '../../storage/components/StorageRenameDialog'
import {
  CustomerWorkspaceDangerActionButton,
  CustomerWorkspaceItemActions,
  CustomerWorkspaceSecondaryActionButton,
} from './CustomerWorkspaceActionButtons'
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
import { takeFilesAndResetInput } from '../utils/takeFilesAndResetInput'
import { formatKstDateTimeDisplay } from '../../../utils/displayDateTime'

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
])

function formatAttachedDate(iso: string): string {
  const text = formatKstDateTimeDisplay(iso, '')
  if (!text) {
    return '—'
  }
  return text.split(' ')[0] ?? text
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
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const { confirm, confirmDialog } = useConfirmDialog()

  const [collapsed, setCollapsed] = useState(true)
  const [files, setFiles] = useState<StorageFileRow[]>([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [renameTarget, setRenameTarget] = useState<StorageFileRow | null>(null)
  const [renameValue, setRenameValue] = useState('')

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

  const handlePickFiles = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const handleFileInputChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const tok = token?.trim()
      const picked = takeFilesAndResetInput(event.target)
      if (!tok || !picked.length) {
        return
      }
      const accepted = picked.filter((file) => {
        const mime = (file.type || '').toLowerCase()
        return ALLOWED_MIME.has(mime) && file.size > 0 && file.size <= MAX_UPLOAD_BYTES
      })
      if (accepted.length === 0) {
        setError('PDF·이미지 등 허용 형식만 업로드할 수 있습니다. (최대 25MB)')
        return
      }
      setUploading(true)
      setError(null)
      try {
        const saved = await uploadCustomerCarFiles(tok, customerId, carId, accepted)
        setFiles((prev) => [...saved, ...prev])
        setCollapsed(false)
      } catch (e) {
        setError(e instanceof Error ? e.message : '업로드에 실패했습니다.')
      } finally {
        setUploading(false)
      }
    },
    [carId, customerId, token],
  )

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
  const heading =
    count > 0 ? `첨부파일 (${count})` : '첨부파일'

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
          <FormButton
            htmlType="button"
            size="sm"
            variant="secondary"
            disabled={uploading || loading}
            onClick={handlePickFiles}
          >
            {uploading ? '업로드 중…' : '파일 첨부'}
          </FormButton>
        ) : null}
        <input
          ref={fileInputRef}
          type="file"
          className="customer-car-attachments__file-input"
          accept=".pdf,.jpg,.jpeg,.png,image/jpeg,image/png,application/pdf"
          multiple
          onChange={(event) => void handleFileInputChange(event)}
        />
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
                    <span className="customer-car-attachments__date">{formatAttachedDate(file.createdAt)}</span>
                    <CustomerWorkspaceItemActions className="customer-car-attachments__actions">
                      <CustomerWorkspaceSecondaryActionButton onClick={() => void handleOpen(file)}>
                        열람
                      </CustomerWorkspaceSecondaryActionButton>
                      <CustomerWorkspaceSecondaryActionButton onClick={() => void handleDownload(file)}>
                        다운로드
                      </CustomerWorkspaceSecondaryActionButton>
                      {canMutate ? (
                        <CustomerWorkspaceSecondaryActionButton
                          onClick={() => {
                            setRenameTarget(file)
                            setRenameValue(file.displayName || file.fileName)
                          }}
                        >
                          이름 변경
                        </CustomerWorkspaceSecondaryActionButton>
                      ) : null}
                      {canMutate ? (
                        <CustomerWorkspaceDangerActionButton onClick={() => void handleDelete(file)}>
                          삭제
                        </CustomerWorkspaceDangerActionButton>
                      ) : null}
                    </CustomerWorkspaceItemActions>
                  </li>
                )
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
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