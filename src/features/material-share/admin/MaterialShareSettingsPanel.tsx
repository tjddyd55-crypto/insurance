import { useCallback, useEffect, useState } from 'react'

import FormButton from '../../../components/form/FormButton'
import FormInput from '../../../components/form/FormInput'
import {
  fetchAdminMaterialShareSettings,
  fetchAdminMaterialShareUsage,
  putAdminMaterialShareSettings,
  type AdminMaterialShareUsage,
  type MaterialShareAllowedType,
  type MaterialShareClientSettings,
} from '../api'
import { ALLOWED_TYPE_LABELS } from '../materialShare.constants'
import { formatMaterialShareBytes } from '../materialShare.utils'
import '../material-share.css'

const ALL_TYPES: MaterialShareAllowedType[] = ['image', 'pdf', 'office', 'html']

type Props = {
  token: string | null
}

export function MaterialShareSettingsPanel({ token }: Props) {
  const [settings, setSettings] = useState<MaterialShareClientSettings | null>(null)
  const [usage, setUsage] = useState<AdminMaterialShareUsage | null>(null)
  const [enabled, setEnabled] = useState(true)
  const [quotaMb, setQuotaMb] = useState('500')
  const [maxFileMb, setMaxFileMb] = useState('30')
  const [maxFiles, setMaxFiles] = useState('20')
  const [maxMaterials, setMaxMaterials] = useState('100')
  const [allowedTypes, setAllowedTypes] = useState<MaterialShareAllowedType[]>([...ALL_TYPES])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    if (!token) return
    const [s, u] = await Promise.all([
      fetchAdminMaterialShareSettings(token),
      fetchAdminMaterialShareUsage(token),
    ])
    setSettings(s)
    setUsage(u)
    setEnabled(s.enabled)
    setQuotaMb(String(Math.round(s.perUserQuotaBytes / (1024 * 1024))))
    setMaxFileMb(String(Math.round(s.maxFileBytes / (1024 * 1024))))
    setMaxFiles(String(s.maxFilesPerMaterial))
    setMaxMaterials(String(s.maxMaterialsPerUser))
    setAllowedTypes(s.allowedTypes)
  }, [token])

  useEffect(() => {
    void load().catch((err) => {
      setMessage(err instanceof Error ? err.message : '설정을 불러오지 못했습니다.')
    })
  }, [load])

  const toggleType = (type: MaterialShareAllowedType) => {
    setAllowedTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type],
    )
  }

  const save = async () => {
    if (!token) return
    setBusy(true)
    setMessage('')
    try {
      const next = await putAdminMaterialShareSettings(token, {
        enabled,
        perUserQuotaBytes: Math.round(Number(quotaMb) * 1024 * 1024),
        maxFileBytes: Math.round(Number(maxFileMb) * 1024 * 1024),
        maxFilesPerMaterial: Number(maxFiles),
        maxMaterialsPerUser: Number(maxMaterials),
        allowedTypes,
      })
      setSettings(next)
      setMessage('저장했습니다.')
      const u = await fetchAdminMaterialShareUsage(token)
      setUsage(u)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '저장에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="material-shares-admin-panel" data-testid="material-share-admin-panel">
      {message ? <p className="text-sm text-[var(--text-secondary)]">{message}</p> : null}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <span>자료 공유 기능 활성화</span>
      </label>
      <div className="material-shares-admin-panel__grid">
        <label>
          <span className="text-sm">사용자당 용량 (MB)</span>
          <FormInput value={quotaMb} onChange={(e) => setQuotaMb(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          <span className="text-sm">파일당 최대 (MB)</span>
          <FormInput value={maxFileMb} onChange={(e) => setMaxFileMb(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          <span className="text-sm">자료당 파일 수</span>
          <FormInput value={maxFiles} onChange={(e) => setMaxFiles(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          <span className="text-sm">사용자당 자료 수</span>
          <FormInput value={maxMaterials} onChange={(e) => setMaxMaterials(e.target.value)} inputMode="numeric" />
        </label>
      </div>
      <fieldset>
        <legend className="text-sm font-medium mb-1">허용 파일 유형</legend>
        <div className="flex flex-wrap gap-3">
          {ALL_TYPES.map((type) => (
            <label key={type} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={allowedTypes.includes(type)}
                onChange={() => toggleType(type)}
              />
              {ALLOWED_TYPE_LABELS[type] ?? type}
            </label>
          ))}
        </div>
      </fieldset>
      {usage ? (
        <AdminUsageBlock usage={usage} />
      ) : null}
      <FormButton variant="primary" disabled={busy || !settings} onClick={() => void save()}>
        저장
      </FormButton>
    </section>
  )
}

function AdminUsageBlock({ usage }: { usage: AdminMaterialShareUsage }) {
  return (
    <div className="text-sm text-[var(--text-secondary)] border border-[var(--border-default)] rounded-lg p-3">
      <p className="m-0">
        전체 사용량: {formatMaterialShareBytes(usage.totalBytes)} · 자료 {usage.totalMaterials} · 파일{' '}
        {usage.totalFiles} · 변환 실패 {usage.conversionFailedCount}
      </p>
      {usage.topUsers.length > 0 ? (
        <ul className="mt-2 mb-0 pl-4">
          {usage.topUsers.slice(0, 10).map((row) => (
            <li key={row.userId}>
              {row.name} ({row.username}) — {formatMaterialShareBytes(row.bytes)}, 자료 {row.materials}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}