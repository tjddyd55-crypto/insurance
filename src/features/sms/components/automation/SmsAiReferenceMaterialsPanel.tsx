import { useCallback, useEffect, useState } from 'react'
import FormButton from '../../../../components/form/FormButton'
import FormInput from '../../../../components/form/FormInput'
import FormSelect from '../../../../components/form/FormSelect'
import { useAuth } from '../../../auth/AuthProvider'
import {
  deleteAiReferenceMaterial,
  fetchAiReferenceMaterials,
  ingestAiReferencePaste,
  patchAiReferenceMaterial,
  patchAiReferenceMaterialStatus,
} from '../../api/smsAiRecurringApi'
import type { AiReferenceMaterial } from '../../types/smsAiRecurringTypes'
import { referenceMaterialStatusLabel } from '../../utils/referenceMaterialStatusLabels'

type Props = {
  variant: 'pc' | 'mobile'
}

export default function SmsAiReferenceMaterialsPanel({ variant }: Props) {
  const { token } = useAuth()
  const [paste, setPaste] = useState('')
  const [rows, setRows] = useState<AiReferenceMaterial[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [editInsurer, setEditInsurer] = useState('')
  const [editProduct, setEditProduct] = useState('')
  const [editTopic, setEditTopic] = useState('')
  const [editEffectiveTo, setEditEffectiveTo] = useState('')
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const rootMod =
    variant === 'pc' ? 'sms-automation-rules-page--pc' : 'sms-automation-rules-page--mobile'

  const selected = rows.find((r) => r.id === selectedId) ?? null

  const reload = useCallback(async () => {
    if (!token?.trim()) return
    setLoading(true)
    try {
      setRows(
        await fetchAiReferenceMaterials(token, {
          status: statusFilter || undefined,
        }),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : '목록 조회 실패')
    } finally {
      setLoading(false)
    }
  }, [token, statusFilter])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    if (!selected) {
      setEditInsurer('')
      setEditProduct('')
      setEditTopic('')
      setEditEffectiveTo('')
      return
    }
    setEditInsurer(selected.insurer)
    setEditProduct(selected.product)
    setEditTopic(selected.topic)
    setEditEffectiveTo(selected.effectiveTo ?? '')
  }, [selected])

  const handleIngest = async () => {
    if (!token?.trim() || !paste.trim()) return
    setError(null)
    try {
      const result = await ingestAiReferencePaste(token, paste)
      const s = result.summary
      setNotice(
        `처리 완료 — 신규 ${s.created ?? 0} · 갱신 ${s.updated ?? 0} · 중복 ${s.duplicate ?? 0} · 확인필요 ${s.needsReview ?? 0} · 제외 ${s.excluded ?? 0}`,
      )
      setPaste('')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '붙여넣기 처리 실패')
    }
  }

  const runStatus = async (status: string) => {
    if (!token?.trim() || selectedId == null) return
    setError(null)
    try {
      await patchAiReferenceMaterialStatus(token, selectedId, status)
      setNotice(`상태를 「${referenceMaterialStatusLabel(status)}」(으)로 변경했습니다.`)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '상태 변경 실패')
    }
  }

  const handleSaveFields = async () => {
    if (!token?.trim() || selectedId == null) return
    setError(null)
    try {
      await patchAiReferenceMaterial(token, selectedId, {
        insurer: editInsurer,
        product: editProduct,
        topic: editTopic,
        effectiveTo: editEffectiveTo.trim() ? editEffectiveTo.trim() : null,
      })
      setNotice('참고자료 정보를 저장했습니다.')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장 실패')
    }
  }

  const handleDelete = async () => {
    if (!token?.trim() || selectedId == null) return
    if (!window.confirm('이 참고자료를 삭제할까요?')) return
    setError(null)
    try {
      await deleteAiReferenceMaterial(token, selectedId)
      setSelectedId(null)
      setNotice('참고자료를 삭제했습니다.')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '삭제 실패')
    }
  }

  return (
    <div className={`sms-ai-reference-panel ${rootMod}`}>
      <p className="sms-automation-rules__hint">
        보험사 안내 문자를 여러 건 붙여넣으면 정제·분류 후 참고자료로 저장됩니다. 개인정보·내부 영업정보는 자동 제거됩니다.
      </p>
      {error ? <div className="sms-automation-rules__alert sms-automation-rules__alert--error">{error}</div> : null}
      {notice ? <div className="sms-automation-rules__alert sms-automation-rules__alert--success">{notice}</div> : null}
      <textarea
        className="sms-ai-reference-panel__paste"
        rows={10}
        value={paste}
        placeholder="여러 보험사 문자를 한꺼번에 붙여넣기"
        onChange={(e) => setPaste(e.target.value)}
      />
      <FormButton type="button" onClick={() => void handleIngest()}>
        분석·저장
      </FormButton>
      <FormSelect
        className="sms-automation-rules__control"
        value={statusFilter}
        onChange={(e) => setStatusFilter(e.target.value)}
        options={[
          { value: '', label: '상태 전체' },
          { value: 'available', label: '사용 가능' },
          { value: 'needs_review', label: '확인 필요' },
          { value: 'stopped', label: '사용 중지' },
          { value: 'expired', label: '만료' },
        ]}
      />

      <div className="sms-ai-reference-panel__table-wrap">
        {loading ? <p className="sms-automation-rules__muted">불러오는 중…</p> : null}
        <table className="sms-ai-reference-panel__table">
          <thead>
            <tr>
              <th>보험사</th>
              <th>상품</th>
              <th>주제</th>
              <th>상태</th>
              <th>갱신</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={row.id === selectedId ? 'sms-ai-reference-panel__row--selected' : undefined}
                onClick={() => setSelectedId(row.id)}
              >
                <td>{row.insurer}</td>
                <td>{row.product}</td>
                <td>{row.topic}</td>
                <td>{referenceMaterialStatusLabel(row.status)}</td>
                <td>{new Date(row.updatedAt).toLocaleDateString('ko-KR')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected ? (
        <section className="sms-ai-reference-panel__detail">
          <h3 className="sms-ai-reference-panel__detail-title">선택한 참고자료</h3>
          <div className="sms-ai-reference-panel__detail-grid">
            <label>
              보험사
              <FormInput value={editInsurer} onChange={(e) => setEditInsurer(e.target.value)} />
            </label>
            <label>
              상품
              <FormInput value={editProduct} onChange={(e) => setEditProduct(e.target.value)} />
            </label>
            <label>
              주제
              <FormInput value={editTopic} onChange={(e) => setEditTopic(e.target.value)} />
            </label>
            <label>
              만료일
              <FormInput type="date" value={editEffectiveTo} onChange={(e) => setEditEffectiveTo(e.target.value)} />
            </label>
          </div>
          <div className="sms-ai-reference-panel__detail-actions">
            <FormButton type="button" onClick={() => void handleSaveFields()}>
              수정 저장
            </FormButton>
            <FormButton type="button" variant="secondary" onClick={() => void runStatus('stopped')}>
              사용 중지
            </FormButton>
            <FormButton type="button" variant="secondary" onClick={() => void runStatus('available')}>
              재사용
            </FormButton>
            <FormButton type="button" variant="secondary" onClick={() => void runStatus('needs_review')}>
              확인 필요
            </FormButton>
            <FormButton type="button" variant="secondary" onClick={() => void runStatus('expired')}>
              만료
            </FormButton>
            <FormButton type="button" variant="secondary" onClick={() => void handleDelete()}>
              삭제
            </FormButton>
          </div>
        </section>
      ) : null}
    </div>
  )
}