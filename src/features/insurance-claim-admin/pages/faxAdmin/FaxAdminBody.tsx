import type { ReactNode } from 'react'
import { FormButton, FormInput, FormSelect } from '../../../../components/form'
import { labels } from '../../../insurance-claim/components/useFax'
import {
  FAX_ADMIN_NUMERIC_FIELDS,
  type FaxAdminNumericFieldKey,
} from './faxAdmin.config'
import type { FaxAdminResponseData, FaxAdminRow } from './faxAdmin.types'
import { faxStatusBadgeModifier, formatFaxRowDateTime } from './faxAdmin.utils'
import type { FaxAdminViewProps } from './faxAdminViewProps'

type BodyProps = FaxAdminViewProps & { variant: 'pc' | 'mobile' }

function FaxAdminCard({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <section className="fax-admin-card">
      <header className="fax-admin-card__header">
        <h2 className="fax-admin-card__title">{title}</h2>
        {description ? (
          <p className="fax-admin-card__desc">{description}</p>
        ) : null}
      </header>
      <div className="fax-admin-card__body">{children}</div>
    </section>
  )
}

function DefinitionGrid({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="fax-admin-dl">
      {items.map((item) => (
        <div key={item.label} className="fax-admin-dl__row">
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function TotalsChips({ parts, compact }: { parts: string[]; compact?: boolean }) {
  const rowClass = compact
    ? 'fax-admin-chip-row fax-admin-chip-row--compact'
    : 'fax-admin-chip-row'
  return (
    <div className={rowClass}>
      {parts.map((part) => (
        <span key={part} className="fax-admin-chip">
          {part}
        </span>
      ))}
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const kind = faxStatusBadgeModifier(status)
  const text = labels[status] ?? status
  return <span className={`fax-admin-badge fax-admin-badge--${kind}`}>{text}</span>
}

function FaxAdminTableWrap({
  variant,
  children,
}: {
  variant: 'pc' | 'mobile'
  children: ReactNode
}) {
  if (variant === 'mobile') {
    return (
      <div className="fax-admin-scroll-table">
        <p className="fax-admin-scroll-table__hint" aria-hidden="true">
          ← 좌우로 스크롤 →
        </p>
        <div className="fax-admin-table-wrap fax-admin-table-wrap--edge-fade">{children}</div>
      </div>
    )
  }
  return <div className="fax-admin-table-wrap">{children}</div>
}

function usageStatusColumns(allRows: FaxAdminRow[]) {
  return Object.keys(labels).filter((s) => allRows.some((r) => r.status === s))
}

function aggregateUsageGroup(rows: FaxAdminRow[]) {
  const count = (s: string) => rows.filter((r) => r.status === s).length
  const confirmedUnset = rows.some((r) => r.confirmed === null)
  return {
    jobs: rows.length,
    pages: rows.reduce((a, r) => a + r.pages, 0),
    sent: rows.reduce((a, r) => a + r.sent, 0),
    successRate: Math.round((count('SUCCESS') * 100) / (rows.length || 1)),
    estimated: rows.reduce((a, r) => a + BigInt(r.estimated ?? 0), 0n),
    confirmedUnset,
    confirmed: confirmedUnset
      ? null
      : rows.reduce((a, r) => a + BigInt(r.confirmed ?? 0), 0n),
    statusCount: count,
  }
}

function UsageBreakdown({
  groupKey,
  rows,
  variant,
}: {
  groupKey: 'provider' | 'actor'
  rows: FaxAdminRow[]
  variant: 'pc' | 'mobile'
}) {
  const title = groupKey === 'actor' ? '사용자별' : '공급업체별'
  const values = Array.from(new Set(rows.map((r) => r[groupKey])))
  const statusCols = usageStatusColumns(rows)
  const nameCol = groupKey === 'actor' ? '사용자' : '공급업체'
  return (
    <details className="fax-admin-details">
      <summary className="fax-admin-details__summary">{title} 사용량</summary>
      <FaxAdminTableWrap variant={variant}>
        <table className="fax-admin-table fax-admin-table--usage">
          <thead>
            <tr>
              <th scope="col">{nameCol}</th>
              <th scope="col" className="fax-admin-table__num">
                건수
              </th>
              <th scope="col" className="fax-admin-table__num">
                요청(쪽)
              </th>
              <th scope="col" className="fax-admin-table__num">
                전송(쪽)
              </th>
              {statusCols.map((s) => (
                <th key={s} scope="col" className="fax-admin-table__num">
                  {labels[s] ?? s}
                </th>
              ))}
              <th scope="col" className="fax-admin-table__num">
                성공률
              </th>
              <th scope="col" className="fax-admin-table__num">
                예상 변동원가
              </th>
              <th scope="col" className="fax-admin-table__num">
                확정 원가
              </th>
            </tr>
          </thead>
          <tbody>
            {values.map((value) => {
              const groupRows = rows.filter((r) => r[groupKey] === value)
              const agg = aggregateUsageGroup(groupRows)
              return (
                <tr key={value}>
                  <td>{value}</td>
                  <td className="fax-admin-table__num">{agg.jobs}</td>
                  <td className="fax-admin-table__num">{agg.pages}</td>
                  <td className="fax-admin-table__num">{agg.sent}</td>
                  {statusCols.map((s) => (
                    <td key={s} className="fax-admin-table__num">
                      {agg.statusCount(s)}
                    </td>
                  ))}
                  <td className="fax-admin-table__num">{agg.successRate}%</td>
                  <td className="fax-admin-table__num">{String(agg.estimated)}원</td>
                  <td className="fax-admin-table__num">
                    {agg.confirmedUnset ? '미정' : `${String(agg.confirmed)}원`}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </FaxAdminTableWrap>
    </details>
  )
}

function HistoryTable({ rows, modifier }: { rows: FaxAdminRow[]; modifier: 'pc' | 'mobile' }) {
  if (modifier === 'mobile') {
    return (
      <ul className="fax-admin-history-list">
        {rows.map((r) => (
          <li key={r.id} className="fax-admin-history-card">
            <div className="fax-admin-history-card__top">
              <time dateTime={r.created_at}>{formatFaxRowDateTime(r.created_at)}</time>
              <StatusBadge status={r.status} />
            </div>
            <dl className="fax-admin-history-card__dl">
              <dt>GA</dt>
              <dd>GA {r.ga_id}</dd>
              <dt>사용자</dt>
              <dd>{r.actor}</dd>
              <dt>청구</dt>
              <dd>
                #{r.case_id} {r.company}
              </dd>
              <dt>전송/요청</dt>
              <dd>
                {r.sent}/{r.pages}쪽
              </dd>
              {r.reason ? (
                <>
                  <dt>사유</dt>
                  <dd>{r.reason}</dd>
                </>
              ) : null}
            </dl>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <FaxAdminTableWrap variant={modifier}>
      <table className="fax-admin-table">
        <thead>
          <tr>
            <th scope="col">일시</th>
            <th scope="col">GA</th>
            <th scope="col">사용자</th>
            <th scope="col">청구번호</th>
            <th scope="col">보험회사</th>
            <th scope="col" className="fax-admin-table__num">
              전송/요청
            </th>
            <th scope="col">상태</th>
            <th scope="col">사유</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="fax-admin-table__nowrap">
                <time dateTime={r.created_at}>{formatFaxRowDateTime(r.created_at)}</time>
              </td>
              <td>GA {r.ga_id}</td>
              <td>{r.actor}</td>
              <td className="fax-admin-table__nowrap">#{r.case_id}</td>
              <td>{r.company}</td>
              <td className="fax-admin-table__num">
                {r.sent}/{r.pages}쪽
              </td>
              <td>
                <StatusBadge status={r.status} />
              </td>
              <td>{r.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </FaxAdminTableWrap>
  )
}

function SettingsForm({
  cfg,
  data,
  modifier,
  message,
  onConfigChange,
  onSave,
}: {
  cfg: NonNullable<BodyProps['cfg']>
  data: FaxAdminResponseData
  modifier: 'pc' | 'mobile'
  message: string
  onConfigChange: BodyProps['onConfigChange']
  onSave: BodyProps['onSave']
}) {
  const pricingFields: FaxAdminNumericFieldKey[] = ['price', 'freePages', 'unit', 'monthly']
  const limitFields: FaxAdminNumericFieldKey[] = ['limit', 'userLimit', 'rate']
  const showGrantHeader = modifier === 'pc'
  return (
    <div className="fax-admin-settings">
      <fieldset className="fax-admin-settings__group">
        <legend className="fax-admin-settings__legend">기능 사용</legend>
        <label className="fax-admin-check">
          <FormInput
            type="checkbox"
            checked={cfg.enabled}
            onChange={(e) => onConfigChange({ enabled: e.target.checked })}
          />
          <span>팩스 기능 사용</span>
        </label>
        {cfg.provider === 'telnyx' || cfg.provider === 'popbill' ? (
          <label className="fax-admin-check">
            <FormInput
              type="checkbox"
              checked={cfg.realSend === true}
              onChange={(e) => onConfigChange({ realSend: e.target.checked })}
            />
            <span>실발송 (환경 변수 게이트 추가 필요)</span>
          </label>
        ) : null}
      </fieldset>

      <fieldset className="fax-admin-settings__group">
        <legend className="fax-admin-settings__legend">공급업체</legend>
        <div className="fax-admin-settings__grid">
          <label className="fax-admin-field">
            <span className="fax-admin-field__label">공급업체</span>
            <FormSelect
              value={cfg.provider}
              onChange={(e) => onConfigChange({ provider: e.target.value })}
              options={data.providers.map((value) => ({ value, label: value }))}
            />
          </label>
          <label className="fax-admin-field">
            <span className="fax-admin-field__label">DEV 테스트 결과</span>
            <FormSelect
              value={cfg.scenario}
              onChange={(e) => onConfigChange({ scenario: e.target.value })}
              options={data.scenarios.map((value) => ({ value, label: value }))}
            />
          </label>
          <label className="fax-admin-field">
            <span className="fax-admin-field__label">중앙 발신번호</span>
            <FormInput
              value={cfg.sender}
              onChange={(e) => onConfigChange({ sender: e.target.value })}
            />
          </label>
          <label className="fax-admin-field">
            <span className="fax-admin-field__label">
              제한 사용자 ID (쉼표 구분)
            </span>
            <FormInput
              value={cfg.blocked.join(',')}
              onChange={(e) =>
                onConfigChange({
                  blocked: e.target.value.split(',').map((v) => v.trim()),
                })
              }
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="fax-admin-settings__group">
        <legend className="fax-admin-settings__legend">요금 정책</legend>
        <div className="fax-admin-settings__grid">
          <label className="fax-admin-field">
            <span className="fax-admin-field__label">
              사용자 요금 모의 정책
            </span>
            <FormSelect
              value={cfg.plan}
              options={[
                { label: '무료', value: 'free' },
                { label: '장당', value: 'page' },
                { label: '선불', value: 'prepaid' },
              ]}
              onChange={(e) => onConfigChange({ plan: e.target.value })}
            />
          </label>
          {pricingFields.map((k) => (
            <label key={k} className="fax-admin-field">
              <span className="fax-admin-field__label">
                {FAX_ADMIN_NUMERIC_FIELDS[k]}
              </span>
              <FormInput
                type="number"
                min={0}
                value={cfg[k]}
                onChange={(e) => onConfigChange({ [k]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="fax-admin-settings__group">
        <legend className="fax-admin-settings__legend">한도 · 요청 제한</legend>
        <div className="fax-admin-settings__grid">
          {limitFields.map((k) => (
            <label key={k} className="fax-admin-field">
              <span className="fax-admin-field__label">
                {FAX_ADMIN_NUMERIC_FIELDS[k]}
              </span>
              <FormInput
                type="number"
                min={0}
                value={cfg[k]}
                onChange={(e) => onConfigChange({ [k]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
      </fieldset>

      <details className="fax-admin-details fax-admin-grants">
        <summary className="fax-admin-details__summary">
          사용자별 무료 지급 및 한도 설정
        </summary>
        {showGrantHeader ? (
          <div
            className="fax-admin-grant-row fax-admin-grant-row--header"
            aria-hidden
          >
            <span className="fax-admin-grant-row__heading">사용자 ID</span>
            <span className="fax-admin-grant-row__heading">추가 무료(쪽)</span>
            <span className="fax-admin-grant-row__heading">모의 선불(원)</span>
            <span className="fax-admin-grant-row__heading">월 한도(0 기본)</span>
            <span className="fax-admin-grant-row__heading fax-admin-grant-row__heading--action">
              제외
            </span>
          </div>
        ) : null}
        {cfg.grants?.map((entry, i) => (
          <div key={i} className="fax-admin-grant-row">
            <label className="fax-admin-field">
              <span className="fax-admin-field__label">사용자 ID</span>
              <FormInput
                value={entry.actor}
                onChange={(e) =>
                  onConfigChange({
                    grants: cfg.grants.map((g, j) =>
                      i === j ? { ...g, actor: e.target.value.trim() } : g,
                    ),
                  })
                }
              />
            </label>
            {(['free', 'prepaid', 'limit'] as const).map((k) => (
              <label key={k} className="fax-admin-field">
                <span className="fax-admin-field__label">
                  {
                    {
                      free: '추가 무료(쪽)',
                      prepaid: '모의 선불(원)',
                      limit: '월 한도(0 기본)',
                    }[k]
                  }
                </span>
                <FormInput
                  type="number"
                  min={0}
                  value={entry[k]}
                  onChange={(e) =>
                    onConfigChange({
                      grants: cfg.grants.map((g, j) =>
                        i === j ? { ...g, [k]: Number(e.target.value) } : g,
                      ),
                    })
                  }
                />
              </label>
            ))}
            <div className="fax-admin-grant-row__action">
              <FormButton
                variant="danger"
                onClick={() =>
                  onConfigChange({ grants: cfg.grants.filter((_, j) => i !== j) })
                }
              >
                제외
              </FormButton>
            </div>
          </div>
        ))}
        <FormButton
          onClick={() =>
            onConfigChange({
              grants: [...cfg.grants, { actor: '', free: 0, prepaid: 0, limit: 0 }],
            })
          }
        >
          사용자 추가
        </FormButton>
      </details>

      <div className="fax-admin-settings__footer">
        <p className="fax-admin-settings__status" role="status">
          {message}
        </p>
        <FormButton variant="primary" onClick={onSave}>
          설정 저장
        </FormButton>
      </div>
    </div>
  )
}

export default function FaxAdminBody(props: BodyProps) {
  const { variant, ready, message, data, cfg } = props
  const mod = variant

  if (!ready || !data || !cfg) {
    return (
      <div className="fax-admin-loading">
        <p role="status">{message || '조회 중…'}</p>
      </div>
    )
  }

  const headerBadges = [
    {
      key: 'real-send',
      label: data.real ? '실발송 ON' : '실발송 OFF',
      kind: data.real ? ('success' as const) : ('neutral' as const),
    },
    {
      key: 'provider-mode',
      label: data.real ? `${cfg.provider} · 실발송 가능` : '모의/대기',
      kind: data.real ? ('success' as const) : ('neutral' as const),
    },
    {
      key: 'feature',
      label: data.available && cfg.enabled ? '기능 활성' : '비활성화',
      kind: data.available && cfg.enabled ? ('success' as const) : ('danger' as const),
    },
    { key: 'billing', label: '사용자 과금 없음', kind: 'neutral' as const },
  ]

  return (
    <div className="fax-admin-stack">
      <header className="fax-admin-page-header">
        <h1 className="fax-admin-page-header__title">팩스 관리</h1>
        <div className="fax-admin-page-header__badges">
          {headerBadges.map((b) => (
            <span key={b.key} className={`fax-admin-badge fax-admin-badge--${b.kind}`}>
              {b.label}
            </span>
          ))}
        </div>
      </header>

      <FaxAdminCard title="운영 상태 · 연결">
        <div className="fax-admin-ops-grid">
          {data.gates ? (
            <div className="fax-admin-ops-grid__section">
              <p className="fax-admin-subtitle">환경 게이트</p>
              <DefinitionGrid
              items={[
                { label: 'FAX_PROVIDER', value: data.gates.envProvider },
                {
                  label: 'FAX_REAL_SEND',
                  value: data.gates.envRealSend ? 'true' : 'false',
                },
                {
                  label: '설정 realSend',
                  value: data.gates.configRealSend ? 'on' : 'off',
                },
                {
                  label: '종합',
                  value: data.gates.allRealSend ? '발송 가능' : '차단',
                },
              ]}
              />
            </div>
          ) : null}
          {data.connectionStatus ? (
            <div className="fax-admin-ops-grid__section">
              <p className="fax-admin-subtitle">Telnyx 연결 상태</p>
              <DefinitionGrid
              items={[
                {
                  label: 'API 키',
                  value: data.connectionStatus.presence.apiKey ? '설정됨' : '없음',
                },
                {
                  label: 'connection',
                  value: data.connectionStatus.presence.connectionId ? '있음' : '없음',
                },
                {
                  label: '발신번호',
                  value: data.connectionStatus.fromNumberConfigured
                    ? data.connectionStatus.fromMasked
                    : '미설정',
                },
                {
                  label: '앱 활성',
                  value:
                    data.connectionStatus.applicationActive === 'unavailable'
                      ? 'unavailable'
                      : data.connectionStatus.applicationActive
                        ? 'yes'
                        : 'no',
                },
                {
                  label: 'KR 허용',
                  value:
                    data.connectionStatus.krWhitelisted === 'unavailable'
                      ? 'unavailable'
                      : data.connectionStatus.krWhitelisted
                        ? 'yes'
                        : 'no',
                },
                { label: '잔액', value: data.connectionStatus.balance },
              ]}
              />
            </div>
          ) : null}
        </div>
      </FaxAdminCard>

      <FaxAdminCard title="조회 조건">
        <div className="fax-admin-filters">
          <div className="fax-admin-filters__preset">
            <FormButton variant="secondary" onClick={props.onSelectToday}>
              오늘
            </FormButton>
            <FormButton variant="secondary" onClick={props.onSelectThisMonth}>
              이번 달
            </FormButton>
            <FormButton variant="secondary" onClick={props.onSelectLastMonth}>
              지난달
            </FormButton>
          </div>
          <div className="fax-admin-filters__range">
            <label className="fax-admin-filters__date">
              <span className="fax-admin-filters__date-label">시작일</span>
              <FormInput
                aria-label="시작일"
                type="date"
                value={props.start}
                onChange={(e) => props.onStartChange(e.target.value)}
              />
            </label>
            <span className="fax-admin-filters__sep">~</span>
            <label className="fax-admin-filters__date">
              <span className="fax-admin-filters__date-label">종료일</span>
              <FormInput
                aria-label="종료일"
                type="date"
                value={props.end}
                onChange={(e) => props.onEndChange(e.target.value)}
              />
            </label>
          </div>
          <div className="fax-admin-filters__actions">
            <FormButton className="fax-admin-filters__refresh" onClick={props.onRefresh}>
              새로고침
            </FormButton>
            <label className="fax-admin-filters__ga-field">
              <span className="fax-admin-filters__ga-label fax-admin-filters__date-label">
                GA ID
              </span>
              <FormInput
                placeholder="전체는 비움"
                value={props.gaId}
                onChange={props.onGaIdChange}
                className="fax-admin-filters__ga"
              />
            </label>
          </div>
        </div>
      </FaxAdminCard>

      <FaxAdminCard title="사용 현황" description="선택한 조회 기간 기준">
        <TotalsChips parts={props.totalsParts} />
        {data.gaTotals?.length ? (
          <>
            <p className="fax-admin-subtitle">GA별 집계 (선택 기간)</p>
            <FaxAdminTableWrap variant={mod}>
              <table className="fax-admin-table">
                <thead>
                  <tr>
                    <th scope="col">GA</th>
                    <th scope="col" className="fax-admin-table__num">
                      건수
                    </th>
                    <th scope="col" className="fax-admin-table__num">
                      성공
                    </th>
                    <th scope="col" className="fax-admin-table__num">
                      실패
                    </th>
                    <th scope="col" className="fax-admin-table__num">
                      요청(쪽)
                    </th>
                    <th scope="col" className="fax-admin-table__num">
                      전송(쪽)
                    </th>
                    <th scope="col" className="fax-admin-table__num">
                      예상(원)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.gaTotals.map((g) => (
                    <tr key={g.gaId}>
                      <td>GA {g.gaId}</td>
                      <td className="fax-admin-table__num">{g.jobs}</td>
                      <td className="fax-admin-table__num">{g.success}</td>
                      <td className="fax-admin-table__num">{g.failed}</td>
                      <td className="fax-admin-table__num">{g.pages}</td>
                      <td className="fax-admin-table__num">{g.sent}</td>
                      <td className="fax-admin-table__num">{g.estimated}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </FaxAdminTableWrap>
          </>
        ) : null}
        {(['provider', 'actor'] as const).map((key) => (
          <UsageBreakdown key={key} groupKey={key} rows={props.rows} variant={mod} />
        ))}
      </FaxAdminCard>

      <FaxAdminCard title="발송 내역">
        <label className="fax-admin-field">
          <span className="fax-admin-field__label">
            발송 내역 검색
          </span>
          <span className="fax-admin-field__hint">
            보험회사, 사용자, GA, 청구번호, 상태로 필터합니다.
          </span>
          <FormInput
            placeholder="보험회사, 사용자, GA, 청구번호, 상태"
            value={props.term}
            onChange={props.onTermChange}
          />
        </label>
        <details className="fax-admin-details">
          <summary className="fax-admin-details__summary">
            발송내역 {props.rows.length}건
          </summary>
          <TotalsChips parts={props.totalsParts} compact />
          <HistoryTable rows={props.rows} modifier={mod} />
        </details>
      </FaxAdminCard>

      <FaxAdminCard title="요금 · 잔액">
        <DefinitionGrid
          items={[
            { label: '공급업체 잔액', value: data.balance ?? '조회 미지원' },
            { label: '월 기본료', value: `${cfg.monthly}원` },
          ]}
        />
        <details className="fax-admin-details">
          <summary className="fax-admin-details__summary">
            조회 기간 월별 요금 모의 계산
          </summary>
          <p className="fax-admin-field__hint">
            저장된 현재 정책으로 조회 기간 내 전송량을 계산합니다. 실제 청구 및 잔액
            차감은 없습니다.
          </p>
          <FaxAdminTableWrap variant={mod}>
            <table className="fax-admin-table">
              <thead>
                <tr>
                  <th scope="col">월</th>
                  <th scope="col">사용자</th>
                  <th scope="col" className="fax-admin-table__num">
                    전송(쪽)
                  </th>
                  <th scope="col" className="fax-admin-table__num">
                    무료(쪽)
                  </th>
                  <th scope="col" className="fax-admin-table__num">
                    예상(원)
                  </th>
                  <th scope="col">잔액 부족분</th>
                </tr>
              </thead>
              <tbody>
                {data.simulations?.map((r) => (
                  <tr key={r.month + r.actor}>
                    <td className="fax-admin-table__nowrap">{r.month}</td>
                    <td>{r.actor}</td>
                    <td className="fax-admin-table__num">{r.sent}</td>
                    <td className="fax-admin-table__num">{r.free}</td>
                    <td className="fax-admin-table__num">{r.estimated}</td>
                    <td className="fax-admin-table__nowrap">
                      {r.shortfall !== null ? `${r.shortfall}원` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </FaxAdminTableWrap>
        </details>
      </FaxAdminCard>

      <FaxAdminCard title="공급업체 및 이용 설정">
        <SettingsForm
          cfg={cfg}
          data={data}
          modifier={mod}
          message={message}
          onConfigChange={props.onConfigChange}
          onSave={props.onSave}
        />
      </FaxAdminCard>
    </div>
  )
}