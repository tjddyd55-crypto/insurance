# 보험금 청구 PDF 좌표 2단계 인터페이스·제약 (Issue #363 준비)

1단계(#362)에서 공통 엔진·편집기에 도입한 출력 모드와 placements 스키마를 기준으로, 2단계에서 현대해상·메리츠화재 원본 PDF에 좌표를 사전 설정한다.

## 출력 모드 (`textOutput.mode`)

| 모드 | 의미 | placements |
|------|------|------------|
| `text` (기본) | 전체 문자열을 각 placement에 그대로 (메타 없을 때) | 좌표만 |
| `segments` | 한 입력값을 구간·날짜 구성요소로 분리 | `sliceStart`/`sliceEnd` 또는 `datePart` |
| `digits` | 숫자 한 칸씩 | `charIndex` 0..N-1, 필드에 `digitCount` |

DB `placements` JSON:

- **레거시**: placement 배열만
- **확장**: `{ "placements": [...], "textOutput": { "mode": "digits", ... } }`

## digits 좌표 앵커 SSOT

- `placement.x`, `placement.y` = **칸 가로 중심** · **글자 baseline** (pt, 좌하단 원점).
- `align: 'center'`, `positionAnchor: 'center'`, `width`/`height` = `DIGIT_CELL_*` (14×16pt).
- 레거시 text 박스: `positionAnchor` 없음 → `x,y` = 박스 **좌하단** (기존 동작). `width` 없으면 `align` 값과 무관하게 **x = 글자 왼쪽** (레거시 무시).

## digits 정책

- 값은 `valueKind: digits_only` 시 비숫자 제거 후 처리 (주민·전화·계좌 등).
- 칸 수보다 **길면 오류** — 잘라내지 않음.
- 칸 수보다 **짧으면** `digitAlign: left|right` 로 빈 칸 위치만 달라짐.
- 선행 `0` 은 문자열에서 유지 (오른쪽 정렬 시 앞 칸이 비게 됨).

## segments 프리셋 (편집기)

- `ssn`: 0-6, 6-13 (숫자 13자 기준, 하이픈 미출력)
- `phone`: 3-4-4
- `date_ymd`: `datePart` year/month/day
- `time_hm`: hour/minute

## 동의서 체크박스 (#363)

- **선택형** (`dataMapping.consentChoice === true` 또는 placements에 `agree`+`disagree` 쌍): `resolveConsentCheckboxValues` — `companySpecificFields`에 `agree`/`disagree`(또는 boolean)일 때 해당 placement 하나만 체크, 없으면 미체크(fail-closed).
- **레거시** (그 외 checkbox): `applyConsentFormCheckboxValues` — 동의 데이터 없어도 기존처럼 전체 placement 체크(운영 보험사 회귀 방지).

## 2단계 PDF 메타 (상위 관리자 지시)

| 보험사 | 페이지 | 크기 (pt) | 회전 |
|--------|--------|-----------|------|
| 현대해상 | 8p | 595.44 × 841.68 | 0 (MediaBox=CropBox) |
| 메리츠화재 | 5p | 595 × 842 | 0 |

좌표 원점: PDF **좌하단**, pt 단위.

## 페이지 회전·CropBox (1단계 검증 결론 — 엔진 정책)

| 영역 | 회전 `/Rotate` | CropBox ≠ MediaBox |
|------|----------------|---------------------|
| `stampPdf` (pdf-lib) | **미보정** — placement (x,y) 를 페이지 user space 에 그대로 `drawText` | **미보정** |
| `PdfOverlayCanvas` (pdfjs) | 미리보기는 `getViewport` 로 회전 반영 렌더; 저장 좌표는 viewport 폭·높이에 선형 매핑 | 별도 CropBox 오프셋 보정 **없음** |

회전·CropBox 양식은 2단계 원본(현대해상·메리츠, rot 0, MediaBox=CropBox)이 기본 전제다. 회전 페이지 좌표는 미리보기와 스탬프가 어긋날 수 있으므로 **2단계에서 rot≠0 원본을 다룰 때는 별도 Issue**로 엔진·에디터 정합 작업이 필요하다.

## 완료 코드

`ONEFC_CLAIM_PDF_PRESET_DEV_REVIEW_READY` 는 **2단계 검수 완료 후**에만 사용한다. 1단계에서는 사용하지 않는다.