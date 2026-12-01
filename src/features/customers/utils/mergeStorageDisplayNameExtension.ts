import { normalizeStorageFileName } from '../../storage/utils/storageFileNameValidation'

/** 표시 이름만 바꿀 때 original_name 의 확장자는 유지한다. */
export function mergeDisplayNameKeepingExtension(nextDisplay: string, originalName: string): string {
  const base = normalizeStorageFileName(nextDisplay)
  if (!base) {
    return ''
  }
  const orig = String(originalName ?? '').trim()
  const dot = orig.lastIndexOf('.')
  if (dot <= 0 || dot >= orig.length - 1) {
    return base
  }
  const ext = orig.slice(dot)
  if (base.toLowerCase().endsWith(ext.toLowerCase())) {
    return base
  }
  return `${base}${ext}`
}