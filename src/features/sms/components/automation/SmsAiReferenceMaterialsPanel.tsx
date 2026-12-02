import { useCallback, useEffect, useState } from 'react'
import FormButton from '../../../../components/form/FormButton'
import FormSelect from '../../../../components/form/FormSelect'
import { useAuth } from '../../../auth/AuthProvider'
import { fetchAiReferenceMaterials, ingestAiReferencePaste } from '../../api/smsAiRecurringApi'
import type { AiReferenceMaterial } from '../../types/smsAiRecurringTypes'

type Props = {
  variant: 'pc' | 'mobile'
}

export default function SmsAiReferenceMaterialsPanel({ variant }: Props) {
  const { token } = useAuth()
  const [paste, setPaste] = useState('')
  const [rows, setRows] = useState<AiReferenceMaterial[]>([])
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const rootMod =
    variant === 'pc' ? 'sms-automation-rules-page--pc' : 'sms-automation-rules-page--mobile'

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

  const handleIngest = async () => {
    if (!token?.trim() || !paste.trim()) return
    setError(null)
    try {
      const result = await ingestAiReferencePaste(token, paste)
      const s = result.summary
      setNotice(
        `처리 완료 — 신규 ${s.created ?? 0} · 갱신 ${s.updated ?? 0} · 중복 ${s.duplicate ?? 0} · 확인필요 ${s.needsReview ?? 0}`,
      )
      setPaste('')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '붙여넣기 처리 실패')
    }
  }

  return (
    <div className={`sms-ai-reference-panel ${rootMod}`}>
      <p className="sms-automation-rules__hint">
        보험사 안내 문자를 여러 건 붙여넣으면 정제·분류 후 참고자료로 저장됩니다. 개인정보·내부 영업정보는 자동 마스킹됩니다.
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
              <tr key={row.id}>
                <td>{row.insurer}</td>
                <td>{row.product}</td>
                <td>{row.topic}</td>
                <td>{row.status}</td>
                <td>{new Date(row.updatedAt).toLocaleDateString('ko-KR')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}