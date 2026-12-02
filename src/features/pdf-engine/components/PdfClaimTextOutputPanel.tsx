import FormInput from '../../../components/form/FormInput'
import type { PdfFieldSpec, PdfTextOutputMode } from '../types'
import {
  buildDigitPlacementsFromAnchors,
  defaultTextOutputForMode,
  segmentMetaPresets,
  translatePlacements,
} from '../lib/buildDigitPlacements'

type Props = {
  field: PdfFieldSpec
  pageIndex: number
  onPatchField: (fieldKey: string, patch: Partial<PdfFieldSpec>) => void
}

const MODE_LABELS: Record<PdfTextOutputMode, string> = {
  text: '일반 텍스트',
  segments: '구간 분리',
  digits: '개별 숫자 칸',
}

export function PdfClaimTextOutputPanel({ field, pageIndex, onPatchField }: Props) {
  if (field.fieldType !== 'text' && field.fieldType !== 'textarea') {
    return null
  }

  const mode = field.textOutput?.mode ?? 'text'
  const textOutput = field.textOutput ?? { mode: 'text' as const }

  const setMode = (next: PdfTextOutputMode) => {
    if (next === 'text') {
      onPatchField(field.fieldKey, { textOutput: null })
      return
    }
    const base = defaultTextOutputForMode(next)
    onPatchField(field.fieldKey, { textOutput: base })
  }

  const patchTextOutput = (patch: Partial<typeof textOutput>) => {
    onPatchField(field.fieldKey, {
      textOutput: { ...textOutput, ...patch },
    })
  }

  const applySegmentPreset = (preset: string) => {
    const metas = segmentMetaPresets(preset)
    if (metas.length === 0) return
    const base = field.placements[0]
    const page = base?.page ?? pageIndex
    const y = base?.y ?? 700
    const startX = base?.x ?? 80
    const gap = 60
    const placements = metas.map((meta, i) => ({
      page,
      x: startX + i * gap,
      y,
      width: null as number | null,
      height: null as number | null,
      fontSize: base?.fontSize ?? 11,
      align: 'left' as const,
      optionValue: null,
      ...meta,
    }))
    onPatchField(field.fieldKey, {
      textOutput: { mode: 'segments', segmentPreset: preset, valueKind: 'digits_only' },
      placements,
    })
  }

  const generateDigitGrid = () => {
    const count = textOutput.digitCount ?? 13
    const base = field.placements[0]
    const last = field.placements[field.placements.length - 1]
    const firstX = base?.x ?? 80
    const firstY = base?.y ?? 700
    const lastX = last?.x ?? firstX + (count - 1) * 12
    const lastY = last?.y ?? firstY
    const placements = buildDigitPlacementsFromAnchors({
      page: base?.page ?? pageIndex,
      firstX,
      firstY,
      lastX,
      lastY,
      fontSize: base?.fontSize ?? 11,
      digitCount: count,
      gapAfterIndex: textOutput.gapAfterIndex,
      extraGapPt: textOutput.extraGapPt,
    })
    onPatchField(field.fieldKey, { placements })
  }

  const shiftAll = (dx: number, dy: number) => {
    onPatchField(field.fieldKey, {
      placements: translatePlacements(field.placements, dx, dy),
    })
  }

  return (
    <div className="pdf-engine-editor__mapping-block" style={{ marginTop: 8 }}>
      <h4 className="pdf-engine-editor__panel-title" style={{ fontSize: 13 }}>
        출력 방식 (청구 PDF)
      </h4>
      <label className="pdf-engine-editor__label">
        모드
        <select
          className="pdf-engine-editor__input"
          value={mode}
          onChange={(e) => setMode(e.target.value as PdfTextOutputMode)}
        >
          {(Object.keys(MODE_LABELS) as PdfTextOutputMode[]).map((m) => (
            <option key={m} value={m}>
              {MODE_LABELS[m]}
            </option>
          ))}
        </select>
      </label>

      {mode === 'digits' ? (
        <div style={{ marginTop: 8 }}>
          <div className="pdf-engine-editor__row">
            <label className="pdf-engine-editor__label">
              칸 수
              <FormInput
                type="number"
                min={1}
                max={32}
                value={String(textOutput.digitCount ?? 13)}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  if (!Number.isFinite(n)) return
                  patchTextOutput({ digitCount: Math.max(1, Math.min(32, Math.floor(n))) })
                }}
              />
            </label>
            <label className="pdf-engine-editor__label">
              정렬 (부족 시)
              <select
                className="pdf-engine-editor__input"
                value={textOutput.digitAlign ?? 'left'}
                onChange={(e) =>
                  patchTextOutput({
                    digitAlign: e.target.value === 'right' ? 'right' : 'left',
                  })
                }
              >
                <option value="left">왼쪽 채움</option>
                <option value="right">오른쪽 채움</option>
              </select>
            </label>
          </div>
          <div className="pdf-engine-editor__row">
            <label className="pdf-engine-editor__label">
              구분 간격 뒤 인덱스 (0부터)
              <FormInput
                type="number"
                min={-1}
                max={31}
                value={
                  textOutput.gapAfterIndex != null ? String(textOutput.gapAfterIndex) : ''
                }
                placeholder="예: 5 (6번째 뒤)"
                onChange={(e) => {
                  const raw = e.target.value.trim()
                  if (raw === '') {
                    patchTextOutput({ gapAfterIndex: null })
                    return
                  }
                  const n = Number(raw)
                  if (!Number.isFinite(n)) return
                  patchTextOutput({ gapAfterIndex: Math.floor(n) })
                }}
              />
            </label>
            <label className="pdf-engine-editor__label">
              추가 간격 (pt)
              <FormInput
                type="number"
                min={0}
                value={textOutput.extraGapPt != null ? String(textOutput.extraGapPt) : ''}
                onChange={(e) => {
                  const raw = e.target.value.trim()
                  if (raw === '') {
                    patchTextOutput({ extraGapPt: null })
                    return
                  }
                  const n = Number(raw)
                  if (!Number.isFinite(n) || n < 0) return
                  patchTextOutput({ extraGapPt: Math.floor(n) })
                }}
              />
            </label>
          </div>
          <p className="pdf-engine-editor__hint">
            첫·마지막 칸 좌표를 각각 1번·마지막 placement로 두거나 드래그로 잡은 뒤 「칸
            좌표 재계산」을 누르세요. 초과 자릿수는 잘라내지 않고 검증 오류로 처리됩니다.
          </p>
          <div className="pdf-engine-editor__row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="pdf-engine-editor__btn" onClick={generateDigitGrid}>
              칸 좌표 재계산
            </button>
            <button type="button" className="pdf-engine-editor__btn" onClick={() => shiftAll(-5, 0)}>
              전체 ← 5pt
            </button>
            <button type="button" className="pdf-engine-editor__btn" onClick={() => shiftAll(5, 0)}>
              전체 → 5pt
            </button>
            <button type="button" className="pdf-engine-editor__btn" onClick={() => shiftAll(0, 5)}>
              전체 ↑ 5pt
            </button>
            <button type="button" className="pdf-engine-editor__btn" onClick={() => shiftAll(0, -5)}>
              전체 ↓ 5pt
            </button>
          </div>
        </div>
      ) : null}

      {mode === 'segments' ? (
        <div style={{ marginTop: 8 }}>
          <label className="pdf-engine-editor__label">
            프리셋
            <select
              className="pdf-engine-editor__input"
              value={textOutput.segmentPreset ?? 'custom'}
              onChange={(e) => {
                const v = e.target.value
                if (v === 'custom') {
                  patchTextOutput({ segmentPreset: 'custom' })
                  return
                }
                applySegmentPreset(v)
              }}
            >
              <option value="custom">직접 (placement 메타)</option>
              <option value="ssn">주민번호 앞6·뒤7</option>
              <option value="phone">휴대폰 3-4-4</option>
              <option value="date_ymd">날짜 연·월·일</option>
              <option value="time_hm">시간 시·분</option>
            </select>
          </label>
          <p className="pdf-engine-editor__hint">
            하이픈·한글 연월일 문자는 출력하지 않습니다. 날짜는 YYYY-MM-DD 또는 숫자 8자 이상
            형식을 가정합니다.
          </p>
        </div>
      ) : null}
    </div>
  )
}