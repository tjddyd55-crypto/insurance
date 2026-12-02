import { apiRequest, resolveAbsoluteApiUrl } from '../../../lib/apiClient'
import {
  createStorageFileDownloadUrl,
  deleteStorageFile,
  openStorageFile,
  putStoragePresignedFile,
  renameStorageFile,
  type StorageFilePresignResponse,
  type StorageFileRow,
} from '../../storage/api/storageApi'

function assertToken(token: string) {
  if (!token?.trim()) {
    throw new Error('로그인이 필요합니다.')
  }
}

export async function listCustomerCarFiles(
  token: string,
  customerId: number,
  carId: number,
): Promise<StorageFileRow[]> {
  assertToken(token)
  return apiRequest<StorageFileRow[]>(`/api/customers/${customerId}/cars/${carId}/files`, {
    token,
  })
}

export async function presignCustomerCarFile(
  token: string,
  customerId: number,
  carId: number,
  body: { fileName: string; contentType: string; sizeBytes: number },
): Promise<StorageFilePresignResponse> {
  assertToken(token)
  return apiRequest<StorageFilePresignResponse>(
    `/api/customers/${customerId}/cars/${carId}/files/presign`,
    {
      method: 'POST',
      token,
      body: JSON.stringify({
        fileName: body.fileName,
        contentType: body.contentType,
        size: body.sizeBytes,
      }),
    },
  )
}

export async function saveCustomerCarFile(
  token: string,
  customerId: number,
  carId: number,
  body: {
    fileId: number
    fileName: string
    displayName?: string
    objectKey: string
    fileUrl: string
    size: number
    mimeType?: string | null
  },
): Promise<StorageFileRow> {
  assertToken(token)
  return apiRequest<StorageFileRow>(`/api/customers/${customerId}/cars/${carId}/files`, {
    method: 'POST',
    token,
    body: JSON.stringify({
      fileId: body.fileId,
      fileName: body.fileName,
      displayName: body.displayName ?? body.fileName,
      objectKey: body.objectKey,
      fileUrl: body.fileUrl,
      size: body.size,
      mimeType: body.mimeType ?? null,
      content: '',
    }),
  })
}

export async function uploadCustomerCarFiles(
  token: string,
  customerId: number,
  carId: number,
  files: File[],
): Promise<StorageFileRow[]> {
  const saved: StorageFileRow[] = []
  for (const file of files) {
    const contentType = file.type || 'application/octet-stream'
    const presign = await presignCustomerCarFile(token, customerId, carId, {
      fileName: file.name,
      contentType,
      sizeBytes: file.size,
    })
    await putStoragePresignedFile(token, presign, file, contentType, { customerId })
    const row = await saveCustomerCarFile(token, customerId, carId, {
      fileId: presign.fileId,
      fileName: file.name,
      displayName: file.name,
      objectKey: presign.objectKey,
      fileUrl: presign.fileUrl,
      size: file.size,
      mimeType: contentType,
    })
    saved.push(row)
  }
  return saved
}

export async function downloadCustomerCarFile(token: string, fileId: number): Promise<string> {
  return createStorageFileDownloadUrl(token, fileId)
}

export async function viewCustomerCarFile(token: string, fileId: number): Promise<void> {
  await openStorageFile(token, fileId)
}

export async function renameCustomerCarFile(
  token: string,
  fileId: number,
  displayName: string,
): Promise<StorageFileRow> {
  return renameStorageFile(token, fileId, displayName)
}

export async function removeCustomerCarFile(token: string, fileId: number): Promise<void> {
  await deleteStorageFile(token, fileId)
}

export function resolveCustomerCarFileDownloadHref(href: string): string {
  return resolveAbsoluteApiUrl(href)
}