import { useState, useEffect } from 'react'
import { FormButton, FormInput, FormSelect } from '../../../components/form'
import { apiRequest } from '../../../lib/apiClient'
import { useAuth } from '../../auth/AuthProvider'
import { labels } from '../../insurance-claim/components/useFax'
type Config = {
  enabled: boolean
  unit: number
  monthly: number
  limit: number
  userLimit: number
  rate: number
  blocked: string[]
  sender: string
  scenario: string
  provider: string
}
type Row = {
  id: string
  company: string
  case_id: number
  ga_id: number
  actor: string
  pages: number
  sent: number
  status: string
  created_at: string
  reason: string
  estimated: string | null
  confirmed: string | null
  provider: string
}
type ResponseData = {
  config: Config
  rows: Row[]
  available: boolean
  scenarios: string[]
  providers: string[]
}
const fields = {
  unit: '장당 원가(원)',
  monthly: '월 기본료(원)',
  limit: '월 한도(쪽, 0 무제한)',
  userLimit: '개인 월 한도(쪽, 0 무제한)',
  rate: '분당 요청 수',
}
function day(date: Date) {
  return new Date(date.getTime() + 32400000).toISOString().slice(0, 10)
}
function totals(rows: Row[]) {
  const count = (s: string) => rows.filter((r) => r.status === s).length
  return [
    rows.length + '건',
    rows.reduce((a, r) => a + r.pages, 0) + '쪽 요청',
    rows.reduce((a, r) => a + r.sent, 0) + '쪽 전송',
    ...Object.entries(labels)
      .filter(([s]) => count(s))
      .map(([s, label]) => label + ' ' + count(s)),
    '성공률 ' + Math.round((count('SUCCESS') * 100) / (rows.length || 1)) + '%',
    '예상 변동원가 ' +
      rows.reduce((a, r) => a + BigInt(r.estimated ?? 0), 0n) +
      '원',
    rows.some((r) => r.confirmed === null)
      ? '확정 원가 미정'
      : '확정 ' +
        rows.reduce((a, r) => a + BigInt(r.confirmed ?? 0), 0n) +
        '원',
  ].join(' · ')
}
export default function FaxAdmin() {
  const { token } = useAuth()
  const today = day(new Date())
  const [start, setStart] = useState(today.slice(0, 8) + '01'),
    [end, setEnd] = useState(today)
  const [term, search] = useState(''),
    [message, notify] = useState('')
  const [data, set] = useState<ResponseData>(),
    [rev, refresh] = useState(0)
  useEffect(() => {
    let ignore = false
    if (token && start && end)
      apiRequest<ResponseData>(
        '/api/admin/fax?start=' + start + '&end=' + end,
        { token },
      )
        .then((result) => {
          if (!ignore) set(result)
        })
        .catch(() => {
          if (!ignore) notify('조회 불가')
        })
    return () => {
      ignore = true
    }
  }, [token, start, end, rev])
  const cfg = data?.config
  if (!cfg || !data) return <p>{message || '조회 중…'}</p>
  const change = (patch: Partial<Config>) =>
    set({ ...data, config: { ...cfg, ...patch } })
  const rows = data.rows.filter((r) =>
    [r.actor, r.company, r.case_id, r.ga_id, labels[r.status]]
      .join(' ')
      .includes(term),
  )
  return (
    <section className="grid gap-4 p-4">
      <h2>팩스관리 · 실발송 OFF</h2>
      <strong>
        모의 발송 현황 ·{' '}
        {data.available && cfg.enabled ? '로컬 연결 가능' : '비활성화'} · 실제
        과금 없음
      </strong>
      <div className="flex flex-wrap gap-2">
        <FormButton
          onClick={() => {
            setStart(today)
            setEnd(today)
          }}
        >
          오늘
        </FormButton>
        <FormButton
          onClick={() => {
            setStart(today.slice(0, 8) + '01')
            setEnd(today)
          }}
        >
          이번 달
        </FormButton>
        <FormButton
          onClick={() => {
            const last = new Date(
              Date.parse(today.slice(0, 8) + '01') - 86400000,
            )
            setStart(day(last).slice(0, 8) + '01')
            setEnd(day(last))
          }}
        >
          지난달
        </FormButton>
        <input
          aria-label="시작일"
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
        <input
          type="date"
          aria-label="종료일"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
        <FormButton onClick={() => refresh(rev + 1)}>새로고침</FormButton>
      </div>
      <FormInput
        placeholder="보험회사, 사용자, GA, 청구번호, 상태"
        value={term}
        onChange={(e) => search(e.target.value)}
      />
      <p>{totals(rows)}</p>
      {(['provider', 'actor'] as const).map((key) => (
        <details key={key}>
          <summary>
            {key === 'actor' ? '사용자별' : '공급업체별'} 사용량
          </summary>
          {Array.from(new Set(rows.map((r) => r[key]))).map((value) => (
            <p key={value}>
              {value} · {totals(rows.filter((r) => r[key] === value))}
            </p>
          ))}
        </details>
      ))}
      <details>
        <summary>발송내역 {rows.length}건</summary>
        {rows.map((r) => (
          <p key={r.id}>
            {new Date(r.created_at).toLocaleString()} · GA {r.ga_id} · {r.actor}{' '}
            · #{r.case_id} {r.company} · {r.sent}/{r.pages}쪽 ·{' '}
            {labels[r.status]} {r.reason}
          </p>
        ))}
      </details>
      <h3>공급업체 및 이용 설정</h3>
      <label>
        <input
          type="checkbox"
          checked={cfg.enabled}
          onChange={(e) => change({ enabled: e.target.checked })}
        />{' '}
        테스트 환경 사용
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          공급업체
          <FormSelect
            value={cfg.provider}
            onChange={(e) => change({ provider: e.target.value })}
            options={data.providers.map((value) => ({ value, label: value }))}
          />
        </label>
        <label>
          DEV 테스트 결과
          <FormSelect
            value={cfg.scenario}
            onChange={(e) => change({ scenario: e.target.value })}
            options={data.scenarios.map((value) => ({ value, label: value }))}
          />
        </label>
        <label>
          중앙 발신번호
          <FormInput
            value={cfg.sender}
            onChange={(e) => change({ sender: e.target.value })}
          />
        </label>
        <label>
          제한 사용자 ID (쉼표 구분)
          <FormInput
            value={cfg.blocked.join(',')}
            onChange={(e) =>
              change({
                blocked: e.target.value.split(',').map((v) => v.trim()),
              })
            }
          />
        </label>
        {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
          <label key={k}>
            {fields[k]}
            <FormInput
              type="number"
              min={0}
              value={cfg[k]}
              onChange={(e) => change({ [k]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      <FormButton
        onClick={async () => {
          try {
            await apiRequest('/api/admin/fax', {
              token,
              method: 'PUT',
              body: JSON.stringify(cfg),
            })
            notify('설정을 저장했습니다.')
            refresh(rev + 1)
          } catch {
            notify('저장 실패 · 입력값을 확인해 주세요.')
          }
        }}
      >
        설정 저장
      </FormButton>
      <p role="status">{message}</p>
    </section>
  )
}
