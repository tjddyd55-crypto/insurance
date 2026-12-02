# AI 정기 자동문자(t910u) · 참고자료(t912u) 개발 진행 기록

> 브랜치: `feat/sms-ai-recurring-keyword` (기준 `origin/develop`)  
> 정책: 로컬 커밋만 · push/PR/Railway/main 금지 · 테스트는 mock/dry-run  
> 완료 코드: `ONEFC_AI_SMS_RECURRING_DEV_REVIEW_READY`, `ONEFC_AI_SMS_REFERENCE_MATERIAL_DEV_REVIEW_READY`

---

## 0단계 — 기존 구조 분석

### 재사용 SSOT

| 영역 | 파일·모듈 | AI 정기 발송에서의 역할 |
|------|-----------|-------------------------|
| 자동발송 규칙·실행 | `smsAutomationRuleService.js`, `smsAutomationExecutionService.js`, `smsAutomationRunRepository.js` | `sms_automation_rules` / `runs` / `run_items` / `send_dedupes` / `scheduler_locks` 확장 |
| 스케줄러 진입 | `smsAutomationScheduler.js`, `runScheduledSmsScheduler.js` | 분 단위 tick; AI는 `SMS_AI_RECURRING_ENABLED` 가드 후 별도 due 판정 |
| 예약 주기 계산 참고 | `smsScheduledNextRun.js` | Asia/Seoul·요일 번호(월=1…일=7)·`buildSeoulIso` 패턴 재사용 |
| 그룹·발송 가능 | `smsRecipientGroupService.loadSmsRecipientGroupMembers`, `smsRecipientSearchService`, `aiSmsGroupSendableSelection.partitionSmsCustomersBySendability` | AI 그룹도 저장된 member만 조회(조건 재실행 금지) |
| 발송·dry-run | `smsAutomationSenderAdapter.js`, `smsModuleConfig.isSmsRealSendEnabled` | mock/gateway 정책 유지 |
| 문자 유틸 | `smsMessageUtils.js` (`renderSmsTemplateDetailed`, 바이트·SMS/LMS) | `{고객명}` 치환은 발송 직전만 |
| OpenAI | `openaiConfig.js`, `openaiClient.js` | 모델·키는 기존 설정; 테스트는 `generateFn` 주입 |
| API | `registerSmsModuleApi.js` | `/sms/automation-rules` 옆 AI 전용·참고자료 라우트 additive |
| UI | `SmsAutomationPage`, `SmsModuleNav`, `SmsAutomationRule*` 컴포넌트 | 유형 탭: 생일 / AI 정기 / 참고자료 |

### 신규 저장 설계 (additive)

- `sms_automation_rules.trigger_type` CHECK에 `AI_RECURRING` 추가
- `sms_automation_rules.ai_recurring_config JSONB` — 키워드·주기·대상·발송방식·생성모드 등
- `sms_automation_rules.message_body` — AI 규칙은 placeholder `{고객명}` 템플릿(실문자는 회차별 생성)
- `sms_ai_recurring_occurrences` — 회차별 생성문·키워드·AI 상태·승인(`PENDING_APPROVAL`)·trigger_instance_key
- `sms_ai_reference_materials` + `sms_ai_reference_material_revisions` — t912u

### 스케줄·멱등

- 회차 키: `AI_RECURRING:{ruleId}:{scheduledAtIso}` (`smsAutomationDedupe` 확장)
- 누락 회차 일괄 발송 금지: due 판정은 **현재 시각 기준 가장 가까운 1회차만**
- `scheduler_locks (rule_id, run_date, send_time)` + occurrence unique index 이중 방어

### 위험·비침범

- `smsAutomationPreviewService` 생일·기념일 분기 **변경 없음**; AI는 `smsAiRecurring*` 전용 서비스
- `findDueAutomationRules` SQL은 `trigger_type != 'AI_RECURRING'` 필터로 생일 스케줄 유지

---

## 구현 단계 (1차 완료)

1. 순수 함수: `smsAiRecurringSchedule.js`, `smsAiRecurringKeyword.js`, `smsAiRecurringTextSimilarity.js`, `smsAiRecurringContentPolicy.js`  
2. 스키마: `AI_RECURRING`, `ai_recurring_config`, occurrences, reference materials  
3. 서비스·API: 규칙 CRUD, 실행·미리보기, 참고자료 ingest, 승인 발송  
4. 스케줄러: `SMS_AI_RECURRING_ENABLED` + `runDueAiRecurringRulesOnce`  
5. 프런트: 자동문자 탭 3분할(생일 / AI 정기 / 참고자료)  
6. 테스트: `node --test server/sms/**/*.test.js` **224 pass** (신규 0 fail), `npm run build` OK  

**완료 코드:** `ONEFC_AI_SMS_RECURRING_DEV_REVIEW_READY` · `ONEFC_AI_SMS_REFERENCE_MATERIAL_DEV_REVIEW_READY`