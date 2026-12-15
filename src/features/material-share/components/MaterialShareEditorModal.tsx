import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import FileUploader from '../../../components/common/FileUploader'
import { BaseDialog } from '../../../components/dialog/BaseDialog'
import { useConfirmDialog } from '../../../components/dialog'
import FormButton from '../../../components/form/FormButton'
import FormInput from '../../../components/form/FormInput'
import FormTextarea from '../../../components/form/FormTextarea'
import { ApiError, resolveApiUrl } from '../../../lib/apiClient'
import {
  createMaterialShare,
  deleteMaterialShare,
  deleteMaterialShareFile,
  getMaterialShareDetail,
  patchMaterialShare,
  reorderMaterialShareFiles,
  regenerateMaterialShareThumbs,
  regenerateMaterialShareFileThumb,
  retryMaterialShareConversion,
  uploadMaterialShareFileWithProgress,
  type MaterialShareClientSettings,
  type MaterialShareDetail,
  type MaterialShareOwnerFile,
} from '../api'
import {
  DESCRIPTION_MAX,
  MATERIAL_SHARE_PRIVACY_NOTICE_FULL,
  MATERIAL_SHARE_CONVERSION_CUSTOMER_NOTE,
  TITLE_MAX,
} from '../materialShare.constants'
import {
  conversionStatusLabel,
  fileAcceptFromAllowedTypes,
  formatMaterialShareBytes,
  isConversionInProgress,
  materialShareHasOfficeConversionPending,
  materialShareValidateFileExtension,
  isMaterialShareThumbGenerating,
} from '../materialShare.utils'

type Props = {
  open: boolean
  materialId: string | null
  token: string | null
  settings: MaterialShareClientSettings | null
  usageUsedBytes: number
  onClose: () => void
  onSaved: () => void
  onToast: (message: string) => void
  onConversionPending?: (materialId: string, pending: boolean) => void
}

type UploadRowState = 'queued' | 'uploading' | 'done' | 'failed'

type UploadQueueRow = {
  clientId: string
  file: File
  state: UploadRowState
  progress: number
  error: string | null
}

function fileIcon(kind: string): string {
  if (kind === 'image') return '🖼'
  if (kind === 'pdf') return '📄'
  if (kind === 'html') return '🌐'
  if (kind === 'office') return '📊'
  return '📎'
}

let uploadRowSeq = 0

function nextUploadClientId(): string {
  uploadRowSeq += 1
  return `upload-${uploadRowSeq}`
}

export function MaterialShareEditorModal({
  open,
  materialId: materialIdProp,
  token,
  settings,
  usageUsedBytes,
  onClose,
  onSaved,
  onToast,
  onConversionPending,
}: Props) {
  const { confirm, confirmDialog } = useConfirmDialog()
  const titleInputRef = useRef<HTMLInputElement>(null)
  const openedAsCreateFlowRef = useRef(false)
  const savedSuccessfullyRef = useRef(false)
  const autoCreatedByUploadRef = useRef(false)
  const wasOpenRef = useRef(false)

  const [detail, setDetail] = useState<MaterialShareDetail | null>(null)
  const [localMaterialId, setLocalMaterialId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [uploadQueue, setUploadQueue] = useState<UploadQueueRow[]>([])
  const [uploadBatchInFlight, setUploadBatchInFlight] = useState(false)
  const [dirty, setDirty] = useState(false)

  const effectiveMaterialId = materialIdProp ?? localMaterialId

  const syncConversionPending = useCallback(
    (id: string | null, files: MaterialShareOwnerFile[]) => {
      if (!id || !onConversionPending) return
      onConversionPending(id, materialShareHasOfficeConversionPending(files))
    },
    [onConversionPending],
  )

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false
      return
    }
    const opening = !wasOpenRef.current
    wasOpenRef.current = true
    if (opening) {
      openedAsCreateFlowRef.current = !materialIdProp
      savedSuccessfullyRef.current = false
      autoCreatedByUploadRef.current = false
      setLocalMaterialId(null)
      setSaveError('')
      setUploadQueue([])
      setUploadBatchInFlight(false)
    }

    if (materialIdProp && token && opening) {
      setLoading(true)
      void getMaterialShareDetail(token, materialIdProp)
        .then((data) => {
          setDetail(data)
          setTitle(data.title)
          setDescription(data.description ?? '')
          setDirty(false)
          syncConversionPending(materialIdProp, data.files)
        })
        .catch((err) => {
          onToast(err instanceof Error ? err.message : '자료를 불러오지 못했습니다.')
        })
        .finally(() => setLoading(false))
    } else if (opening) {
      setDetail(null)
      setTitle('')
      setDescription('')
      setDirty(false)
      setLoading(false)
    }
  }, [open, materialIdProp, token, onToast, syncConversionPending])

  const files = detail?.files ?? []

  const needsPoll = useMemo(() => {
    const officePending = files.some((f) => f.kind === 'office' && isConversionInProgress(f.conversionStatus))
    const thumbPending =
      isMaterialShareThumbGenerating(detail?.effectiveThumb?.status) ||
      files.some((f) => isMaterialShareThumbGenerating(f.thumbStatus))
    return officePending || thumbPending
  }, [files, detail?.effectiveThumb?.status])

  useEffect(() => {
    if (!open || !effectiveMaterialId || !token || !needsPoll) return
    const id = window.setInterval(() => {
      void getMaterialShareDetail(token, effectiveMaterialId)
        .then((data) => {
          setDetail(data)
          syncConversionPending(effectiveMaterialId, data.files)
        })
        .catch(() => {})
    }, 4000)
    return () => window.clearInterval(id)
  }, [open, effectiveMaterialId, token, needsPoll, syncConversionPending])

  const editorShowsConversionNote = materialShareHasOfficeConversionPending(files)

  const inFlightUploadCount = useMemo(
    () => uploadQueue.filter((r) => r.state === 'queued' || r.state === 'uploading').length,
    [uploadQueue],
  )

  const validateFile = useCallback(
    (file: File): string | null => {
      if (!settings) return '설정을 불러오지 못했습니다.'
      const extMsg = materialShareValidateFileExtension(file.name, settings.allowedTypes)
      if (extMsg) return extMsg
      if (file.size > settings.maxFileBytes) {
        return `「${file.name}」이(가) 파일당 최대 크기(${formatMaterialShareBytes(settings.maxFileBytes)})를 초과합니다.`
      }
      const maxFiles = settings.maxFilesPerMaterial
      if (files.length + inFlightUploadCount >= maxFiles) {
        return `자료당 최대 ${maxFiles}개 파일까지 업로드할 수 있습니다.`
      }
      if (usageUsedBytes + file.size > settings.perUserQuotaBytes) {
        return `저장 용량 한도(${formatMaterialShareBytes(settings.perUserQuotaBytes)})를 초과합니다.`
      }
      return null
    },
    [settings, files.length, inFlightUploadCount, usageUsedBytes],
  )

  const ensureMaterialForUpload = async (): Promise<string | null> => {
    if (!token) return null
    if (effectiveMaterialId) return effectiveMaterialId
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      onToast('제목을 먼저 입력해 주세요.')
      titleInputRef.current?.focus()
      return null
    }
    if (trimmedTitle.length > TITLE_MAX) {
      onToast(`제목은 ${TITLE_MAX}자 이내로 입력해 주세요.`)
      return null
    }
    const created = await createMaterialShare(token, {
      title: trimmedTitle.slice(0, TITLE_MAX),
      description: description.trim().slice(0, DESCRIPTION_MAX) || undefined,
    })
    autoCreatedByUploadRef.current = true
    setLocalMaterialId(created.id)
    setDetail({
      id: created.id,
      title: created.title,
      description: created.description,
      isActive: created.isActive,
      allowDownload: created.allowDownload,
      viewCount: created.viewCount,
      totalBytes: 0,
      coverFileId: null,
      effectiveThumb: created.effectiveThumb,
      shareUrl: created.shareUrl,
      shareToken: created.shareToken,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
      files: [],
    })
    return created.id
  }

  const mergeUploadedFiles = (uploaded: MaterialShareOwnerFile[]) => {
    if (!uploaded.length) return
    setDetail((prev) => {
      if (!prev) return prev
      const existingIds = new Set(prev.files.map((f) => f.id))
      const merged = [...prev.files]
      let addedBytes = 0
      for (const f of uploaded) {
        if (!existingIds.has(f.id)) {
          merged.push(f)
          addedBytes += f.sizeBytes
        }
      }
      merged.sort((a, b) => a.sortOrder - b.sortOrder)
      const next = { ...prev, files: merged, totalBytes: prev.totalBytes + addedBytes }
      syncConversionPending(prev.id, merged)
      return next
    })
    onSaved()
  }

  const runUploadRow = async (materialId: string, row: UploadQueueRow) => {
    setUploadQueue((prev) =>
      prev.map((r) => (r.clientId === row.clientId ? { ...r, state: 'uploading', progress: 0, error: null } : r)),
    )
    try {
      const uploaded = await uploadMaterialShareFileWithProgress(token, materialId, row.file, (percent) => {
        setUploadQueue((prev) =>
          prev.map((r) => (r.clientId === row.clientId ? { ...r, progress: percent } : r)),
        )
      })
      mergeUploadedFiles(uploaded)
      setUploadQueue((prev) =>
        prev.map((r) => (r.clientId === row.clientId ? { ...r, state: 'done', progress: 100 } : r)),
      )
      onToast('파일이 추가되었습니다.')
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : err instanceof Error ? err.message : '업로드에 실패했습니다.'
      setUploadQueue((prev) =>
        prev.map((r) => (r.clientId === row.clientId ? { ...r, state: 'failed', error: message } : r)),
      )
    }
  }

  const processUploadBatch = async (incoming: File[]) => {
    if (!incoming.length || uploadBatchInFlight) return
    setUploadBatchInFlight(true)
    try {
      const materialId = await ensureMaterialForUpload()
      if (!materialId) return

      const rows: UploadQueueRow[] = incoming.map((file) => ({
        clientId: nextUploadClientId(),
        file,
        state: 'queued',
        progress: 0,
        error: null,
      }))
      setUploadQueue((prev) => [...prev, ...rows])

      for (const row of rows) {
        await runUploadRow(materialId, row)
      }
    } finally {
      setUploadBatchInFlight(false)
    }
  }

  const handleInvalidBatch = (failures: { file: File; message: string }[]) => {
    for (const f of failures) {
      onToast(f.message)
    }
  }

  const retryUploadRow = (row: UploadQueueRow) => {
    if (!effectiveMaterialId || uploadBatchInFlight) return
    void (async () => {
      setUploadBatchInFlight(true)
      try {
        await runUploadRow(effectiveMaterialId, { ...row, state: 'queued', error: null })
      } finally {
        setUploadBatchInFlight(false)
      }
    })()
  }

  const handleSave = async () => {
    if (!token) return
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      onToast('제목을 입력해 주세요.')
      titleInputRef.current?.focus()
      return
    }
    if (trimmedTitle.length > TITLE_MAX) {
      onToast(`제목은 ${TITLE_MAX}자 이내로 입력해 주세요.`)
      return
    }
    if (description.length > DESCRIPTION_MAX) {
      onToast(`설명은 ${DESCRIPTION_MAX}자 이내로 입력해 주세요.`)
      return
    }
    setSaveError('')
    setSaving(true)
    try {
      let id = effectiveMaterialId
      if (!id) {
        id = await ensureMaterialForUpload()
        if (!id) return
      }
      await patchMaterialShare(token, id, {
        title: trimmedTitle,
        description: description.trim() || null,
      })
      savedSuccessfullyRef.current = true
      autoCreatedByUploadRef.current = false
      setDirty(false)
      const toastMessage = openedAsCreateFlowRef.current
        ? '자료가 등록되었습니다.'
        : '저장되었습니다.'
      onToast(toastMessage)
      onSaved()
      onClose()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '저장에 실패했습니다.')
    } finally {
      setSaving(false)
    }
  }

  const moveFile = async (fileId: string, dir: -1 | 1) => {
    if (!token || !effectiveMaterialId || !detail) return
    const sorted = [...detail.files].sort((a, b) => a.sortOrder - b.sortOrder)
    const idx = sorted.findIndex((f) => f.id === fileId)
    const swap = idx + dir
    if (idx < 0 || swap < 0 || swap >= sorted.length) return
    const next = [...sorted]
    ;[next[idx], next[swap]] = [next[swap], next[idx]]
    await reorderMaterialShareFiles(
      token,
      effectiveMaterialId,
      next.map((f) => f.id),
    )
    const data = await getMaterialShareDetail(token, effectiveMaterialId)
    setDetail(data)
    syncConversionPending(effectiveMaterialId, data.files)
    onSaved()
  }

  const handleDeleteFile = async (file: MaterialShareOwnerFile) => {
    if (!token || !effectiveMaterialId) return
    const ok = await confirm({ title: '파일 삭제', message: `「${file.originalName}」을(를) 삭제하시겠습니까?` })
    if (!ok) return
    try {
      await deleteMaterialShareFile(token, effectiveMaterialId, file.id)
      const data = await getMaterialShareDetail(token, effectiveMaterialId)
      setDetail(data)
      syncConversionPending(effectiveMaterialId, data.files)
      onSaved()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '삭제에 실패했습니다.')
    }
  }

  const handleRetry = async (file: MaterialShareOwnerFile) => {
    if (!token || !effectiveMaterialId) return
    try {
      await retryMaterialShareConversion(token, effectiveMaterialId, file.id)
      onToast('변환을 다시 시도합니다.')
      const data = await getMaterialShareDetail(token, effectiveMaterialId)
      setDetail(data)
      syncConversionPending(effectiveMaterialId, data.files)
    } catch (err) {
      onToast(err instanceof Error ? err.message : '재시도에 실패했습니다.')
    }
  }

  const handleCoverChange = async (fileId: string | null) => {
    if (!token || !effectiveMaterialId) return
    try {
      await patchMaterialShare(token, effectiveMaterialId, { coverFileId: fileId })
      const data = await getMaterialShareDetail(token, effectiveMaterialId)
      setDetail(data)
      onSaved()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '대표 이미지 설정에 실패했습니다.')
    }
  }

  const handleRegenerateThumbs = async (opts?: { all?: boolean }) => {
    if (!token || !effectiveMaterialId) return
    try {
      await regenerateMaterialShareThumbs(token, effectiveMaterialId, opts)
      const data = await getMaterialShareDetail(token, effectiveMaterialId)
      setDetail(data)
      onSaved()
      onToast('썸네일을 다시 생성합니다.')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '썸네일 재생성에 실패했습니다.')
    }
  }

  const handleRegenerateFileThumb = async (fileId: string) => {
    if (!token || !effectiveMaterialId) return
    try {
      await regenerateMaterialShareFileThumb(token, effectiveMaterialId, fileId)
      const data = await getMaterialShareDetail(token, effectiveMaterialId)
      setDetail(data)
      onSaved()
      onToast('썸네일을 다시 생성합니다.')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '썸네일 재생성에 실패했습니다.')
    }
  }

  const requestClose = async () => {
    if (dirty) {
      const ok = await confirm({
        title: '닫기',
        message: '변경사항이 저장되지 않았습니다. 닫으시겠습니까?',
      })
      if (!ok) return
    }

    if (
      autoCreatedByUploadRef.current &&
      !savedSuccessfullyRef.current &&
      effectiveMaterialId &&
      token
    ) {
      const ok = await confirm({
        title: '닫기',
        message: '저장하지 않은 자료는 삭제됩니다.',
      })
      if (!ok) return
      try {
        await deleteMaterialShare(token, effectiveMaterialId)
        onSaved()
      } catch (err) {
        onToast(err instanceof Error ? err.message : '임시 자료 삭제에 실패했습니다.')
        return
      }
    }

    if (effectiveMaterialId) {
      syncConversionPending(effectiveMaterialId, files)
    }
    onClose()
  }

  const accept = settings ? fileAcceptFromAllowedTypes(settings.allowedTypes) : ''
  const uploaderDisabled =
    uploadBatchInFlight ||
    saving ||
    !settings?.enabled ||
    (Boolean(materialIdProp) && (loading || !detail))
  const uploaderStatus = uploadBatchInFlight ? '업로드 중…' : undefined

  const hintLines = settings
    ? [
        `지원 형식: ${settings.allowedTypes.join(', ')}`,
        `파일당 최대 ${formatMaterialShareBytes(settings.maxFileBytes)} · 자료당 최대 ${settings.maxFilesPerMaterial}개`,
      ]
    : undefined

  const sortedFiles = [...files].sort((a, b) => a.sortOrder - b.sortOrder)
  const activeUploadRows = uploadQueue.filter((r) => r.state !== 'done')
  const sessionHeaderLabel = openedAsCreateFlowRef.current ? '새 자료' : '자료 편집'

  return (
    <>
      <BaseDialog
        open={open}
        onClose={() => void requestClose()}
        ariaLabel={sessionHeaderLabel}
        panelPreset="largeForm"
        closeOnBackdrop={false}
        closeOnEsc={false}
        usePortal
        onEscapeRequest={() => void requestClose()}
      >
        <div className="flex flex-col flex-1 min-h-0 text-[var(--text-primary)]">
          <header className="flex-shrink-0 border-b border-[var(--border-default)] px-4 py-3">
            <h2 className="text-lg font-semibold m-0">{sessionHeaderLabel}</h2>
          </header>
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
            <div className="material-shares-editor-privacy" data-testid="material-share-privacy-editor">
              {MATERIAL_SHARE_PRIVACY_NOTICE_FULL}
            </div>
            {loading ? <p>불러오는 중…</p> : null}
            {editorShowsConversionNote ? (
              <p className="material-shares-conversion-note" data-testid="material-share-conversion-note">
                {MATERIAL_SHARE_CONVERSION_CUSTOMER_NOTE}
              </p>
            ) : null}
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block md:col-span-2 text-sm text-[var(--text-secondary)]">
                제목 (필수)
                <FormInput
                  ref={titleInputRef}
                  className="mt-1 w-full"
                  value={title}
                  maxLength={TITLE_MAX}
                  onChange={(e) => {
                    setTitle(e.target.value)
                    setDirty(true)
                  }}
                />
              </label>
              <label className="block md:col-span-2 text-sm text-[var(--text-secondary)]">
                설명
                <FormTextarea
                  className="mt-1 w-full"
                  value={description}
                  maxLength={DESCRIPTION_MAX}
                  rows={3}
                  onChange={(e) => {
                    setDescription(e.target.value)
                    setDirty(true)
                  }}
                />
              </label>
            </div>
            <section className="mt-4">
              <h3 className="text-sm font-semibold m-0 mb-2 text-[var(--text-primary)]">파일</h3>
              <div data-testid="material-share-file-uploader">
                <FileUploader
                  accept={accept}
                  multiple
                  disabled={uploaderDisabled}
                  validateFile={validateFile}
                  onFiles={(picked) => void processUploadBatch(picked)}
                  onInvalidBatch={handleInvalidBatch}
                  statusText={uploaderStatus}
                  primaryHint="파일을 드래그하거나 클릭하여 선택하세요."
                  hintLines={hintLines}
                />
              </div>
              {sortedFiles.length > 0 ? (
                <MaterialShareCoverSection
                  coverFileId={detail?.coverFileId ?? null}
                  files={sortedFiles}
                  onCoverAuto={() => void handleCoverChange(null)}
                  onCoverFile={(id) => void handleCoverChange(id)}
                />
              ) : null}
              <div className="flex justify-end mt-2">
                <FormButton
                  variant="secondary"
                  size="sm"
                  disabled={!effectiveMaterialId || sortedFiles.length === 0}
                  onClick={() => void handleRegenerateThumbs()}
                  data-testid="material-share-editor-regenerate-thumbs"
                >
                  썸네일 다시 만들기
                </FormButton>
              </div>
              <div className="material-shares-editor-files mt-2">
                {activeUploadRows.map((row) => (
                  <UploadingFileRow key={row.clientId} row={row} onRetry={() => retryUploadRow(row)} />
                ))}
                {sortedFiles.map((file, index) => (
                  <OwnerFileRow
                    key={file.id}
                    file={file}
                    isFirst={index === 0}
                    isLast={index === sortedFiles.length - 1}
                    onMoveUp={() => void moveFile(file.id, -1)}
                    onMoveDown={() => void moveFile(file.id, 1)}
                    onDelete={() => void handleDeleteFile(file)}
                    onRetry={() => void handleRetry(file)}
                    materialId={effectiveMaterialId}
                    token={token}
                    onRegenerateThumb={() => void handleRegenerateFileThumb(file.id)}
                  />
                ))}
              </div>
            </section>
            {saveError ? (
              <p className="material-shares-editor-save-error" role="alert">
                {saveError}
              </p>
            ) : null}
          </div>
          <footer className="flex-shrink-0 flex justify-end gap-2 border-t border-[var(--border-default)] px-4 py-3">
            <FormButton variant="secondary" onClick={() => void requestClose()} disabled={saving}>
              취소
            </FormButton>
            <FormButton
              variant="primary"
              disabled={saving || loading || uploadBatchInFlight}
              onClick={() => void handleSave()}
            >
              {saving ? '저장 중…' : '저장'}
            </FormButton>
          </footer>
        </div>
      </BaseDialog>
      {confirmDialog}
    </>
  )
}

function uploadStateLabel(row: UploadQueueRow): string {
  if (row.state === 'queued') return '대기'
  if (row.state === 'uploading') return `업로드 중 (${row.progress}%)`
  if (row.state === 'done') return '완료'
  return '실패'
}

function UploadingFileRow({ row, onRetry }: { row: UploadQueueRow; onRetry: () => void }) {
  return (
    <div
      className="material-shares-file-row material-shares-file-row--upload"
      data-testid={`material-share-upload-row-${row.clientId}`}
      data-state={row.state}
    >
      <span aria-hidden>📎</span>
      <div className="material-shares-file-row__main">
        <div className="material-shares-file-row__name" title={row.file.name}>
          {row.file.name}
        </div>
        <div className="material-shares-file-row__sub">
          {formatMaterialShareBytes(row.file.size)} · {uploadStateLabel(row)}
          {row.error ? ` · ${row.error}` : ''}
        </div>
      </div>
      <div className="material-shares-file-row__controls">
        {row.state === 'failed' ? (
          <FormButton variant="secondary" size="sm" onClick={onRetry}>
            재시도
          </FormButton>
        ) : null}
      </div>
    </div>
  )
}

function MaterialShareCoverSection({
  coverFileId,
  files,
  onCoverAuto,
  onCoverFile,
}: {
  coverFileId: string | null
  files: MaterialShareOwnerFile[]
  onCoverAuto: () => void
  onCoverFile: (fileId: string) => void
}) {
  return (
    <div className="material-shares-editor-cover" data-testid="material-share-cover-section">
      <p className="material-shares-editor-cover__title">대표 썸네일</p>
      <label className="text-xs flex items-center gap-1">
        <input
          type="radio"
          name="material-share-cover"
          checked={coverFileId == null}
          onChange={onCoverAuto}
        />
        자동 (첫 번째 파일)
      </label>
      {files
        .filter((f) => f.hasThumb)
        .map((f) => (
          <label key={f.id} className="text-xs flex items-center gap-1 mt-1">
            <input
              type="radio"
              name="material-share-cover"
              checked={coverFileId === f.id}
              onChange={() => onCoverFile(f.id)}
            />
            {f.originalName}
          </label>
        ))}
    </div>
  )
}

function OwnerFileRow({
  file,
  materialId,
  token,
  isFirst,
  isLast,
  onMoveUp,
  onMoveDown,
  onDelete,
  onRetry,
  onRegenerateThumb,
}: {
  file: MaterialShareOwnerFile
  materialId: string | null
  token: string | null
  isFirst: boolean
  isLast: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onDelete: () => void
  onRetry: () => void
  onRegenerateThumb: () => void
}) {
  const conversionBadge =
    file.kind === 'office' ? conversionStatusLabel(file.conversionStatus) : null
  return (
    <div className="material-shares-file-row" data-testid={`material-share-file-${file.id}`}>
      <FileRowMiniThumb file={file} materialId={materialId} token={token} />
      <div className="material-shares-file-row__main">
        <div className="material-shares-file-row__name" title={file.originalName}>
          {file.originalName}
        </div>
        <div className="material-shares-file-row__sub">
          {formatMaterialShareBytes(file.sizeBytes)}
          {conversionBadge ? (
            <span className="material-shares-file-row__badge">{conversionBadge}</span>
          ) : null}
          {file.conversionError ? ` · ${file.conversionError}` : ''}
          {file.thumbStatus === 'generating' ? (
            <span className="material-shares-file-row__badge">썸네일 생성 중…</span>
          ) : null}
          {file.thumbStatus === 'failed' && file.thumbError ? ` · ${file.thumbError}` : ''}
          {file.kind === 'html' && file.htmlScriptSupport === 'limited' ? (
            <span className="material-shares-file-row__html-script-warn">
              이 HTML의 일부 스크립트는 공유 화면에서 실행되지 않습니다. 표시는 자동으로 맞춥니다.
            </span>
          ) : null}
        </div>
      </div>
      <div className="material-shares-file-row__controls">
        <FormButton variant="secondary" size="sm" disabled={isFirst} onClick={onMoveUp} aria-label="위로">
          ↑
        </FormButton>
        <FormButton variant="secondary" size="sm" disabled={isLast} onClick={onMoveDown} aria-label="아래로">
          ↓
        </FormButton>
        {file.conversionStatus === 'failed' ? (
          <FormButton variant="secondary" size="sm" onClick={onRetry}>
            재시도
          </FormButton>
        ) : null}
        {file.thumbStatus === 'failed' ? (
          <FormButton variant="secondary" size="sm" onClick={onRegenerateThumb}>
            다시 생성
          </FormButton>
        ) : null}
        <FormButton variant="secondary" size="sm" onClick={onDelete}>
          삭제
        </FormButton>
      </div>
    </div>
  )
}

function FileRowMiniThumb({
  file,
  materialId,
  token,
}: {
  file: MaterialShareOwnerFile
  materialId: string | null
  token: string | null
}) {
  const [src, setSrc] = useState<string | null>(null)

  useEffect(() => {
    if (!file.hasThumb || !token || !materialId) {
      setSrc(null)
      return
    }
    let objectUrl: string | null = null
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(
          resolveApiUrl(
            `/api/material-shares/${materialId}/files/${encodeURIComponent(file.id)}/thumb.jpg`,
          ),
          { headers: { Authorization: `Bearer ${token}` } },
        )
        if (!res.ok || cancelled) return
        const blob = await res.blob()
        objectUrl = URL.createObjectURL(blob)
        if (!cancelled) setSrc(objectUrl)
      } catch {
        /* per-file mini thumb optional */
      }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [file.hasThumb, file.id, materialId, token])

  if (!file.hasThumb) {
    return (
      <span
        className="material-shares-file-row__mini-thumb material-shares-file-row__mini-thumb--placeholder"
        aria-hidden
      >
        {fileIcon(file.kind)}
      </span>
    )
  }
  if (!src) {
    return (
      <span className="material-shares-file-row__mini-thumb material-shares-file-row__mini-thumb--placeholder">
        …
      </span>
    )
  }
  return <img className="material-shares-file-row__mini-thumb" src={src} alt="" />
}