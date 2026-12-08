# ONE FC 최종 완료 체크포인트

## 2026-12-08 KST — Codex 인계

- 목적: 사용자 인계 지시문의 STEP 01–21. 완료 식별자 사용 조건 미충족.
- 브랜치: `feat/onefc-final-completion` (develop `1bae37ce` 기반).
- GitHub 읽기 권한 확인. main `8d3db914`, develop `1bae37ce`, PR #463 OPEN / CI FAIL 확인.
- 기존 PR #463 수정은 main에 동일하게 포함되어 있음. develop에만 빠져 있어 기존 커밋 `74945642`를 재사용 (`62aed1e3`). 테스트 5/5 PASS. 중복 main 반영 금지.
- 운영/DEV 데이터, 스케줄러, 환경변수 변경 및 실제 문자 발송 없음.

## 환경 설정

- Node 24.22.3 / npm 11.19.1. npm ci 성공. 기본 npm cache 경로 쓰기 불가 → `/workspace/.npm-cache` 사용.
- 웹 개발용 Electron 바이너리 다운로드 생략. 모바일/네이티브 패키징 미검증.
- 로컬 Docker PostgreSQL 17: `insurance-dev-db`, loopback 5432, `insurance-dev-pgdata` 볼륨. 운영 DB 사용 안 함.
- `DATABASE_URL=postgresql://insurance@127.0.0.1:5432/insurance INSURANCE_DB_ENVIRONMENT=local npm run dev` 실행 중 (/tmp/insurance-dev.log).
- 로컬 스키마 초기화 PASS, Vite 3000→API 3001, `/backend/health` 및 username-availability 실제 DB 요청 PASS.
- install_script/start_skill 환경 설정 초안 저장 완료. 게시 여부 미확인.
- Railway API 토큰 요구사항 및 backboard.railway.app, results-receiver.actions.githubusercontent.com 네트워크 추가 초안 저장. 사용자가 연결 완료했다고 답했으나 재확인 시 실행 환경 변수 없음, draft has_saved_binding=false, API CONNECT 403. 저장/적용 후 재검사 필요. 채팅에 입력된 자격증명은 파일·코드에 복사하지 않음.

## 검증 기준선 및 결과

- main 웹 빌드: Vite 산출물 생성 완료(83초), chunk size 경고. npm 명령 종료는 cache 경로 문제로 1; 실제 번들러는 성공. 후속 실행에서 npm cache 지정 필수.
- main 서버 전체: 6개 batch 실패. `/tmp/insurance-server-tests.log`, `/tmp/insurance-main-test-ci-failures.json`. 기존 AI orchestration/admin tool mock/billing/menu/notification 등 실패 포함.
- 초기 웹 전체: 17 files FAIL, 324 PASS; 28 tests FAIL, 1445 PASS. `/tmp/insurance-web-tests.log`. 실행 후반에 develop 전환이 겹쳐 온전한 main 기준선으로 간주하지 않음. 관련 범위는 별도 재실행.
- develop+PR463 서버 SMS: 303 PASS, 0 FAIL (`/tmp/onefc-sms-tests.log`).
- develop+PR463 서버 청구: 209 PASS, 0 FAIL, 9 SKIP (`/tmp/onefc-claim-tests.log`). SKIP는 PDF 자산 등 외부 조건 확인 필요.
- 관련 웹(청구/SMS/상령일): 230 PASS, 6 FAIL, 55 files 중 54 PASS. 6건은 useSmsBulkRecipientState.test.tsx UI/모달 동작 기대 불일치. `/tmp/onefc-target-web.log`.
- tsc 전체: 기존 광범위 오류 (`/tmp/onefc-types.log`, 891줄). 청구 디렉터리는 main/develop 간 동일하므로 인계의 신규 8건 주장과 구분 필요. 청구 오류는 실제 수정 검토 예정.

## STEP 06 진행 — 상령일

- 원인: UI/shared는 올해 생일+6개월을 그대로 반환해 과거 날짜 노출. 일반 저장은 생일 전 나이 보정 누락, import는 만 나이/다음 생일을 저장. 세 경로 불일치.
- shared 계산을 UI/일반 저장/import가 재사용하도록 통합. 최근 생일 기준 보험나이, 오늘 이후 다음 상령일. 기존 JS 월말/윤일 overflow 관례 유지.
- UI 목록/SMS는 생년월일로 재계산하고 오래된 저장 날짜만 있는 경우 연간 다음 날짜 계산. 생년월일 없는 나이는 임의 추정하지 않음.
- 일반 검색 및 AI 그룹 SQL도 조회 시 다음 상령일 계산. 고객 DB 일괄 수정 안 함.
- 날짜 경계/상령일 당일/연말/월말/윤일/거주번호 11 tests PASS.
- `DATABASE_URL=... TZ=Asia/Seoul node qa/customerInsuranceMetricsSql.mjs`: PostgreSQL/UI 날짜 일치 10건 PASS.
- query engine/AI group compile/target resolver 회귀 15 PASS.
- 다음: 최종 변경 후 관련 재검증 및 커밋. DB 생년월일/주민번호 불일치 기록은 별도 확인 필요, 운영 보정 미실시.

## 남은 작업

1. Railway 인증/네트워크 적용 재검사 → 프로젝트/DEV/Production 읽기 권한 확인.
2. STEP03 DEV 실제 시간 도래 스케줄러 검증(실발송 OFF), 기존 설정 기록/복원. 로컬 mock PASS와 별개.
3. STEP04–09 수신거부/상품 검토/AI 그룹 50 원기록 확인/통합 검수/본 작업 데이터 정리/선별 반영.
4. 청구 관련 타입 오류 및 SMS 웹 실패 진단. PR463과 기존 main 패치 중복 반영하지 않기.
5. 청구 UI 1920/1366/390 및 PDF/서명/첨부 실제 검수. 건너뛴 테스트를 PASS로 표기하지 않기.
6. 로고 공식 출처 확인(iM), fire UI 검수, 관련 변경만 선별 develop/main 반영. develop 전체 merge 금지.
7. Production app/scheduler/sender 및 API/로그/기존 발송 정책 검증. DB 변경 전 백업. 지금까지 push/배포 미실시.

원본 인계 파일: `/workspace/attachments/57b8a697-9f2c-439a-bc24-e76dc37f18ed/붙여넣은 텍스트.txt` (인증값/개인정보를 기록으로 복사하지 말 것).

## 후속 검증 및 수정

- 상령일 수정 커밋: `0c3bc561`. 운영 DB 변경 없음.
- SMS 웹 실패 원인: 그룹 불러오기 모달 테스트 harness가 groupsOnly 관리 전용 화면을 렌더링. 일반 발송 workspace로 복구하고 기존 assertion 전부 유지 → 18/18 PASS.
- 청구/관리자 타입 오류: upload 응답 optional 좁힘, auth header 타입, 실제 필드 메타데이터 타입, form state 타입, 버튼 htmlType, config import 경로, React Router 지원되지 않는 isActive prop 수정. 청구 두 디렉터리 TypeScript 오류 0건 확인. 프로젝트 전체 무관한 오류는 남음.
- 관련 웹 최종: 55 files / 236 tests PASS (`/tmp/onefc-target-web-final.log`).
- 로컬 QA 계정 bootstrap 시 기존 코드의 invited_by_user_id NOT NULL 누락으로 실패 확인. 기존 운영 데이터에 영향 없음. 로컬 fixture는 self-inviter를 지정해 준비, bootstrap 플래그는 종료됨. 별도 bootstrap 결함은 기록만 유지.
- 현재 프로세스: 기존 npm dev의 Vite 유지, backend는 /tmp/onefc-qa-server.log로 새로 기동(최신 코드). SMS_MODULE_REAL_SEND_ENABLED/SMS_AUTOMATION_SCHEDULER_ENABLED/SMS_AI_RECURRING_ENABLED 모두 false.

## PR 및 UI 검수 진행

- 초안 PR #465: https://github.com/tjddyd55-crypto/insurance/pull/465 (base develop), feature push 완료. main/develop/운영 반영은 아직 없음.
- 최신 웹 빌드 PASS: `/tmp/onefc-build-final.log` (35.42초, exit 0, bundle size 경고만).
- 로고/화재 관련 4 files, 25 tests PASS. iM 공식 출처 미확인 보충 이미지는 표시하지 않고 기존 텍스트 fallback 사용; 로고 테스트 16 PASS.
- 로컬 USER 로그인 및 청구 고객선택 접근 PASS. SUPER_ADMIN 청구 USER 전용 경로는 dashboard로 redirect되어 기존 권한 제한 유지 확인.
- 가상 고객/청구를 로컬 DB에만 생성하여 UI 1920/1366/390 검수 진행. 실제 운영/DEV 테스트 데이터 생성 없음. fixture manifest `/workspace/.onefc-local-fixtures.json`; local helpers `dev/onefc-*.mjs` (ignored).
- 최초 UI helper의 create customer 응답 경로 오해(data.id)를 수정. undefined ID 화면 결과는 검증 증빙에서 제외. 최종 유효 fixture 로그: `/tmp/onefc-claim-ui-final.log`.

## 날짜 경계·화면 최종 보완

- 당일 상령일 D-day=0은 기존 자동발송 정책을 위해 유지(오늘 포함 다음 상령일). 다음 날부터 다음 연도로 이동. JS/SQL 비교 연산을 일치시킴. 당일을 무조건 다음 연도로 미루지 않음.
- 서버 호스트 시간대와 무관하게 기본 오늘은 KST 달력 날짜로 계산. UTC 16시/KST 다음 날 경계 포함 상령일 테스트 13 PASS.
- 유효 로컬 fixture: customer 2 / case 1. 1920/1366/390 좁은 PC 화면 및 390 touch/coarse 모바일에서 고객선택/고객이력/통합작성/전체이력 4경로 렌더링, 가로 overflow 없음. 1920 PC와 390 touch 모바일 스크린샷 직접 확인. 증빙 `/tmp/onefc-ui`, 로그 `/tmp/onefc-claim-ui-final.log`, `/tmp/onefc-mobile-ui.log`.
- 한 페이지 작성의 섹션 구조/PC 좌우·모바일 세로 배치 확인. DB에 원본 보험회사 문서 등록이 없어 보험사 선택·실제 원본 PDF 출력/서명 반영/재청구·고객앱 원본 첨부의 최종 E2E는 UNVERIFIED. 자동화 단위 테스트 PASS와 구분.
- UI 가상 데이터는 로컬 전용, 재개용 보존. DEV/Production 기존 테스트 데이터 식별/정리는 인증 확보 후 수행.

## 현재 최종 로컬 검증 체크포인트

- 상령일 SQL이 생년월일 누락/주민번호와 불일치/과거 저장값도 UI와 같은 우선순위로 처리하도록 보완. 유효 주민번호 → birth_date → 저장 월일 순서. 잘못된 주민번호 날짜는 거부하고 안전한 fallback 사용. 운영 고객 데이터 UPDATE 없음.
- PostgreSQL/UI 교차 검증 13건 PASS(윤년·누락 birth_date·불일치 포함), 상령일 웹 테스트 13 PASS, SMS+query 서버 회귀 313 PASS. `/tmp/onefc-sms-age-final.log`, `/tmp/onefc-query-final.log`.
- 최종 웹 빌드 PASS 28초 (`/tmp/onefc-build-verified.log`). 마지막 SQL 전용 변경은 query 테스트/실제 PostgreSQL로 확인.
- PR465는 draft 유지. 최신 CI 완료 여부는 GitHub에서 재확인 필요(마지막 확인 IN_PROGRESS). PR463 병합하지 않음. main/develop 푸시 없음.
- 외부 차단: 현재 인스턴스에 Railway secret/네트워크 적용이 관측되지 않아 DEV/Production API 권한 검증 불가. 사용자 연결 완료 답변과 구분하여 실제 상태 확인 필요. 토큰 값 재요청/로그 출력 금지.
- 원본 보험사 PDF 자산/DEV DB/스케줄러 상태 확인 전에는 PDF 실출력, 실제 시간 DEV 자동 실행, AI 그룹50 원기록, 기존 DEV 데이터 정리, Production 배포를 PASS로 간주하지 않음.
- 다음 시작: 이 파일과 PR465 최신 커밋·CI만 확인(전체 분석 반복 금지) → 환경 상태의 secret ready/network 적용 확인 → Railway read-only 프로젝트 접근 → DEV 설정 백업 및 실발송 차단 검증 → 인계 STEP03부터 외부 검수 재개. 로컬 수정을 처음부터 재개발하지 말 것.

## CI 진단 및 추가 로컬 검증 (재개 시 우선 읽기)

- GitHub CI run `48029191650`: server-tests FAIL, web-tests FAIL. 로그 다운로드 도메인은 차단되어 API check-run annotations로 실패 항목 확인. `/tmp/onefc-ci-web-annotations.jsonl`, `/tmp/onefc-ci-server-annotations.jsonl`.
- 결제·권한 allowlist·AI read orchestration 등 기존 develop 실패가 포함됨. 해당 소스는 본 브랜치와 develop 간 변경 없음. 기존 실패를 PASS 처리하지 않으며 unrelated suite 전체 수리로 확장하지 않음.
- 관련 nativeDialogAudit 실패: 새 청구 프리셋 교체/AI 참고자료 삭제 native confirm을 공통 useConfirmDialog로 바꾸고 사용자 확인·취소를 유지. UI 공통 계약에 맞춤.
- 관련 연락처 owner invariant 검사: 스키마가 이미 NULL owner_scope를 GA로 정규화한 뒤 직접 equality를 사용하므로 기존 COALESCE 전용 정규식을 동등한 직접 equality도 검사하도록 수정. GA/user 범위·user_id·constraint assertions 유지. 소유권 정책/DB 스키마 변경 없음.
- 최종 관련 웹(청구/SMS/native dialog): 55 files, 228 tests PASS. 별도 상령일 13 PASS. owner invariant 4 PASS. 최종 빌드 PASS 25.74초 (`/tmp/onefc-build-dialog-final.log`).
- 실제 로컬 API 통합: 가상 PDF 첨부 201, 같은 파일 재업로드 409, 인증된 파일 다운로드 및 1-page PDF 검증, 재청구 첨부 개수/별도 storageKey 복사 PASS (`/tmp/onefc-attachment-smoke.log`, 새 local case2).
- 동일 GA의 별도 USER 로그인 → 타 사용자 청구/화재 소재지 조회 모두 404 확인. 권한 확대 없음.
- 화재 모바일 UI 실제 확인: 소재지 카드 주소/메모 라벨 약26px, 값 영역 약246px, 행 overflow 없음(282px). 주소·상세주소·메모·수정/삭제·추가 버튼 확인. `/tmp/onefc-ui/mobile-fire.png`, `/tmp/onefc-fire-ui-expanded.log`.
- 마지막 환경 draft 재확인: revision3, RAILWAY_API_TOKEN `has_saved_binding=false`, 실행 환경 secrets=[], network allowed_hosts=[]. 사용자의 연결 완료 응답과 달리 현재 머신 반영 미확인. 같은 환경에 안전하게 저장·적용·게시한 뒤 읽기 전용 접근부터 재개해야 함.
- 새 최종 커밋 push 후 CI는 다시 실행되므로 기존 run 결과와 구분. 전체 CI green/DEV 실제 시각 실행/Production 배포가 확인되기 전 최종 완료 식별자 사용 금지.

- 최신 PR #465 CI run 48030284990 (cdc5f1fd): 서버 및 웹 FAIL. develop 기준 run 48021687398 대비 GitHub가 표시한 실패 파일에서 nativeDialogAudit, 청구 스키마, 연락처 소유권 검사 제거 확인. 결제 finalizePayment와 googleTasks 실패 파일이 추가 표기됐으며 해당 디렉터리의 소스·테스트에는 PR 변경 없음. GitHub annotations는 전체 실패 목록을 보장하지 않음.
- Railway 재확인: 환경 초안 토큰 바인딩 미저장, 런타임 접근 목록 미반영, API CONNECT 403. DEV 시간 도래 검수 및 운영 반영 대기.

## 2026-12-08 KST — PR #465 재개

- Railway HTTP 시크릿이 적용되어 이전 CONNECT 차단 기록을 대체한다. API 조회로 DEV scheduler의 SMS_MODULE_REAL_SEND_ENABLED=false, SMS_AUTOMATION_SCHEDULER_ENABLED=true, SMS_AI_RECURRING_ENABLED=true를 확인했다. DEV app과 sender도 실발송 false다. 실제 시간 도래 실행 이력은 미검증이다.
- DEV와 Production 웹 /backend/health에 대한 Cloud 프록시 CONNECT가 모두 403을 반환했다. 서비스 자체 HTTP 응답은 얻지 못했다.
- 최신 PR CI 48035319981 (9644de9b)는 웹/서버 실패. develop 48021687398의 결제·권한·고객관계·AI 읽기 실패가 비교 주석에 남아 있다. PR 실행에 추가 표기된 결제 멱등성 payment_not_pending 및 Google Tasks pagination 기대치 불일치도 로컬 재현했으며 해당 경로는 PR 변경이 없다. 운영 장애 여부 미검증.
- AI 예약·타깃·생성·중복·이력·미리보기·콘텐츠 정책·참고자료 관련 로컬 테스트 31 통과. DEV 시간 도래 및 실제 업무 흐름 판정과 별개다.
- 라이나손보 기존 PDF 테스트가 참조하는 /workspace/t907-qa/pdf10/split2가 없고 삼성생명 원본도 작업 파일에서 확인되지 않았다. 원본 접근 경로 요청. 좌표 변경 및 배포 없음.

## PDF 검수 범위 및 배포 게이트

- 사용자 지시에 따라 기존 DEV에 등록된 양식·좌표와 매핑 구조를 사용한다. 개별 양식의 세부 출력 위치는 Production 반영 이후 사용자 검수 항목이다. 원본 추가 제출은 필요하지 않다. 기존 Production 양식과 좌표는 보존하고 환경 간 데이터 이관은 별도로 충돌 및 누락을 확인해야 한다.
- `node qa/onefcClaimPdfSmoke.mjs` 통과. 테스트용 양식과 격리된 로컬 저장소에서 실제 생성기 실행, 무서명 거부, 서명 이미지 삽입, 청구서·동의서 각 1페이지, 묶음 2페이지, 첨부 포함 다운로드 3페이지, 원본 바이트 보존을 확인했다. DEV 양식의 시각 좌표 검증과 로그인된 HTTP 다운로드 검증은 별개다.
- Cloud에서 DEV/Production 도메인 허용 요청이 게시된 설정 제한으로 거절됐다. DEV 화면과 두 환경의 서비스 health는 계속 미검증이다.
- Railway의 Production Postgres 볼륨 백업 조회 결과 0개, 예약 없음. 운영 반영 전 백업 및 양식 보존 검증이 남아 있다.
