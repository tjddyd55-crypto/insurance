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

## 동의서 체크박스 (2단계 제약 — 1단계에서 정책 변경 없음)

- 동의서 PDF의 checkbox는 **실제 동의 상태에 따라 한쪽 placement만** 출력한다.
- 피보험자·계약자 등 **양쪽 좌표를 동시에 체크**하는 스탬프는 금지한다 (`buildInsuranceClaimStampPayload`의 consent 전체 체크 로직은 2단계에서 정책 전환 시 별도 Issue로 분리).

## 2단계 PDF 메타 (상위 관리자 지시)

| 보험사 | 페이지 | 크기 (pt) | 회전 |
|--------|--------|-----------|------|
| 현대해상 | 8p | 595.44 × 841.68 | 0 (MediaBox=CropBox) |
| 메리츠화재 | 5p | 595 × 842 | 0 |

좌표 원점: PDF **좌하단**, pt 단위. CropBox/MediaBox·회전은 기존 `PdfOverlayCanvas`와 동일.

## 완료 코드

`ONEFC_CLAIM_PDF_PRESET_DEV_REVIEW_READY` 는 **2단계 검수 완료 후**에만 사용한다. 1단계에서는 사용하지 않는다.