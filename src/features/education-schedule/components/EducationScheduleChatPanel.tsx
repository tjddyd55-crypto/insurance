import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Button } from '../../../components/ui/Button'
import {
  bulkRegisterEducationSchedules,
  parseEducationChat,
  type AnalysisResult,
  type BulkResult,
} from '../api/educationScheduleApi'
import {
  buildReviewRows,
  canRegisterRow,
  selectedReviewInputs,
  type ReviewRow,
} from '../domain/educationReview'
import EducationScheduleExcludedNotice from './EducationScheduleExcludedNotice'
import EducationScheduleReviewRows from './EducationScheduleReviewRows'

const MAX_ROWS = 500
const MAX_MESSAGE = 2000

type Props = {
  token: string
  scope: string
  anchorMonth: string
  variant: 'pc' | 'mobile'
  onRegistered: (dates: string[]) => void
}

type ChatMessage = { id: number; role: 'user' | 'assistant'; text: string }

export default function EducationScheduleChatPanel({ token, scope, anchorMonth, variant, onRegistered }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([{
    id: 0,
    role: 'assistant',
    text: '교육일정을 문장으로 알려 주세요. 예: 12월 10일 교보생명 김호지점장 교육 기록해',
  }])
  const [draft, setDraft] = useState('')
  const [analysis, setAnalysis] = useState<AnalysisResult>()
  const [rows, setRows] = useState<ReviewRow[]>([])
  const [result, setResult] = useState<BulkResult>()
  const [busy, setBusy] = useState<'parse' | 'save'>()
  const [error, setError] = useState('')
  const nextId = useRef(1)
  const nextManualId = useRef(-1)
  const logRef = useRef<HTMLDivElement>(null)

  const push = (role: ChatMessage['role'], text: string) => {
    setMessages((current) => [...current, { id: nextId.current++, role, text }])
    queueMicrotask(() => {
      logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
    })
  }
  const perform = async (kind: NonNullable<typeof busy>, action: () => Promise<void>) => {
    setError('')
    setBusy(kind)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : '요청을 처리하지 못했습니다.')
    } finally {
      setBusy(undefined)
    }
  }

  const send = (text = draft) => {
    const message = text.replace(/\s+/gu, ' ').trim()
    if (!message || busy) return
    if ([...message].length > MAX_MESSAGE) {
      setError(`메시지는 ${MAX_MESSAGE}자 이하여야 합니다.`)
      return
    }
    setDraft('')
    setResult(undefined)
    setAnalysis(undefined)
    setRows([])
    push('user', message)
    void perform('parse', async () => {
      const response = await parseEducationChat(token, scope, message, anchorMonth)
      if (response.kind === 'clarification') {
        push('assistant', response.message)
        return
      }
      if (response.kind !== 'preview' || !Array.isArray(response.rows) || !Array.isArray(response.excluded)) {
        throw new Error('분석 결과를 불러오지 못했습니다.')
      }
      setRows(buildReviewRows(response.rows))
      setAnalysis(response)
      const count = response.rows.length
      const excluded = response.excluded.length
      push(
        'assistant',
        excluded
          ? `${count}건을 확인했습니다. 공휴일 ${excluded}건은 제외했습니다. 내용을 확인한 뒤 저장을 눌러 주세요.`
          : `${count}건을 확인했습니다. 내용을 확인한 뒤 저장을 눌러 주세요.`,
      )
    })
  }

  const addRow = () => {
    const row: ReviewRow = {
      id: nextManualId.current--, date: `${analysis?.yearMonth ?? anchorMonth}-01`,
      day: null, title: '', instructor: '', selected: true, reviewReasons: [],
    }
    setRows((current) => [...current, row])
  }
  const selection = selectedReviewInputs(rows)
  const register = () => {
    if (!selection.length || selection.some((row) => !canRegisterRow(row))) {
      setError('선택한 행의 날짜와 교육기관/제목을 확인해 주세요.')
      return
    }
    void perform('save', async () => {
      const response = await bulkRegisterEducationSchedules(token, scope, selection)
      if (!Array.isArray(response.results) || response.results.length !== selection.length) {
        throw new Error('일괄등록 결과를 확인하지 못했습니다. 다시 시도해 주세요.')
      }
      setResult(response)
      push('assistant', `등록 ${response.created}건 / 중복 ${response.duplicate}건`)
      onRegistered(selection.map((row) => row.date))
    })
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    send()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      send()
    }
  }

  return (
    <section className="education-chat-panel" aria-label="채팅으로 교육일정 등록">
      <h2>채팅으로 등록</h2>
      <div className="education-chat-log" ref={logRef} role="log" aria-live="polite">
        {messages.map((item) => (
          <p key={item.id} data-role={item.role}>
            <span className="education-chat-role">{item.role === 'user' ? '나' : '안내'}</span>
            {item.text}
          </p>
        ))}
      </div>
      {analysis && !result && (
        <div className="education-chat-review">
          <EducationScheduleExcludedNotice extractedCount={rows.length} excluded={analysis.excluded} />
          <div className="education-review-scroll">
            {!rows.length && <p>분석된 교육일정이 없습니다.</p>}
            {rows.length > 0 && (
              <EducationScheduleReviewRows variant={variant} rows={rows} disabled={Boolean(busy)} onChange={setRows} />
            )}
          </div>
          <div className="education-chat-review-actions">
            <p className="education-ai-footer-count">선택된 일정 {selection.length}건</p>
            <div className="education-chat-review-buttons">
              <Button variant="secondary" size="sm" onClick={addRow} disabled={Boolean(busy) || rows.length >= MAX_ROWS}>행 직접 추가</Button>
              <Button size="sm" onClick={register} loading={busy === 'save'} disabled={!selection.length}>
                {selection.length}건 등록하기
              </Button>
            </div>
          </div>
        </div>
      )}
      {result && <p role="status">등록 {result.created}건 / 중복 {result.duplicate}건</p>}
      {error && <p role="alert">{error}</p>}
      <form className="education-chat-input" onSubmit={onSubmit}>
        <label>
          <span className="visually-hidden">교육일정 메시지</span>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            rows={variant === 'mobile' ? 2 : 3}
            maxLength={MAX_MESSAGE}
            placeholder="예: 12월 10일 교보생명 김호지점장 교육 기록해"
            disabled={Boolean(busy)}
          />
        </label>
        <Button type="submit" loading={busy === 'parse'} disabled={!draft.trim()}>보내기</Button>
      </form>
    </section>
  )
}
