import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { BaseDialog } from '../../../components/dialog/BaseDialog'
import { useConfirmDialog } from '../../../components/dialog'
import FormButton from '../../../components/form/FormButton'
import FormInput from '../../../components/form/FormInput'
import FormTextarea from '../../../components/form/FormTextarea'
import {
  createMaterialShare,
  deleteMaterialShareFile,
  getMaterialShareDetail,
  patchMaterialShare,
  reorderMaterialShareFiles,
  retryMaterialShareConversion,
  uploadMaterialShareFiles,
  type MaterialShareClientSettings,
  type MaterialShareDetail,
  type MaterialShareOwnerFile,
} from '../api'
import {
  DESCRIPTION_MAX,
  MATERIAL_SHARE_PRIVACY_NOTICE_FULL,
  TITLE_MAX,
} from '../materialShare.constants'
import {
  conversionStatusLabel,
  fileAcceptFromAllowedTypes,
  formatMaterialShareBytes,
  isConversionInProgress,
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
}

function fileIcon(kind: string): string {
  if (kind === 'image') return '🖼'
  if (kind === 'pdf') return '📄'
  if (kind === 'html') return '🌐'
  if (kind === 'office') return '📊'
  return '📎'
}

export function MaterialShareEditorModal({
  open,
  materialId,
  token,
  settings,
  usageUsedBytes,
  onClose,
  onSaved,
  onToast,
}: Props) {
  const { confirm, confirmDialog } = useConfirmDialog()
  const [detail, setDetail] = useState<MaterialShareDetail | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploadBusy, setUploadBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const loadDetail = useCallback(async () => {
    if (!token || !materialId) return
    setLoading(true)
    try {
      const data = await getMaterialShareDetail(token, materialId)
      setDetail(data)
      setTitle(data.title)
      setDescription(data.description ?? '')
      setDirty(false)
    } catch (err) {
      onToast(err instanceof Error ? err.message : '자료를 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [materialId, onToast, token])

  useEffect(() => {
    if (!open) return
    if (materialId) {
      void loadDetail()
    } else {
      setDetail(null)
      setTitle('')
      setDescription('')
      setDirty(false)
    }
  }, [open, materialId, loadDetail])

  const files = detail?.files ?? []
  const needsPoll = useMemo(
    () => files.some((f) => f.kind === 'office' && isConversionInProgress(f.conversionStatus)),
    [files],
  )

  useEffect(() => {
    if (!open || !materialId || !token || !needsPoll) return
    const id = window.setInterval(() => {
      void getMaterialShareDetail(token, materialId)
        .then((data) => {
          setDetail(data)
        })
        .catch(() => {})
    }, 3000)
    return () => window.clearInterval(id)
  }, [open, materialId, token, needsPoll])

  const uploadReady = Boolean(materialId) && !loading && detail != null

  const validateUpload = (incoming: File[]): string | null => {
    if (!settings) return '설정을 불러오지 못했습니다.'
    if (!materialId) return '자료를 먼저 저장해 주세요.'
    if (loading || !detail) return '자료 정보를 불러오는 중입니다. 잠시 후 다시 시도해 주세요.'
    const maxFiles = settings.maxFilesPerMaterial
    const maxFileBytes = settings.maxFileBytes
    const quota = settings.perUserQuotaBytes
  if (files.length + incoming.length > maxFiles) {
      return `자료당 최대 ${maxFiles}개 파일까지 업로드할 수 있습니다.`
    }
    let addedBytes = 0
    for (const f of incoming) {
      if (f.size > maxFileBytes) {
        return `「${f.name}」이(가) 파일당 최대 크기(${formatMaterialShareBytes(maxFileBytes)})를 초과합니다.`
      }
      addedBytes += f.size
    }
    if (usageUsedBytes + addedBytes > quota) {
      return `저장 용량 한도(${formatMaterialShareBytes(quota)})를 초과합니다.`
    }
    return null
  }

  const ensureMaterial = async (): Promise<string | null> => {
    if (!token) return null
    if (materialId) return materialId
    const t = title.trim() || '새 자료'
    const created = await createMaterialShare(token, {
      title: t.slice(0, TITLE_MAX),
      description: description.trim().slice(0, DESCRIPTION_MAX) || undefined,
    })
    setDetail({ ...created, files: [], coverFileId: null, totalBytes: 0 } as MaterialShareDetail)
    return created.id
  }

  const handleSave = async () => {
    if (!token) return
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      onToast('제목을 입력해 주세요.')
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
    setSaving(true)
    try {
      let id = materialId
      if (!id) {
        id = await ensureMaterial()
        if (!id) return
      }
      await patchMaterialShare(token, id, {
        title: trimmedTitle,
        description: description.trim() || null,
      })
      setDirty(false)
      onToast('저장했습니다.')
      await loadDetail()
      onSaved()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '저장에 실패했습니다.')
    } finally {
      setSaving(false)
    }
  }

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList?.length || !token) return
    const incoming = Array.from(fileList)
    const validationError = validateUpload(incoming)
    if (validationError) {
      onToast(validationError)
      return
    }
    setUploadBusy(true)
    try {
      let id = materialId
      if (!id) {
        id = await ensureMaterial()
        if (!id) return
      }
      await uploadMaterialShareFiles(token, id, incoming)
      onToast('파일을 추가했습니다.')
      await loadDetail()
      onSaved()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '업로드에 실패했습니다.')
    } finally {
      setUploadBusy(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const moveFile = async (fileId: string, dir: -1 | 1) => {
    if (!token || !materialId || !detail) return
    const sorted = [...detail.files].sort((a, b) => a.sortOrder - b.sortOrder)
    const idx = sorted.findIndex((f) => f.id === fileId)
    const swap = idx + dir
    if (idx < 0 || swap < 0 || swap >= sorted.length) return
    const next = [...sorted]
    ;[next[idx], next[swap]] = [next[swap], next[idx]]
    await reorderMaterialShareFiles(
      token,
      materialId,
      next.map((f) => f.id),
    )
    await loadDetail()
    onSaved()
  }

  const handleDeleteFile = async (file: MaterialShareOwnerFile) => {
    if (!token || !materialId) return
    const ok = await confirm({ title: '파일 삭제', message: `「${file.originalName}」을(를) 삭제하시겠습니까?` })
    if (!ok) return
    try {
      await deleteMaterialShareFile(token, materialId, file.id)
      await loadDetail()
      onSaved()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '삭제에 실패했습니다.')
    }
  }

  const handleRetry = async (file: MaterialShareOwnerFile) => {
    if (!token || !materialId) return
    try {
      await retryMaterialShareConversion(token, materialId, file.id)
      onToast('변환을 다시 시도합니다.')
      await loadDetail()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '재시도에 실패했습니다.')
    }
  }

  const handleCoverChange = async (fileId: string) => {
    if (!token || !materialId) return
    try {
      await patchMaterialShare(token, materialId, { coverFileId: fileId })
      await loadDetail()
      onSaved()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '대표 이미지 설정에 실패했습니다.')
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
    onClose()
  }

  const accept = settings ? fileAcceptFromAllowedTypes(settings.allowedTypes) : ''

  const sortedFiles = [...files].sort((a, b) => a.sortOrder - b.sortOrder)

  return (
    <>
      <BaseDialog
        open={open}
        onClose={() => void requestClose()}
        ariaLabel={materialId ? '자료 편집' : '새 자료'}
        panelPreset="largeForm"
        closeOnBackdrop={false}
        closeOnEsc={false}
        usePortal
        onEscapeRequest={() => void requestClose()}
      >
        <div className="flex flex-col flex-1 min-h-0 text-[var(--text-primary)]">
          <header className="flex-shrink-0 border-b border-[var(--border-default)] px-4 py-3">
            <h2 className="text-lg font-semibold m-0">{materialId ? '자료 편집' : '새 자료'}</h2>
          </header>
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
        <div className="material-shares-editor-privacy" data-testid="material-share-privacy-editor">
          {MATERIAL_SHARE_PRIVACY_NOTICE_FULL}
        </div>
        {loading ? <p>불러오는 중…</p> : null}
        <div className="grid gap-3 md:grid-cols-2">
          <label className="block md:col-span-2">
            <span className="text-sm text-[var(--text-secondary)]">제목 (필수)</span>
            <FormInput
              value={title}
              maxLength={TITLE_MAX}
              onChange={(e) => {
                setTitle(e.target.value)
                setDirty(true)
              }}
            />
          </label>
          <label className="block md:col-span-2">
            <span className="text-sm text-[var(--text-secondary)]">설명</span>
            <FormTextarea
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
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <h3 className="text-sm font-semibold m-0 text-[var(--text-primary)]">파일</h3>
            <FormButton
              variant="secondary"
              size="sm"
              disabled={uploadBusy || !settings?.enabled || !uploadReady}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadBusy ? '업로드 중…' : loading && materialId ? '불러오는 중…' : '파일 추가'}
            </FormButton>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={accept}
              className="sr-only"
              onChange={(e) => void handleFilesSelected(e.target.files)}
            />
          </div>
          <article
            className="material-shares-editor-drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (!uploadReady || uploadBusy) return
              void handleFilesSelected(e.dataTransfer.files)
            }}
          >
            파일을 여기에 놓거나 「파일 추가」를 눌러 주세요.
          </article>
          <div className="material-shares-editor-files mt-2">
            {sortedFiles.map((file, index) => (
              <OwnerFileRow
                key={file.id}
                file={file}
                coverFileId={detail?.coverFileId ?? null}
                token={token}
                isFirst={index === 0}
                isLast={index === sortedFiles.length - 1}
                onMoveUp={() => void moveFile(file.id, -1)}
                onMoveDown={() => void moveFile(file.id, 1)}
                onDelete={() => void handleDeleteFile(file)}
                onRetry={() => void handleRetry(file)}
                onCover={() => void handleCoverChange(file.id)}
              />
            ))}
          </div>
        </section>
          </div>
          <footer className="flex-shrink-0 flex justify-end gap-2 border-t border-[var(--border-default)] px-4 py-3">
            <FormButton variant="secondary" onClick={() => void requestClose()}>
              취소
            </FormButton>
            <FormButton variant="primary" disabled={saving || loading} onClick={() => void handleSave()}>
              저장
            </FormButton>
          </footer>
        </div>
      </BaseDialog>
      {confirmDialog}
    </>
  )
}

function OwnerFileRow({
  file,
  coverFileId,
  isFirst,
  isLast,
  onMoveUp,
  onMoveDown,
  onDelete,
  onRetry,
  onCover,
}: {
  file: MaterialShareOwnerFile
  coverFileId: string | null
  token: string | null
  isFirst: boolean
  isLast: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onDelete: () => void
  onRetry: () => void
  onCover: () => void
}) {
  const status =
    file.kind === 'office' ? conversionStatusLabel(file.conversionStatus) : file.kind === 'image' ? '완료' : '완료'
  return (
    <div className="material-shares-file-row" data-testid={`material-share-file-${file.id}`}>
      <span aria-hidden>{fileIcon(file.kind)}</span>
      <div>
        <div className="material-shares-file-row__name">{file.originalName}</div>
        <div className="material-shares-file-row__sub">
          {formatMaterialShareBytes(file.sizeBytes)} · {status}
          {file.conversionError ? ` · ${file.conversionError}` : ''}
        </div>
        {file.hasThumb ? (
          <label className="text-xs flex items-center gap-1 mt-1">
            <input
              type="radio"
              name="material-share-cover"
              checked={coverFileId === file.id}
              onChange={onCover}
            />
            대표 이미지
          </label>
        ) : null}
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
        <FormButton variant="secondary" size="sm" onClick={onDelete}>
          삭제
        </FormButton>
      </div>
    </div>
  )
}