import { BINDER_SOURCES_CHANGED } from '../../personal-binder/hooks/useBinderSourceRefresh'
import FormButton from '../../../components/form/FormButton'
import { toggleStorageSelection, retainFailedSelection, storageBatchDeleteSummary } from '../utils/storageBatchSelection'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError } from '../../../lib/apiClient'
import {
  createStorageFileDownloadUrl,
  createStorageFolder,
  deleteStorageFile,
  deleteStorageFilesBatch,
  deleteStorageFolder,
  fetchStorageFileBinderDeleteImpact,
  getPersonalStorageQuota,
  listStorageFiles,
  listStorageFolders,
  markStorageUploadFailed,
  openStorageFile,
  presignStorageFile,
  putStoragePresignedFile,
  renameStorageFile,
  renameStorageFolder,
  revokeStorageStagedUpload,
  saveStorageFile,
  type StorageFileDownloadLinkEntry,
  type StorageFileRow,
  type StorageFolderRow,
} from '../api/storageApi'
import StorageDeleteDialog from './StorageDeleteDialog'
import GoogleDriveImportButton from '../../google-drive/GoogleDriveImportButton'
import GoogleDriveStoragePanel from '../../google-drive/GoogleDriveStoragePanel'
import StorageExplorerFilePanel from './StorageExplorerFilePanel'
import StorageExplorerToolbar from './StorageExplorerToolbar'
import StorageFileList, { type StorageActionVariant } from './StorageFileList'
import StorageFolderTreePanel from './StorageFolderTreePanel'
import StorageRenameDialog from './StorageRenameDialog'
import StorageToolbar from './StorageToolbar'
import { buildStorageBinderDeleteImpactDetailLines } from '../utils/storageBinderDeleteImpactCopy'
import {
  buildStorageFolderBreadcrumb,
  buildStorageFolderPathLabel,
  filterFilesForExplorerFolder,
  getStorageAncestorFolderIds,
  getStorageExplorerSelectedFolderId,
  getStorageExplorerUploadFolderId,
  readStoredExplorerSelection,
  resolveExplorerSelectionAtBreadcrumbIndex,
  writeStoredExplorerSelection,
  type StorageExplorerPersistScope,
  type StorageExplorerSelection,
} from '../utils/storageFolderTree'
import {
  FILE_NAME_MAX_LENGTH,
  isValidStorageFileName,
  normalizeStorageFileName,
} from '../utils/storageFileNameValidation'

const FOLDER_NAME_MAX_LENGTH = 12
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
])
const FOLDER_NAME_REGEX = /^[A-Za-z0-9 \u3131-\u318e\uac00-\ud7a3]+$/

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name: string }).name === 'AbortError'
  )
}

type RenameTarget =
  | { kind: 'file'; file: StorageFileRow; value: string }
  | { kind: 'folder'; folder: StorageFolderRow; value: string }

type DeleteTarget =
  | { kind: 'file'; file: StorageFileRow }
  | { kind: 'folder'; folder: StorageFolderRow }

type StorageWorkspaceProps = {
  token: string | null
  customerId?: number | null
  title: string
  subtitle?: string
  headerSlot?: ReactNode
  /** 제목·용량 줄 우측 compact 액션(내 저장공간 사용처 보기 등) */
  headerActionsSlot?: ReactNode
  variant: 'pc' | 'mobile'
  /** 파일 패널 layout modifier. 미지정 시 variant 와 동일(모달은 variant=pc + 이 prop 으로 portal 스타일 분리). */
  filePanelLayoutPlatform?: 'pc' | 'mobile'
  /**
   * 행/툴바 액션 버튼 스타일. 기본 'storage'(내 저장공간).
   * 고객 작업영역 모달에서만 'workspace'(메모·상담과 동일 SSOT 버튼)로 넘긴다.
   */
  actionVariant?: StorageActionVariant
  /** PC 고객 파일 등 — 좌측 폴더 트리 + 우측 파일 목록 탐색기 레이아웃 */
  layout?: 'legacy' | 'explorer'
  /** 바인더 자료 추가 등 — 동일 저장공간 UI + 파일을 바인더에 연결 */
  binderPickMode?: boolean
  onAddFileToBinder?: (file: StorageFileRow) => void
  binderPickBusyFileId?: number | null
  /** 모달 내장 시 페이지 제목·여백 축소 */
  embedMode?: boolean
}

function normalizeName(raw: string, maxLength: number): string {
  return maxLength === FILE_NAME_MAX_LENGTH
    ? normalizeStorageFileName(raw, maxLength)
    : String(raw ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLength)
}

function isValidFileName(raw: string): boolean {
  return isValidStorageFileName(raw, FILE_NAME_MAX_LENGTH)
}

function isValidFolderName(raw: string): boolean {
  const value = normalizeName(raw, FOLDER_NAME_MAX_LENGTH)
  return Boolean(value) && FOLDER_NAME_REGEX.test(value)
}

function guessContentType(file: File): string {
  if (file.type && ALLOWED_MIME.has(file.type)) {
    return file.type
  }
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.pdf')) {
    return 'application/pdf'
  }
  if (lower.endsWith('.png')) {
    return 'image/png'
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg'
  }
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  }
  if (lower.endsWith('.xls')) {
    return 'application/vnd.ms-excel'
  }
  if (lower.endsWith('.csv')) {
    return 'text/csv'
  }
  return file.type || 'application/octet-stream'
}

function formatStorageMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0'
  }
  return (bytes / (1024 * 1024)).toFixed(1)
}

function calculateStoragePercent(usedBytes: number, limitBytes: number): number {
  const total = Number.isFinite(limitBytes) && limitBytes > 0 ? limitBytes : 0
  const used = Number.isFinite(usedBytes) && usedBytes > 0 ? usedBytes : 0
  if (total <= 0) {
    return 0
  }
  return (used / total) * 100
}

function storageFileKind(file: StorageFileRow): 'image' | 'pdf' | 'spreadsheet' | 'other' {
  const mime = String(file.mimeType ?? '').toLowerCase()
  const name = String(file.fileName || file.displayName || '').toLowerCase()
  if (mime.startsWith('image/')) {
    return 'image'
  }
  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    return 'pdf'
  }
  if (mime.includes('spreadsheet') || mime.includes('excel') || name.endsWith('.csv') || name.endsWith('.xls') || name.endsWith('.xlsx')) {
    return 'spreadsheet'
  }
  return 'other'
}

export default function StorageWorkspace({
  token,
  customerId = null,
  title,
  subtitle,
  headerSlot,
  headerActionsSlot,
  variant,
  filePanelLayoutPlatform,
  actionVariant = 'storage',
  layout = 'legacy',
  binderPickMode = false,
  onAddFileToBinder,
  binderPickBusyFileId = null,
  embedMode = false,
}: StorageWorkspaceProps) {
  const isMobile = variant === 'mobile'
  const isExplorerLayout = layout === 'explorer' && !isMobile
  const explorerPersistScope = useMemo((): StorageExplorerPersistScope => {
    return customerId != null ? { type: 'customer', customerId } : { type: 'personal' }
  }, [customerId])
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectionIds, setSelectionIds] = useState<Set<number>>(new Set())
  const [batchIds, setBatchIds] = useState<number[]>([])
  const [batchImpactLines, setBatchImpactLines] = useState<string[]>([])
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchSummary, setBatchSummary] = useState('')
  const [folders, setFolders] = useState<StorageFolderRow[]>([])
  const [files, setFiles] = useState<StorageFileRow[]>([])
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<number>>(new Set())
  const [explorerSelection, setExplorerSelection] = useState<StorageExplorerSelection>({ mode: 'all' })
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null)
  const [selectedFileId, setSelectedFileId] = useState<number | null>(null)
  const [searchText, setSearchText] = useState('')
  const [kindFilter, setKindFilter] = useState<'all' | 'image' | 'pdf' | 'spreadsheet'>('all')
  const [sortOrder, setSortOrder] = useState<'name' | 'date-desc'>('date-desc')
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  /** 업로드·이름변경·열기 등 액션 실패 등 (파일 목록 자체 성공 여부와 분리) */
  const [error, setError] = useState('')
  /** 폴더 목록(/storage/folders)만 실패 — 파일 목록이 성공했어도 탭 전체를 DB 에러처럼 보이지 않게 한다 */
  const [foldersLoadError, setFoldersLoadError] = useState('')
  /** 파일 목록(/storage/files) 로드 실패 */
  const [filesListError, setFilesListError] = useState('')
  const [folderPickerOpen, setFolderPickerOpen] = useState(false)

  const [createFolderOpen, setCreateFolderOpen] = useState(false)
  const [createFolderName, setCreateFolderName] = useState('')
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)
  const [deleteDetailLines, setDeleteDetailLines] = useState<string[]>([])
  const [deleteBinderItemCountAck, setDeleteBinderItemCountAck] = useState<number | null>(null)
  const [quota, setQuota] = useState<{
    usedBytes: number
    limitBytes: number
    pendingUploadBytes?: number
  } | null>(null)
  const [quotaLoading, setQuotaLoading] = useState(true)

  const folderOptions = useMemo(
    () => [{ id: null, name: '전체', createdAt: '' } as const, ...folders],
    [folders],
  )

  const storageFolderScope = useMemo(
    () => (customerId != null ? { customerId } : undefined),
    [customerId],
  )

  const filteredFiles = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    const folderScoped = isExplorerLayout
      ? filterFilesForExplorerFolder(files, explorerSelection)
      : files
    const scoped = folderScoped.filter((file) => {
      if (!isExplorerLayout && selectedFolderId !== null && (file.folderId ?? null) !== selectedFolderId) {
        return false
      }
      if (kindFilter !== 'all' && storageFileKind(file) !== kindFilter) {
        return false
      }
      if (!query) {
        return true
      }
      const haystack = `${file.displayName ?? ''} ${file.fileName ?? ''} ${file.originalName ?? ''}`.toLowerCase()
      return haystack.includes(query)
    })
    const sorted = [...scoped]
    if (sortOrder === 'name') {
      sorted.sort((a, b) =>
        String(a.displayName || a.fileName).localeCompare(String(b.displayName || b.fileName), 'ko'),
      )
    } else {
      sorted.sort((a, b) => {
        const aTime = new Date(a.createdAt).getTime()
        const bTime = new Date(b.createdAt).getTime()
        return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0)
      })
    }
    return sorted
  }, [explorerSelection, files, isExplorerLayout, kindFilter, searchText, selectedFolderId, sortOrder])

  const FILE_DOWNLOAD_TTL_MS = 8 * 60 * 1000
  const fileDownloadLinksRef = useRef<Record<number, StorageFileDownloadLinkEntry>>({})
  const [fileDownloadLinks, setFileDownloadLinks] = useState<Record<number, StorageFileDownloadLinkEntry>>({})
  const [fileDownloadFailedIds, setFileDownloadFailedIds] = useState<ReadonlySet<number>>(() => new Set())

  const filteredFileIdsKey = useMemo(
    () =>
      filteredFiles
        .map((f) => f.id)
        .sort((a, b) => a - b)
        .join(','),
    [filteredFiles],
  )

  useEffect(() => {
    if (!token?.trim()) {
      fileDownloadLinksRef.current = {}
      setFileDownloadLinks({})
      setFileDownloadFailedIds(new Set())
      return
    }
    let cancelled = false
    const run = async () => {
      const now = Date.now()
      const tok = token.trim()
      const next: Record<number, StorageFileDownloadLinkEntry> = {}
      const failed = new Set<number>()
      for (const file of filteredFiles) {
        const cached = fileDownloadLinksRef.current[file.id]
        if (cached && now - cached.createdAt < FILE_DOWNLOAD_TTL_MS) {
          next[file.id] = cached
          continue
        }
        try {
          const href = await createStorageFileDownloadUrl(tok, file.id)
          if (cancelled) {
            return
          }
          next[file.id] = { href, createdAt: Date.now() }
        } catch {
          failed.add(file.id)
        }
      }
      fileDownloadLinksRef.current = next
      if (!cancelled) {
        setFileDownloadLinks({ ...next })
        setFileDownloadFailedIds(failed)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [token, filteredFileIdsKey, filteredFiles])

  useEffect(() => {
    if (!token?.trim()) {
      return
    }
    setSelectionMode(false)
    setSelectionIds(new Set())
    setBatchIds([])
    setBatchSummary('')
    setFolders([])
    setFiles([])
    setExplorerSelection({ mode: 'all' })
    setSelectedFolderId(null)
    setSelectedFileId(null)
    setSearchText('')
    setKindFilter('all')
    setSortOrder('date-desc')
    setError('')
    setFoldersLoadError('')
    setFilesListError('')
  }, [customerId, token])

  useEffect(() => {
    if (!isExplorerLayout) {
      return
    }
    const stored = readStoredExplorerSelection(explorerPersistScope)
    setExplorerSelection(stored)
  }, [explorerPersistScope, isExplorerLayout])

  useEffect(() => {
    if (!isExplorerLayout) {
      return
    }
    writeStoredExplorerSelection(explorerPersistScope, explorerSelection)
  }, [explorerPersistScope, explorerSelection, isExplorerLayout])

  const explorerSelectedFolderId = getStorageExplorerSelectedFolderId(explorerSelection)

  useEffect(() => {
    if (!isExplorerLayout || explorerSelectedFolderId == null) {
      return
    }
    setExpandedFolderIds((prev) => {
      const next = new Set(prev)
      for (const ancestorId of getStorageAncestorFolderIds(folders, explorerSelectedFolderId)) {
        next.add(ancestorId)
      }
      next.add(explorerSelectedFolderId)
      return next
    })
  }, [explorerSelectedFolderId, folders, isExplorerLayout])

  useEffect(() => {
    setExpandedFolderIds((prev) => {
      const next = new Set<number>()
      for (const folder of folders) {
        if (prev.has(folder.id) || !prev.size) {
          next.add(folder.id)
        }
      }
      return next
    })
  }, [folders])

  useEffect(() => {
    if (
      explorerSelectedFolderId != null &&
      !folders.some((folder) => folder.id === explorerSelectedFolderId)
    ) {
      setExplorerSelection({ mode: 'all' })
    }
  }, [explorerSelectedFolderId, folders])

  const loadFolders = useCallback(
    async (signal?: AbortSignal) => {
      if (!token?.trim()) {
        setFolders([])
        setFoldersLoadError('')
        return
      }
      setFoldersLoadError('')
      try {
        const rows = await listStorageFolders(token, storageFolderScope, { signal })
        setFolders(rows)
      } catch (e) {
        if (isAbortError(e)) {
          return
        }
        setFolders([])
        setFoldersLoadError(
          e instanceof Error ? e.message : '폴더 목록을 불러오지 못했습니다. 폴더 기능 없이 파일만 표시합니다.',
        )
      }
    },
    [storageFolderScope, token],
  )

  const loadQuota = useCallback(
    async (signal?: AbortSignal) => {
      if (!token?.trim()) {
        setQuota(null)
        setQuotaLoading(false)
        return
      }
      setQuotaLoading(true)
      try {
        const q = await getPersonalStorageQuota(token, { signal })
        setQuota(q)
      } catch (e) {
        if (isAbortError(e)) {
          return
        }
        setQuota(null)
      } finally {
        setQuotaLoading(false)
      }
    },
    [token],
  )

  const loadFiles = useCallback(
    async (signal?: AbortSignal) => {
      if (!token?.trim()) {
        setFiles([])
        return
      }
      const rows = await listStorageFiles(
        token,
        { customerId },
        { signal },
      )
      setFiles(rows)
    },
    [customerId, token],
  )

  useEffect(() => {
    if (!token?.trim()) {
      return
    }
    const controller = new AbortController()
    void loadQuota(controller.signal)
    return () => controller.abort()
  }, [loadQuota, token])

  useEffect(() => {
    if (!token?.trim()) {
      return
    }
    const controller = new AbortController()
    void loadFolders(controller.signal).catch((e) => {
      if (isAbortError(e)) {
        return
      }
      setError(e instanceof Error ? e.message : '폴더 목록을 불러오지 못했습니다.')
    })
    return () => controller.abort()
  }, [loadFolders, token])

  useEffect(() => {
    if (!token?.trim()) {
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setFilesListError('')
    void loadFiles(controller.signal)
      .catch((e) => {
        if (isAbortError(e)) {
          return
        }
        setFilesListError(e instanceof Error ? e.message : '파일 목록을 불러오지 못했습니다.')
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })
    return () => controller.abort()
  }, [loadFiles, token])

  useEffect(() => {
    if (selectedFileId != null && !files.some((file) => file.id === selectedFileId)) {
      setSelectedFileId(null)
    }
  }, [files, selectedFileId])

  const openCreateFolderDialog = useCallback(() => {
    setCreateFolderName('')
    setCreateFolderOpen(true)
  }, [])

  const submitCreateFolder = useCallback(async () => {
    if (!token?.trim() || submitting) {
      return
    }
    const name = normalizeName(createFolderName, FOLDER_NAME_MAX_LENGTH)
    if (!isValidFolderName(name) || name === '전체') {
      setError('폴더 이름은 12자 이내(특수문자 제외)로 입력해 주세요.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const created = await createStorageFolder(token, name, {
        ...storageFolderScope,
        parentId: isExplorerLayout ? getStorageExplorerUploadFolderId(explorerSelection) : null,
      })
      setCreateFolderOpen(false)
      setCreateFolderName('')
      await loadFolders()
      if (isExplorerLayout) {
        setExplorerSelection({ mode: 'folder', folderId: created.id })
        setExpandedFolderIds((prev) => {
          const next = new Set(prev)
          if (created.parentId != null) {
            next.add(created.parentId)
          }
          next.add(created.id)
          return next
        })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '폴더 생성에 실패했습니다.')
    } finally {
      setSubmitting(false)
    }
  }, [
    createFolderName,
    explorerSelection,
    isExplorerLayout,
    loadFolders,
    explorerSelection,
    storageFolderScope,
    submitting,
    token,
  ])

  const validateStoragePickerFile = useCallback((file: File): string | null => {
    const normalizedName = normalizeName(file.name, FILE_NAME_MAX_LENGTH)
    const mimeType = guessContentType(file)
    if (!isValidFileName(normalizedName)) {
      return '파일 이름 형식이 올바르지 않습니다.'
    }
    if (!ALLOWED_MIME.has(mimeType)) {
      return 'JPG, PNG, PDF, XLS, XLSX, CSV만 업로드할 수 있습니다.'
    }
    if (file.size < 1) {
      return '빈 파일은 업로드할 수 없습니다.'
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return '파일 크기는 25MB 이하여야 합니다.'
    }
    return null
  }, [])

  const uploadFiles = useCallback(
    async (selectedFiles: File[] | FileList | null) => {
      if (!token?.trim() || uploading || !selectedFiles?.length) {
        return
      }
      setUploading(true)
      setError('')
      const uploads = Array.isArray(selectedFiles) ? selectedFiles : Array.from(selectedFiles)
      const uploadFailures: { fileName: string; message: string }[] = []
      for (const file of uploads) {
        const normalizedName = normalizeName(file.name, FILE_NAME_MAX_LENGTH)
        const mimeType = guessContentType(file)
        if (!isValidFileName(normalizedName) || !ALLOWED_MIME.has(mimeType) || file.size < 1 || file.size > MAX_UPLOAD_BYTES) {
          uploadFailures.push({ fileName: normalizedName, message: '형식·용량·이름 규칙에 맞지 않습니다.' })
          continue
        }
        let stagedObjectKey: string | null = null
        let uploadFileId: number | null = null
        try {
          const presign = await presignStorageFile(token, {
            fileName: normalizedName,
            contentType: mimeType,
            sizeBytes: file.size,
            customerId,
          })
          uploadFileId = presign.fileId
          stagedObjectKey = presign.objectKey
          await putStoragePresignedFile(token, presign, file, mimeType, { customerId })
          await saveStorageFile(token, {
            fileId: presign.fileId,
            fileName: normalizedName,
            displayName: normalizedName,
            objectKey: presign.objectKey,
            fileUrl: presign.fileUrl,
            size: file.size,
            mimeType,
            folderId: isExplorerLayout ? getStorageExplorerUploadFolderId(explorerSelection) : selectedFolderId,
            customerId,
          })
          stagedObjectKey = null
          uploadFileId = null
        } catch (reason) {
          uploadFailures.push({
            fileName: normalizedName,
            message: reason instanceof Error ? reason.message : '업로드에 실패했습니다.',
          })
          if (uploadFileId != null) {
            try {
              await revokeStorageStagedUpload(token, stagedObjectKey ?? '', {
                customerId,
                fileId: uploadFileId,
              })
            } catch {
              try {
                await markStorageUploadFailed(token, uploadFileId)
              } catch {
                /* orphan cron */
              }
            }
          }
        }
      }
      await Promise.all([loadFiles(), loadQuota()])
      setUploading(false)
      if (uploadFailures.length > 0) {
        const details = uploadFailures
          .map((entry) => `${entry.fileName}: ${entry.message}`)
          .join(' · ')
        setError(`${uploadFailures.length}개 파일 업로드에 실패했습니다. ${details}`)
      }
    },
    [customerId, explorerSelection, isExplorerLayout, loadFiles, loadQuota, selectedFolderId, token, uploading],
  )

  const openRenameFileDialog = useCallback((file: StorageFileRow) => {
    setRenameTarget({ kind: 'file', file, value: file.displayName })
  }, [])

  const openRenameFolderDialog = useCallback((folder: StorageFolderRow) => {
    setRenameTarget({ kind: 'folder', folder, value: folder.name })
  }, [])

  const submitRename = useCallback(async () => {
    if (!token?.trim() || !renameTarget || submitting) {
      return
    }
    const value =
      renameTarget.kind === 'file'
        ? normalizeName(renameTarget.value, FILE_NAME_MAX_LENGTH)
        : normalizeName(renameTarget.value, FOLDER_NAME_MAX_LENGTH)

    const valid = renameTarget.kind === 'file' ? isValidFileName(value) : isValidFolderName(value)
    if (!valid || value === '전체') {
      setError('이름 형식이 올바르지 않습니다.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      if (renameTarget.kind === 'file') {
        const updated = await renameStorageFile(token, renameTarget.file.id, value)
        window.dispatchEvent(new Event(BINDER_SOURCES_CHANGED))
        setFiles((prev) => prev.map((file) => (file.id === updated.id ? updated : file)))
      } else {
        await renameStorageFolder(token, renameTarget.folder.id, value)
        await loadFolders()
      }
      setRenameTarget(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : '이름 변경에 실패했습니다.')
    } finally {
      setSubmitting(false)
    }
  }, [loadFolders, renameTarget, submitting, token])

  const openDeleteFileDialog = useCallback(
    async (file: StorageFileRow) => {
      if (!token?.trim() || submitting || batchBusy) return
      setSubmitting(true)
      setError('')
      try {
        const impact = await fetchStorageFileBinderDeleteImpact(token, file.id)
        setDeleteDetailLines(buildStorageBinderDeleteImpactDetailLines(impact))
        setDeleteBinderItemCountAck(impact.binderItemCount)
        setDeleteTarget({ kind: 'file', file })
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : '바인더 사용 여부를 확인하지 못했습니다.')
      } finally {
        setSubmitting(false)
      }
    },
    [batchBusy, submitting, token],
  )

  const submitDelete = useCallback(async () => {
    if (!token?.trim() || !deleteTarget || submitting) {
      return
    }
    setSubmitting(true)
    setError('')
    try {
      if (deleteTarget.kind === 'file') {
        await deleteStorageFile(token, deleteTarget.file.id, {
          confirmBinderCleanup: deleteDetailLines.length > 0,
          acknowledgedBinderItemCount: deleteBinderItemCountAck ?? undefined,
        })
        setFiles((prev) => prev.filter((file) => file.id !== deleteTarget.file.id))
        await loadQuota()
      } else {
        await deleteStorageFolder(token, deleteTarget.folder.id)
        if (
          isExplorerLayout &&
          explorerSelection.mode === 'folder' &&
          explorerSelection.folderId === deleteTarget.folder.id
        ) {
          setExplorerSelection({ mode: 'all' })
        } else if (selectedFolderId === deleteTarget.folder.id) {
          setSelectedFolderId(null)
        }
        await loadFolders()
      }
      window.dispatchEvent(new Event(BINDER_SOURCES_CHANGED))
      setDeleteTarget(null)
      setDeleteDetailLines([])
      setDeleteBinderItemCountAck(null)
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === 'BINDER_IMPACT_CHANGED') {
          setError('삭제 직전 바인더 사용 범위가 바뀌었습니다. 다시 삭제해 주세요.')
        } else if (e.status === 409) {
          setError(e.message || '바인더에서 사용 중이라 삭제할 수 없습니다.')
        } else if (e.status >= 500 || e.message.includes('DB_ERROR')) {
          setError('파일을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.')
        } else {
          setError(e.message || '삭제에 실패했습니다.')
        }
      } else {
        setError(e instanceof Error ? e.message : '삭제에 실패했습니다.')
      }
    } finally {
      setSubmitting(false)
    }
  }, [
    deleteBinderItemCountAck,
    deleteDetailLines.length,
    deleteTarget,
    explorerSelection,
    isExplorerLayout,
    loadFolders,
    loadQuota,
    selectedFolderId,
    submitting,
    token,
  ])

  const openFile = useCallback(
    async (file: StorageFileRow) => {
      if (!token?.trim()) {
        return
      }
      try {
        await openStorageFile(token, file.id)
      } catch (e) {
        setError(e instanceof Error ? e.message : '파일 열기에 실패했습니다.')
      }
    },
    [token],
  )

  const quotaPercent = useMemo(() => {
    if (!quota) {
      return null
    }
    const percent = calculateStoragePercent(quota.usedBytes, quota.limitBytes)
    const safePercent = Math.min(Math.max(percent, 0), 100)
    return {
      text: percent.toFixed(1),
      safe: safePercent,
    }
  }, [quota])

  const explorerFolderPath = useMemo(
    () => buildStorageFolderPathLabel(folders, explorerSelection),
    [explorerSelection, folders],
  )
  const explorerBreadcrumb = useMemo(
    () => buildStorageFolderBreadcrumb(folders, explorerSelection),
    [explorerSelection, folders],
  )

  const handleSelectExplorerFolder = useCallback((folderId: number | null) => {
    setExplorerSelection(folderId == null ? { mode: 'all' } : { mode: 'folder', folderId })
    setSelectedFileId(null)
  }, [])

  const handleSelectBreadcrumbFolder = useCallback(
    (index: number) => {
      setExplorerSelection(resolveExplorerSelectionAtBreadcrumbIndex(folders, explorerSelection, index))
      setSelectedFileId(null)
    },
    [explorerSelection, folders],
  )

  const resetExplorerFilters = useCallback(() => {
    setSearchText('')
    setKindFilter('all')
    setSortOrder('date-desc')
  }, [])

  const prepareBatchDelete = async () => {
    if (!token || batchBusy || selectionIds.size === 0) return
    setBatchBusy(true)
    setError('')
    try {
      const ids = [...selectionIds]
      if (ids.length > 100) throw new Error('한 번에 100개 이하의 파일을 선택해 주세요.')
      const lines: string[] = []
      for (const id of ids) {
        let impact
        try {
          impact = await fetchStorageFileBinderDeleteImpact(token, id)
        } catch (reason) {
          // A stale row is still sent to batch delete so the server reports NOT_FOUND.
          if (reason instanceof ApiError && reason.status === 404) continue
          throw reason
        }
        if (impact.binderItemCount > 0) {
          const name = files.find((file) => file.id === id)?.displayName ?? String(id)
          lines.push(`${name}: 이 파일은 ${impact.binderCount}개의 바인더에서 사용 중입니다.`)
        }
      }
      if (lines.length) lines.unshift(`선택한 파일 중 ${lines.length}개가 바인더에서 사용 중입니다.`)
      setBatchImpactLines(lines)
      setBatchIds(ids)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '삭제 영향을 확인하지 못했습니다.')
    } finally {
      setBatchBusy(false)
    }
  }

  const submitBatchDelete = async () => {
    if (!token || batchBusy) return
    setBatchBusy(true)
    try {
      const result = await deleteStorageFilesBatch(token, batchIds, batchImpactLines.length > 0)
      if (result.deleted.length) window.dispatchEvent(new Event(BINDER_SOURCES_CHANGED))
      const deleted = new Set(result.deleted)
      setFiles((rows) => rows.filter((row) => !deleted.has(row.id)))
      setSelectionIds((ids) => retainFailedSelection(ids, result.deleted))
      setSelectedFileId((id) => id != null && deleted.has(id) ? null : id)
      setBatchSummary(storageBatchDeleteSummary(result.deleted.length, result.failed.length))
      setBatchIds([])
      await loadQuota()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '선택 삭제에 실패했습니다.')
    } finally {
      setBatchBusy(false)
    }
  }

  const dialogBlock = (
    <>
      <StorageDeleteDialog open={batchIds.length > 0}
        title={`선택한 ${batchIds.length}개 파일을 삭제하시겠습니까?`}
        description="" detailLines={batchImpactLines} loading={batchBusy}
        confirmLabel={batchImpactLines.length ? '파일과 바인더 참조 모두 삭제' : '삭제'}
        onClose={() => { if (!batchBusy) setBatchIds([]) }}
        onConfirm={() => void submitBatchDelete()} />
      <StorageRenameDialog
        open={createFolderOpen}
        title={isExplorerLayout ? `폴더 생성 · ${explorerFolderPath}` : '폴더 생성'}
        value={createFolderName}
        loading={submitting}
        footerVariant={actionVariant}
        folderCreate
        onChange={setCreateFolderName}
        onClose={() => setCreateFolderOpen(false)}
        onSubmit={() => {
          void submitCreateFolder()
        }}
      />

      <StorageRenameDialog
        open={renameTarget != null}
        title={renameTarget?.kind === 'file' ? '파일 이름 변경' : '폴더 이름 변경'}
        value={renameTarget?.value ?? ''}
        loading={submitting}
        footerVariant={actionVariant}
        onChange={(value) => {
          setRenameTarget((prev) => (prev ? { ...prev, value } : prev))
        }}
        onClose={() => setRenameTarget(null)}
        onSubmit={() => {
          void submitRename()
        }}
      />

      <StorageDeleteDialog
        confirmLabel={deleteDetailLines.length ? '파일과 바인더 참조 모두 삭제' : '삭제'}
        open={deleteTarget != null}
        title={
          deleteTarget?.kind === 'file' && deleteDetailLines.length > 0
            ? '바인더에서 사용 중인 자료'
            : deleteTarget?.kind === 'file'
              ? '파일 삭제'
              : '폴더 삭제'
        }
        description={
          deleteTarget?.kind === 'file' && deleteDetailLines.length > 0
            ? `"${deleteTarget.file.displayName}"`
            : deleteTarget?.kind === 'file'
              ? `"${deleteTarget.file.displayName}" 파일을 삭제합니다.`
              : `"${deleteTarget?.folder.name}" 폴더를 삭제합니다.`
        }
        detailLines={deleteTarget?.kind === 'file' ? deleteDetailLines : []}
        loading={submitting}
        footerVariant={actionVariant}
        onClose={() => {
          setDeleteTarget(null)
          setDeleteDetailLines([])
          setDeleteBinderItemCountAck(null)
        }}
        onConfirm={() => {
          void submitDelete()
        }}
      />
    </>
  )

  const driveSection = customerId == null ? (
    <GoogleDriveStoragePanel
      token={token}
      folders={folders}
      files={files}
      currentFolderId={isExplorerLayout ? getStorageExplorerUploadFolderId(explorerSelection) : selectedFolderId}
      onImported={() => {
        void loadFiles()
        void loadQuota()
      }}
      onError={(message) => setError(message)}
    />
  ) : null

  const selectionToolbar = !binderPickMode ? <div className="storage-workspace__selection-toolbar" role="group" aria-label="파일 선택">
        {selectionMode ? <>
          <span role="status">{selectionIds.size}개 선택됨</span>
          <FormButton variant="secondary" size="sm" disabled={batchBusy} onClick={() => setSelectionIds(new Set(filteredFiles.map((file) => file.id)))}>전체 선택</FormButton>
          <FormButton variant="secondary" size="sm" disabled={batchBusy} onClick={() => setSelectionIds(new Set())}>선택 해제</FormButton>
          <FormButton variant="danger" size="sm" disabled={batchBusy || selectionIds.size === 0} onClick={() => void prepareBatchDelete()}>선택 삭제</FormButton>
        </> : null}
        <FormButton variant="secondary" size="sm" disabled={batchBusy || submitting} onClick={() => {
          setSelectionMode((value) => !value)
          setSelectionIds(new Set())
        }}>{selectionMode ? '선택 종료' : '선택'}</FormButton>
      </div> : null

  return (
    <div
      className={[
        'storage-workspace page-shell user-page',
        isExplorerLayout ? 'storage-workspace--explorer' : '',
        embedMode ? 'storage-workspace--embed' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {headerSlot}
      {batchSummary ? <p role="status">{batchSummary}</p> : null}
      <div
        className={[
          'storage-workspace__header',
          headerActionsSlot ? 'storage-workspace__header--with-actions' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="storage-workspace__header-main">
          {title?.trim() && !embedMode ? <h1 className="storage-workspace__title">{title}</h1> : null}
          {title?.trim() && embedMode ? (
            <p className="storage-workspace__subtitle storage-workspace__subtitle--embed">{title}</p>
          ) : null}
          {subtitle ? <p className="storage-workspace__subtitle">{subtitle}</p> : null}
          <p className="storage-workspace__quota" role="status">
            {quotaLoading ? (
              <>개인 저장공간 사용량 불러오는 중…</>
            ) : quota ? (
              <>
                개인 저장소 사용량 {formatStorageMb(quota.usedBytes)} MB / {formatStorageMb(quota.limitBytes)} MB (
                {quotaPercent?.text ?? '0.0'}%)
                {quota.pendingUploadBytes != null && quota.pendingUploadBytes > 0
                  ? ` (업로드 진행 예약 ${formatStorageMb(quota.pendingUploadBytes)} MB)`
                  : ''}
                {customerId != null ? ' (고객 파일·내 저장공간 합산)' : ''}
                <span className="storage-bar" aria-hidden="true">
                  <span className="storage-bar-fill" style={{ width: `${quotaPercent?.safe ?? 0}%` }} />
                </span>
              </>
            ) : (
              <>개인 저장공간 용량 정보를 불러오지 못했습니다.</>
            )}
          </p>
        </div>
        <div className="storage-workspace__header-actions">
          {headerActionsSlot}
          {/* t307 PR-B: 고객 파일 헤더. 내 저장 공간은 t308 폴더 영역 아래 Google Drive 섹션을 쓴다. */}
          {customerId != null ? <GoogleDriveImportButton
            token={token}
            customerId={customerId}
            folderId={isExplorerLayout ? getStorageExplorerUploadFolderId(explorerSelection) : selectedFolderId}
            onImported={(files) => {
              if (files.length) {
                void loadFiles()
                void loadQuota()
              }
            }}
            onError={(message) => setError(message)}
          /> : null}
        </div>
      </div>

      {isExplorerLayout ? (
        <>
          <StorageExplorerToolbar
            selectedFolderPath={explorerFolderPath}
            searchText={searchText}
            kindFilter={kindFilter}
            sortOrder={sortOrder}
            uploading={uploading}
            onSearchChange={setSearchText}
            onKindFilterChange={setKindFilter}
            onSortOrderChange={setSortOrder}
            onResetFilters={resetExplorerFilters}
            onOpenCreateFolder={openCreateFolderDialog}
            validateUploadFile={validateStoragePickerFile}
            onUploadFiles={(selectedFiles) => {
              void uploadFiles(selectedFiles)
            }}
            onUploadInvalidBatch={(failures) => {
              if (failures.length) {
                setError(`${failures.length}개 파일이 형식·용량·이름 규칙에 맞지 않습니다.`)
              }
            }}
          />

          {foldersLoadError ? (
            <p className="storage-workspace__folder-warning" role="status">
              {foldersLoadError}
            </p>
          ) : null}
          {error ? <p className="storage-workspace__error">{error}</p> : null}

          <div className="storage-explorer">
            <div className="storage-explorer__side">
            <StorageFolderTreePanel
              folders={folders}
              files={files}
              selection={explorerSelection}
              expandedFolderIds={expandedFolderIds}
              onSelectFolder={handleSelectExplorerFolder}
              onToggleExpand={(folderId) => {
                setExpandedFolderIds((prev) => {
                  const next = new Set(prev)
                  if (next.has(folderId)) {
                    next.delete(folderId)
                  } else {
                    next.add(folderId)
                  }
                  return next
                })
              }}
              onRenameFolder={openRenameFolderDialog}
              onDeleteFolder={(folder) => setDeleteTarget({ kind: 'folder', folder })}
            />
            {driveSection}
            </div>
            <StorageExplorerFilePanel
              layoutPlatform={filePanelLayoutPlatform ?? variant}
              breadcrumb={explorerBreadcrumb}
              selectionToolbar={selectionToolbar}
              folders={folders}
              files={filteredFiles}
              selectionIds={selectionMode ? selectionIds : undefined}
              onToggleSelection={(id) => { if (!batchBusy) setSelectionIds((ids) => toggleStorageSelection(ids, id)) }}
              isAllFilesView={explorerSelection.mode === 'all'}
              loading={loading}
              listFetchError={filesListError}
              searchActive={Boolean(searchText.trim()) || kindFilter !== 'all'}
              selectedFileId={selectedFileId}
              actionVariant={actionVariant}
              downloadLinksByFileId={fileDownloadLinks}
              downloadLinkFailedIds={fileDownloadFailedIds}
              onSelectFile={setSelectedFileId}
              onOpen={(file) => {
                void openFile(file)
              }}
              onRename={openRenameFileDialog}
              onDelete={openDeleteFileDialog}
              onAddToBinder={binderPickMode ? onAddFileToBinder : undefined}
              binderPickBusyFileId={binderPickBusyFileId}
              onSelectBreadcrumbFolder={handleSelectBreadcrumbFolder}
            />
          </div>
        </>
      ) : (
        <>
          <StorageToolbar
            isMobile={isMobile}
            actionVariant={actionVariant}
            folderOptions={folderOptions}
            selectedFolderId={selectedFolderId}
            folderPickerOpen={folderPickerOpen}
            onOpenFolderPicker={() => setFolderPickerOpen(true)}
            onCloseFolderPicker={() => setFolderPickerOpen(false)}
            onSelectFolder={(folderId) => setSelectedFolderId(folderId)}
            onOpenCreateFolder={openCreateFolderDialog}
            validateUploadFile={validateStoragePickerFile}
            onUploadFiles={(selectedFiles) => {
              void uploadFiles(selectedFiles)
            }}
            onUploadInvalidBatch={(failures) => {
              if (failures.length) {
                setError(`${failures.length}개 파일이 형식·용량·이름 규칙에 맞지 않습니다.`)
              }
            }}
            uploading={uploading}
          />

          {driveSection}

          <div className="storage-workspace__filters" role="search">
            <input
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="파일명 검색"
              className="storage-workspace__search user-form-control"
            />
            <select
              value={kindFilter}
              onChange={(event) => setKindFilter(event.target.value as 'all' | 'image' | 'pdf' | 'spreadsheet')}
              className="storage-workspace__kind-filter"
              aria-label="파일 종류 필터"
            >
              <option value="all">전체 형식</option>
              <option value="image">이미지</option>
              <option value="pdf">PDF</option>
              <option value="spreadsheet">엑셀/CSV</option>
            </select>
            {(searchText.trim() || kindFilter !== 'all' || selectedFolderId !== null) ? (
              <button
                type="button"
                className="storage-workspace__filter-reset"
                onClick={() => {
                  setSearchText('')
                  setKindFilter('all')
                  setSelectedFolderId(null)
                }}
              >
                필터 초기화
              </button>
            ) : null}
          </div>

          <div className="storage-workspace__summary">
            <span>
            표시 {filteredFiles.length}개 / 전체 {files.length}개 · 폴더 {folders.length}개
            {selectedFolderId !== null
              ? ` · 선택 폴더: ${folders.find((folder) => folder.id === selectedFolderId)?.name ?? '폴더'}`
              : ''}
            </span>
            {selectionToolbar}
          </div>

          {foldersLoadError ? (
            <p className="storage-workspace__folder-warning" role="status">
              {foldersLoadError}
            </p>
          ) : null}
          {error ? <p className="storage-workspace__error">{error}</p> : null}

          <StorageFileList
            selectionIds={selectionMode ? selectionIds : undefined}
            onToggleSelection={(id) => { if (!batchBusy) setSelectionIds((ids) => toggleStorageSelection(ids, id)) }}
            folders={folders}
            files={filteredFiles}
            actionVariant={actionVariant}
            loading={loading}
            listFetchError={filesListError}
            selectedFileId={selectedFileId}
            expandedFolderIds={expandedFolderIds}
            onToggleFolder={(folderId) => {
              setExpandedFolderIds((prev) => {
                const next = new Set(prev)
                if (next.has(folderId)) {
                  next.delete(folderId)
                } else {
                  next.add(folderId)
                }
                return next
              })
            }}
            onSelectFile={setSelectedFileId}
            onOpen={(file) => {
              void openFile(file)
            }}
            downloadLinksByFileId={fileDownloadLinks}
            downloadLinkFailedIds={fileDownloadFailedIds}
            onRename={openRenameFileDialog}
            onDelete={openDeleteFileDialog}
            onRenameFolder={openRenameFolderDialog}
            onDeleteFolder={(folder) => setDeleteTarget({ kind: 'folder', folder })}
          />
        </>
      )}

      {dialogBlock}
    </div>
  )
}
