import { useEffect, useState } from 'react'

import FormButton from '../../../../components/form/FormButton'
import { resolveApiUrl } from '../../../../lib/apiClient'
import { OverlayToast } from '../../../../components/OverlayToast'
import { MaterialShareEditorModal } from '../../components/MaterialShareEditorModal'
import {
  MATERIAL_SHARE_CONVERSION_CUSTOMER_NOTE,
  MATERIAL_SHARE_PRIVACY_NOTICE_SHORT,
} from '../../materialShare.constants'
import { formatMaterialShareBytes, formatMaterialShareDate } from '../../materialShare.utils'
import type { MaterialSharesViewProps } from './materialSharesViewProps'
import '../../material-share.css'

type Props = MaterialSharesViewProps & {
  platformClass: 'material-shares-page--pc' | 'material-shares-page--mobile'
}

function OwnerCoverThumb({ materialId, token }: { materialId: string; token: string | null }) {
  const [src, setSrc] = useState<string | null>(null)

  useEffect(() => {
    if (!token) {
      setSrc(null)
      return
    }
    let objectUrl: string | null = null
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(resolveApiUrl(`/api/material-shares/${materialId}/cover-thumb.jpg`), {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok || cancelled) return
        const blob = await res.blob()
        objectUrl = URL.createObjectURL(blob)
        if (!cancelled) setSrc(objectUrl)
      } catch {
        /* ignore */
      }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [materialId, token])

  if (!src) {
    return <div className="material-shares-card__thumb material-shares-card__thumb--empty">미리보기 없음</div>
  }
  return <img className="material-shares-card__thumb" src={src} alt="" loading="lazy" />
}

export function MaterialSharesListBody({
  state,
  token,
  settings,
  onCopyUrl,
  onPreview,
  onDelete,
  confirmDialog,
  platformClass,
}: Props) {
  const usage = state.usage
  const usedPct =
    usage && usage.quotaBytes > 0 ? Math.min(100, (usage.usedBytes / usage.quotaBytes) * 100) : 0

  return (
    <main className={`page material-shares-page ${platformClass} page--with-back`}>
      <header className="material-shares-page__header">
        <div>
          <h1 className="material-shares-page__title">자료 공유</h1>
          <p className="material-shares-page__privacy-short" data-testid="material-share-privacy-short">
            {MATERIAL_SHARE_PRIVACY_NOTICE_SHORT}
          </p>
        </div>
        <div className="material-shares-page__toolbar">
          {usage ? (
            <div className="material-shares-usage">
              <div className="material-shares-usage__label">
                <span>
                  용량 {formatMaterialShareBytes(usage.usedBytes)} / {formatMaterialShareBytes(usage.quotaBytes)}
                </span>
                <span>
                  자료 {usage.materialCount} / {usage.maxMaterials}
                </span>
              </div>
              <div className="material-shares-usage__bar">
                <div className="material-shares-usage__fill" style={{ width: `${usedPct}%` }} />
              </div>
            </div>
          ) : null}
          <FormButton
            variant="primary"
            disabled={!state.featureEnabled || state.loading}
            onClick={() => void state.createAndEdit()}
          >
            새 자료
          </FormButton>
        </div>
      </header>

      {!state.featureEnabled ? (
        <div className="material-shares-disabled-notice">
          관리자에 의해 자료 공유 기능이 비활성화되어 있습니다.
        </div>
      ) : null}

      {state.error ? <p className="text-[var(--text-secondary)]">{state.error}</p> : null}
      {state.loading ? <p>불러오는 중…</p> : null}

      <div className="material-shares-list" data-testid="material-shares-list">
        {state.items.map((item) => (
          <article key={item.id} className="material-shares-card" data-testid="material-share-card">
            {item.coverThumbUrl ? (
              <OwnerCoverThumb materialId={item.id} token={token} />
            ) : (
              <div className="material-shares-card__thumb material-shares-card__thumb--empty">미리보기 없음</div>
            )}
            <div>
              <div className="material-shares-card__head">
                <h2 className="material-shares-card__title">{item.title}</h2>
                <span
                  className={`material-shares-badge ${item.isActive ? 'material-shares-badge--on' : 'material-shares-badge--off'}`}
                >
                  {item.isActive ? '활성' : '비활성'}
                </span>
              </div>
              <p className="material-shares-card__meta">
                파일 {item.fileCount} · {formatMaterialShareBytes(item.totalBytes)} · 조회 {item.viewCount} ·
                수정 {formatMaterialShareDate(item.updatedAt)}
                {item.allowDownload ? ' · 다운로드 허용' : ''}
              </p>
              {state.conversionNoteMaterialIds.has(item.id) ? (
                <p
                  className="material-shares-card__conversion-note"
                  data-testid="material-share-list-conversion-note"
                >
                  {MATERIAL_SHARE_CONVERSION_CUSTOMER_NOTE}
                </p>
              ) : null}
              <CardActions
                onCopy={() => onCopyUrl(item)}
                onPreview={() => onPreview(item)}
                onToggleActive={() => void state.toggleActive(item)}
                onToggleDownload={() => void state.toggleDownload(item)}
                onEdit={() => state.openEdit(item.id)}
                onDelete={() => void onDelete(item)}
              />
            </div>
          </article>
        ))}
      </div>

      <MaterialShareEditorModal
        open={state.editorOpen}
        materialId={state.editingId}
        token={token}
        settings={settings ?? state.settings}
        usageUsedBytes={state.usage?.usedBytes ?? 0}
        onClose={state.closeEditor}
        onSaved={() => void state.onEditorSaved()}
        onToast={state.showToast}
        onConversionPending={state.setMaterialConversionPending}
      />
      {state.toast ? (
        <OverlayToast message={state.toast} className="material-shares-toast" />
      ) : null}
      {confirmDialog}
    </main>
  )
}

function CardActions({
  onCopy,
  onPreview,
  onToggleActive,
  onToggleDownload,
  onEdit,
  onDelete,
}: {
  onCopy: () => void
  onPreview: () => void
  onToggleActive: () => void
  onToggleDownload: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div className="material-shares-card__actions">
      <FormButton variant="secondary" size="sm" onClick={onCopy}>
        주소 복사
      </FormButton>
      <FormButton variant="secondary" size="sm" onClick={onPreview}>
        미리보기
      </FormButton>
      <FormButton variant="secondary" size="sm" onClick={onToggleActive}>
        활성/비활성
      </FormButton>
      <FormButton variant="secondary" size="sm" onClick={onToggleDownload}>
        다운로드 허용
      </FormButton>
      <FormButton variant="secondary" size="sm" onClick={onEdit}>
        편집
      </FormButton>
      <FormButton variant="secondary" size="sm" onClick={onDelete}>
        삭제
      </FormButton>
    </div>
  )
}