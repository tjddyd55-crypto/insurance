# AI 정기 자동문자(t910u) · 참고자료(t912u) 개발 진행 기록

> 브랜치: `feat/sms-ai-recurring-keyword` (기준 `origin/develop`)  
> 정책: 로컬 커밋만 · push/PR/Railway/main 금지 · 테스트는 mock/dry-run  
> 완료 코드: `ONEFC_AI_SMS_RECURRING_DEV_REVIEW_READY`, `ONEFC_AI_SMS_REFERENCE_MATERIAL_DEV_REVIEW_READY`

---

## 2차 보완 (리뷰 반영)

### 서버

| 항목 | 처리 |
|------|------|
| OpenAI 실연결 | `smsAiRecurringOpenAiDeps.js` — `getOpenAiConfig` / `callOpenAiResponses` 기본 deps. 미설정 시 FAILED + 사유 |
| 회차 재시도 | `GENERATED` + `message_body` 있으면 AI 재호출 없이 본문 재사용 |
| 승인 발송 동시성 | `approval_status` 원자적 `SENDING` 선점 (`smsAiRecurringApproveService.js`) |
| 규칙 발신번호 | `senderNumberId` → 검증된 번호 조회 후 `sendAutomationSms` 전달 |
| 발송 전 검증 | 알리고 연동·잔액(`getBalance`+`parseSmsRemainCounts`), SIMULATED는 외부 호출 생략 |
| 참고자료 분류 | 배치 JSON schema + 데이터 블록(`---BEGIN_REFERENCE_DATA---`) 인젝션 방어 |
| unknown 병합 금지 | insurer/product `unknown` 이면 유사도 병합 스킵 |
| 이력 API | `GET /sms/ai-recurring-rules/:id/occurrences` |

### 프런트

- 그룹·발신번호 드롭다운, 주기 UI(요일·격주·N일/주), 확인 후 발송 기본값, 미리보기 상세·다시 생성, 이력 모달·승인 발송
- 참고자료 상태 필터

### 테스트

- `node --test server/sms/**/*.test.js` — **232 pass** (신규 `smsAiRecurringReviewFixes.test.js` 8건 포함)
- `vitest src/features/sms` — 기존 6건 실패 외 신규 0
- `npm run build` — 로컬 확인 필요

---

## DEV 검수 절차

1. Railway **development** 에만 `SMS_AI_RECURRING_ENABLED=true` 설정 (로컬·feature 브랜치 검증용).
2. **실제 문자 발송·실제 OpenAI 호출 금지** — UI·API는 mock/SIMULATED 기본.
3. OpenAI·알리고 설정은 운영 관리자 설정 그대로 재사용 (신규 API 키·모델 하드코딩 금지).
4. 승인·이력·미리보기는 tenant/user 격리 API로만 조회.

---

## 0단계 — 기존 구조 분석 (1차 기록 유지)

재사용 SSOT·스키마·스케줄·위험·비침범 내용은 1차 커밋과 동일. 상세는 git history 참고.

**기존 화이트톤 유지 확인:** CRM light token (`var(--*)`) 사용, 신규 dark palette 없음.