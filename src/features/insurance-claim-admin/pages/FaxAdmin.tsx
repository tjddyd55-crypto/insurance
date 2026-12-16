import { useState, useEffect } from 'react'
import { FormButton, FormInput, FormSelect } from '../../../components/form'
import { apiRequest } from '../../../lib/apiClient'
import { useAuth } from '../../auth/AuthProvider'
import { labels } from '../../insurance-claim/components/useFax'
type Config = {
  plan: string
  price: number
  freePages: number
  grants: { actor: string; free: number; prepaid: number; limit: number }[]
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
  realSend?: boolean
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
type GaTotal = {
  gaId: number
  jobs: number
  success: number
  failed: number
  pages: number
  sent: number
  estimated: string
}
type ResponseData = {
  gaTotals?: GaTotal[]
  gaFilter?: number | null
  balance: string | null
  simulations: {
    month: string
    actor: string
    sent: number
    estimated: string
    free: number
    shortfall: string | null
  }[]
  config: Config
  rows: Row[]
  available: boolean
  scenarios: string[]
  providers: string[]
  real?: boolean
  gates?: {
    envProvider: string
    envRealSend: boolean
    configRealSend: boolean
    allRealSend: boolean
  }
  connectionStatus?: {
    presence: Record<string, boolean>
    fromNumberConfigured: boolean
    fromMasked?: string | null
    applicationActive: boolean | 'unavailable'
    krWhitelisted: boolean | 'unavailable'
    balance: string
    applicationName: string | null
  } | null
}
const fields = {
  price: '모의 장당 이용료(원)',
  freePages: '월 무료 제공(쪽)',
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
  const [gaId, setGaId] = useState('')
  const [term, search] = useState(''),
    [message, notify] = useState('')
  const [data, set] = useState<ResponseData>(),
    [rev, refresh] = useState(0)
  useEffect(() => {
    let ignore = false
    if (token && start && end)
      apiRequest<ResponseData>(
        '/api/admin/fax?start=' +
          start +
          '&end=' +
          end +
          (gaId.trim() ? '&gaId=' + encodeURIComponent(gaId.trim()) : ''),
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
  }, [token, start, end, gaId, rev])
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
      <h2>팩스관리 · 실발송 {data.real ? 'ON' : 'OFF'}</h2>
      <strong>
        {data.real
          ? `${cfg.provider} 실발송 가능`
          : '모의/대기'}{' '}
        ·{' '}
        {data.available && cfg.enabled ? '기능 활성' : '비활성화'} · 사용자
        과금 없음
      </strong>
      {data.gates ? (
        <p className="text-sm">
          환경 게이트 · FAX_PROVIDER={data.gates.envProvider} ·
          FAX_REAL_SEND=
          {data.gates.envRealSend ? 'true' : 'false'} · 설정 realSend=
          {data.gates.configRealSend ? 'on' : 'off'} · 종합=
          {data.gates.allRealSend ? '발송 가능' : '차단'}
        </p>
      ) : null}
      {data.connectionStatus ? (
        <div className="text-sm grid gap-1 border border-[var(--border-default)] p-3 rounded bg-[var(--bg-surface)]">
          <p>Telnyx 연결 상태</p>
          <p>
            API 키 {data.connectionStatus.presence.apiKey ? '설정됨' : '없음'} ·
            connection {data.connectionStatus.presence.connectionId ? '있음' : '없음'}{' '}
            · 발신번호{' '}
            {data.connectionStatus.fromNumberConfigured
              ? data.connectionStatus.fromMasked
              : '미설정'}
          </p>
          <p>
            앱 활성{' '}
            {data.connectionStatus.applicationActive === 'unavailable'
              ? 'unavailable'
              : data.connectionStatus.applicationActive
                ? 'yes'
                : 'no'}
            {' · KR 허용 '}
            {data.connectionStatus.krWhitelisted === 'unavailable'
              ? 'unavailable'
              : data.connectionStatus.krWhitelisted
                ? 'yes'
                : 'no'}
          </p>
          <p>잔액 · {data.connectionStatus.balance}</p>
        </div>
      ) : null}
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
        <FormInput
          aria-label="GA ID 필터"
          placeholder="GA ID (전체는 비움)"
          value={gaId}
          onChange={(e) => setGaId(e.target.value.replace(/\D/g, ''))}
          className="max-w-[10rem]"
        />
      </div>
      {data.gaTotals?.length ? (
        <div className="text-sm grid gap-1 border border-[var(--border-default)] p-3 rounded bg-[var(--bg-surface)]">
          <p>GA별 집계 (선택 기간)</p>
          {data.gaTotals.map((g) => (
            <p key={g.gaId}>
              GA {g.gaId} · {g.jobs}건 · 성공 {g.success} · 실패 {g.failed} ·{' '}
              {g.pages}쪽 요청 · {g.sent}쪽 전송 · 예상 {g.estimated}원
            </p>
          ))}
        </div>
      ) : null}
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
      <p>
        공급업체 잔액 · {data.balance ?? '조회 미지원'} / 월 기본료 ·{' '}
        {cfg.monthly}원
      </p>
      <details>
        <summary>조회 기간 월별 요금 모의 계산</summary>
        <p>
          저장된 현재 정책으로 조회 기간 내 전송량을 계산합니다. 실제 청구 및
          잔액 차감은 없습니다.
        </p>
        {data.simulations?.map((r) => (
          <p key={r.month + r.actor}>
            {r.month} · {r.actor} · 전송 {r.sent}쪽 · 무료 {r.free}쪽 · 예상{' '}
            {r.estimated}원{' '}
            {r.shortfall !== null && '· 잔액 부족분 ' + r.shortfall + '원'}
          </p>
        ))}
      </details>
      <h3>공급업체 및 이용 설정</h3>
      <label>
        사용자 요금 모의 정책
        <FormSelect
          value={cfg.plan}
          options={[
            { label: '무료', value: 'free' },
            { label: '장당', value: 'page' },
            { label: '선불', value: 'prepaid' },
          ]}
          onChange={(e) => change({ plan: e.target.value })}
        />
      </label>
      <details>
        <summary>사용자별 무료 지급 및 한도 설정</summary>
        {cfg.grants?.map((entry, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-5">
            <label>
              사용자 ID
              <FormInput
                value={entry.actor}
                onChange={(e) =>
                  change({
                    grants: cfg.grants.map((g, j) =>
                      i === j ? { ...g, actor: e.target.value.trim() } : g,
                    ),
                  })
                }
              />
            </label>
            {(['free', 'prepaid', 'limit'] as const).map((k) => (
              <label key={k}>
                {
                  {
                    free: '추가 무료(쪽)',
                    prepaid: '모의 선불(원)',
                    limit: '월 한도(0 기본)',
                  }[k]
                }
                <FormInput
                  type="number"
                  min={0}
                  value={entry[k]}
                  onChange={(e) =>
                    change({
                      grants: cfg.grants.map((g, j) =>
                        i === j ? { ...g, [k]: Number(e.target.value) } : g,
                      ),
                    })
                  }
                />
              </label>
            ))}
            <FormButton
              onClick={() =>
                change({ grants: cfg.grants.filter((_, j) => i !== j) })
              }
            >
              제외
            </FormButton>
          </div>
        ))}
        <FormButton
          onClick={() =>
            change({
              grants: [
                ...cfg.grants,
                { actor: '', free: 0, prepaid: 0, limit: 0 },
              ],
            })
          }
        >
          사용자 추가
        </FormButton>
      </details>
      <label>
        <input
          type="checkbox"
          checked={cfg.enabled}
          onChange={(e) => change({ enabled: e.target.checked })}
        />{' '}
        팩스 기능 사용
      </label>
      {cfg.provider === 'telnyx' || cfg.provider === 'popbill' ? (
        <label>
          <input
            type="checkbox"
            checked={cfg.realSend === true}
            onChange={(e) => change({ realSend: e.target.checked })}
          />{' '}
          실발송 (환경 변수 게이트 추가 필요)
        </label>
      ) : null}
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
