import { useConfirmDialog } from '../../../../components/dialog'
import { useCallback, useEffect, useState } from 'react'
import FormButton from '../../../../components/form/FormButton'
import FormInput from '../../../../components/form/FormInput'
import FormSelect from '../../../../components/form/FormSelect'
import FormTextarea from '../../../../components/form/FormTextarea'
import Modal from '../../../../components/ui/Modal'
import { useAuth } from '../../../auth/AuthProvider'
import {
  deleteAiReferenceMaterial,
  fetchAiReferenceMaterials,
  ingestAiReferencePaste,
  patchAiReferenceMaterial,
  patchAiReferenceMaterialStatus,
} from '../../api/smsAiRecurringApi'
import type { AiReferenceMaterial } from '../../types/smsAiRecurringTypes'
import { formatAiRecurringDateKst } from '../../utils/smsAiRecurringRuleListFormat'
import { smsAiReferenceCategorySelectOptions } from '../../utils/smsAiReferenceMaterialCategoryLabels'
import { formatSmsAiReferenceNeedsReviewReason } from '../../utils/smsAiReferenceMaterialReviewLabels'
import { referenceMaterialStatusLabel } from '../../utils/referenceMaterialStatusLabels'

type Props = {
  variant: 'pc' | 'mobile'
}

export default function SmsAiReferenceMaterialsPanel({ variant }: Props) {
  const { confirm, confirmDialog } = useConfirmDialog()
  const { token } = useAuth()
  const [paste, setPaste] = useState('')
  const [rows, setRows] = useState<AiReferenceMaterial[]>([])
  const [detailOpen, setDetailOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [editInsurer, setEditInsurer] = useState('')
  const [editProduct, setEditProduct] = useState('')
  const [editTopic, setEditTopic] = useState('')
  const [editCategory, setEditCategory] = useState('')
  const [editKeywords, setEditKeywords] = useState('')
  const [editSummary, setEditSummary] = useState('')
  const [editCustomerInfo, setEditCustomerInfo] = useState('')
  const [editEffectiveFrom, setEditEffectiveFrom] = useState('')
  const [editEffectiveTo, setEditEffectiveTo] = useState('')
  const [loading, setLoading] = useState(false)
  const [ingesting, setIngesting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const rootMod =
    variant === 'pc' ? 'sms-automation-rules-page--pc' : 'sms-automation-rules-page--mobile'

  const selected = rows.find((r) => r.id === selectedId) ?? null

  const reload = useCallback(async () => {
    if (!token?.trim()) return
    setLoading(true)
    setError(null)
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

  const openDetail = (row: AiReferenceMaterial) => {
    setSelectedId(row.id)
    setEditInsurer(row.insurer)
    setEditProduct(row.product)
    setEditTopic(row.topic)
    setEditCategory(row.category ?? '')
    setEditKeywords(row.keywords.join(', '))
    setEditSummary(row.summary)
    setEditCustomerInfo(row.customerUsableInfo)
    setEditEffectiveFrom(row.effectiveFrom ?? '')
    setEditEffectiveTo(row.effectiveTo ?? '')
    setDetailOpen(true)
  }

  const handleIngest = async () => {
    if (!token?.trim() || !paste.trim()) return
    setError(null)
    setIngesting(true)
    try {
      const result = await ingestAiReferencePaste(token, paste)
      const s = result.summary
      setNotice(
        `처리 완료 — 신규 ${s.created ?? 0} · 갱신 ${s.updated ?? 0} · 중복 ${s.duplicate ?? 0} · 확인필요 ${s.needsReview ?? 0} · 제외 ${s.excluded ?? 0}`,
      )
      setPaste('')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '분석·저장에 실패했습니다.')
    } finally {
      setIngesting(false)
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
      const keywords = editKeywords
        .split(/[,，]/)
        .map((k) => k.trim())
        .filter(Boolean)
      await patchAiReferenceMaterial(token, selectedId, {
        insurer: editInsurer,
        product: editProduct,
        topic: editTopic,
        category: editCategory.trim() || null,
        keywords,
        summary: editSummary,
        customerUsableInfo: editCustomerInfo,
        effectiveFrom: editEffectiveFrom.trim() || null,
        effectiveTo: editEffectiveTo.trim() || null,
      })
      setNotice('참고자료 정보를 저장했습니다.')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장에 실패했습니다.')
    }
  }

  const handleDelete = async () => {
    if (!token?.trim() || selectedId == null) return
    if (!(await confirm({ title: '참고자료 삭제', message: '이 참고자료를 삭제할까요?', confirmLabel: '삭제', tone: 'danger' }))) return
    setError(null)
    try {
      await deleteAiReferenceMaterial(token, selectedId)
      setDetailOpen(false)
      setSelectedId(null)
      setNotice('참고자료를 삭제했습니다.')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '삭제 실패')
    }
  }

  return (
    <div className={`sms-ai-reference-panel ${rootMod}`}>
      {confirmDialog}
      {error ? <div className="sms-automation-rules__alert sms-automation-rules__alert--error">{error}</div> : null}
      {notice ? <div className="sms-automation-rules__alert sms-automation-rules__alert--success">{notice}</div> : null}
      <label className="sms-automation-rules__label" htmlFor="sms-ai-ref-paste">
        보험회사 안내문자 붙여넣기 (여러 건 한 번에)
      </label>
      <textarea
        id="sms-ai-ref-paste"
        className="sms-ai-reference-panel__paste"
        rows={10}
        value={paste}
        placeholder="여러 보험사 문자를 한꺼번에 붙여넣기"
        onChange={(e) => setPaste(e.target.value)}
      />
      <div className="sms-ai-reference-panel__ingest-actions">
        <FormButton htmlType="button" onClick={() => void handleIngest()} disabled={ingesting || !paste.trim()}>
          {ingesting ? '분석 중…' : '분석·저장'}
        </FormButton>
      </div>
      <FormSelect
        className="sms-automation-rules__control sms-automation-rules__control--narrow sms-ai-reference-panel__status-filter"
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
              <th>갱신일</th>
              <th>적용·종료</th>
            </tr>
          </thead>
          <tbody>
            {!loading && rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="sms-ai-reference-panel__empty">
                  등록된 참고자료가 없습니다.
                </td>
              </tr>
            ) : null}
            {rows.map((row) => (
              <tr
                key={row.id}
                className={row.id === selectedId ? 'sms-ai-reference-panel__row--selected' : undefined}
                onClick={() => openDetail(row)}
              >
                <td>{row.insurer}</td>
                <td>{row.product}</td>
                <td>{row.topic}</td>
                <td>{referenceMaterialStatusLabel(row.status)}</td>
                <td>{formatAiRecurringDateKst(row.updatedAt)}</td>
                <td>
                  {formatAiRecurringDateKst(row.effectiveFrom)} ~ {formatAiRecurringDateKst(row.effectiveTo)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal
        open={detailOpen && Boolean(selected)}
        onClose={() => setDetailOpen(false)}
        ariaLabel="AI 참고자료 상세"
        usePortal
        panelClassName="sms-ai-reference-panel__detail-modal"
      >
        {selected ? (
          <div className="sms-ai-reference-panel__detail">
            <h3 className="sms-ai-reference-panel__detail-title">참고자료 #{selected.id}</h3>
            <p className="sms-automation-rules__muted">
              상태 {referenceMaterialStatusLabel(selected.status)}
              {selected.needsReviewReason
                ? ` · 확인 필요 사유: ${formatSmsAiReferenceNeedsReviewReason(selected.needsReviewReason)}`
                : ''}
            </p>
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
                분류
                <FormSelect
                  className="sms-automation-rules__control"
                  value={editCategory.trim() || 'other'}
                  onChange={(e) => setEditCategory(e.target.value)}
                  options={smsAiReferenceCategorySelectOptions()}
                />
              </label>
              <label className="sms-ai-reference-panel__detail-span">
                키워드 (쉼표 구분)
                <FormInput value={editKeywords} onChange={(e) => setEditKeywords(e.target.value)} />
              </label>
              <label>
                정보 적용일
                <FormInput type="date" value={editEffectiveFrom} onChange={(e) => setEditEffectiveFrom(e.target.value)} />
              </label>
              <label>
                종료일
                <FormInput type="date" value={editEffectiveTo} onChange={(e) => setEditEffectiveTo(e.target.value)} />
              </label>
              <label className="sms-ai-reference-panel__detail-span">
                핵심 내용
                <FormTextarea rows={4} value={editSummary} onChange={(e) => setEditSummary(e.target.value)} />
              </label>
              <label className="sms-ai-reference-panel__detail-span">
                고객 안내 활용 정보
                <FormTextarea rows={4} value={editCustomerInfo} onChange={(e) => setEditCustomerInfo(e.target.value)} />
              </label>
            </div>
            <div className="sms-ai-reference-panel__detail-actions">
              <FormButton htmlType="button" onClick={() => void handleSaveFields()}>
                수정 저장
              </FormButton>
              <FormButton htmlType="button" variant="secondary" onClick={() => void runStatus('stopped')}>
                사용 중지
              </FormButton>
              <FormButton htmlType="button" variant="secondary" onClick={() => void runStatus('available')}>
                다시 사용
              </FormButton>
              <FormButton htmlType="button" variant="secondary" onClick={() => void handleDelete()}>
                삭제
              </FormButton>
              <FormButton htmlType="button" variant="secondary" onClick={() => setDetailOpen(false)}>
                닫기
              </FormButton>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}