import { useConfirmDialog } from '../../../components/dialog'
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../../../lib/apiClient'
import { FormButton } from '../../../components/form'
import {
  applyInsuranceClaimDocumentPreset,
  fetchInsuranceClaimDocumentPreset,
  openInsuranceClaimDocumentPresetTestPdf,
  type ClaimDocumentPresetSummary,
} from '../api/insuranceClaimAdminApi'
import type { PdfFieldSpec } from '../../pdf-engine/types'

type Props = {
  token: string
  documentId: number
  onFieldsPatched: (fields: PdfFieldSpec[]) => void
}

export default function InsuranceClaimPresetPanel({ token, documentId, onFieldsPatched }: Props) {
  const { confirm, confirmDialog } = useConfirmDialog()
  const [loading, setLoading] = useState(true)
  const [applying, setApplying] = useState(false)
  const [testing, setTesting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [preset, setPreset] = useState<ClaimDocumentPresetSummary | null>(null)
  const [canApply, setCanApply] = useState(false)
  const [blockReasons, setBlockReasons] = useState<string[]>([])
  const [missingCount, setMissingCount] = useState(0)
  const [matchedCount, setMatchedCount] = useState(0)

  const load = useCallback(async () => {
    if (!token.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await fetchInsuranceClaimDocumentPreset(token, documentId)
      setPreset(res.preset)
      setCanApply(res.canApply)
      setBlockReasons(res.blockReasons ?? [])
      setMissingCount(res.fieldDiff?.missing?.length ?? 0)
      setMatchedCount(res.fieldDiff?.matched?.length ?? 0)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '프리셋 정보를 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [documentId, token])

  useEffect(() => {
    void load()
  }, [load])

  const onApplyMissing = async () => {
    if (!token.trim() || !canApply) return
    setApplying(true)
    setMessage('')
    setError('')
    try {
      const res = await applyInsuranceClaimDocumentPreset(token, documentId, { mode: 'merge_missing' })
      onFieldsPatched(res.fields)
      setMessage(`누락 ${res.addedKeys.length}개 필드를 추가했습니다. 기존 ${res.preservedKeys.length}개는 유지됩니다.`)
      await load()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '프리셋 적용에 실패했습니다.')
    } finally {
      setApplying(false)
    }
  }

  const onReplaceAll = async () => {
    if (!token.trim() || !canApply) return
    const ok = await confirm({ title: '프리셋 전체 교체', confirmLabel: '교체', tone: 'danger', message: '기존 좌표를 모두 프리셋으로 교체합니다. 적용 직전 필드 스냅샷이 응답에 포함되며, 되돌리려면 스냅샷을 수동 저장하거나 다시 PUT하세요. 계속할까요?' })
    if (!ok) return
    setApplying(true)
    setMessage('')
    setError('')
    try {
      const res = await applyInsuranceClaimDocumentPreset(token, documentId, { mode: 'replace_all' })
      onFieldsPatched(res.fields)
      setMessage(`전체 재적용 완료 (필드 ${res.fields.length}개). 스냅샷 ${res.snapshotFields.length}개 보관됨.`)
      await load()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '전체 재적용에 실패했습니다.')
    } finally {
      setApplying(false)
    }
  }

  const onTestPdf = async () => {
    if (!token.trim()) return
    setTesting(true)
    setError('')
    try {
      await openInsuranceClaimDocumentPresetTestPdf(token, documentId)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '테스트 PDF를 열지 못했습니다.')
    } finally {
      setTesting(false)
    }
  }

  return (
    <section className="insurance-claim-admin-page__preset-panel">
      {confirmDialog}
      <h2 className="insurance-claim-admin-page__section-title">좌표 프리셋 (DEV)</h2>
      <p className="insurance-claim-admin-page__hint">
        업로드 PDF 지문이 프리셋과 일치할 때만 적용됩니다. 기본은 누락 필드만 추가합니다.
      </p>
      {loading ? <p className="insurance-claim-admin-page__hint">프리셋 확인 중…</p> : null}
      {preset ? (
        <p className="insurance-claim-admin-page__info">
          {preset.presetId} — 필드 {preset.fieldCount}개 / 배치 {preset.placementCount}개 (일치 {matchedCount},
          누락 {missingCount})
        </p>
      ) : (
        <p className="insurance-claim-admin-page__hint">등록된 프리셋 없음 (현대해상·메리츠화재만 지원)</p>
      )}
      {blockReasons.length > 0 ? (
        <ul className="insurance-claim-admin-page__error-list" role="alert">
          {blockReasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className="insurance-claim-admin-page__error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="insurance-claim-admin-page__info" role="status">
          {message}
        </p>
      ) : null}
      <div className="insurance-claim-admin-page__preset-actions">
        <FormButton htmlType="button" variant="secondary" disabled={!canApply || applying} onClick={() => void onApplyMissing()}>
          누락만 추가
        </FormButton>
        <FormButton htmlType="button" variant="secondary" disabled={!canApply || applying} onClick={() => void onReplaceAll()}>
          전체 재적용
        </FormButton>
        <FormButton htmlType="button" variant="secondary" disabled={testing} onClick={() => void onTestPdf()}>
          가상 테스트 PDF
        </FormButton>
        <FormButton htmlType="button" variant="action" disabled={loading} onClick={() => void load()}>
          새로고침
        </FormButton>
      </div>
      {preset?.unresolvedNotes?.length ? (
        <ul className="insurance-claim-admin-page__hint-list">
          {preset.unresolvedNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}