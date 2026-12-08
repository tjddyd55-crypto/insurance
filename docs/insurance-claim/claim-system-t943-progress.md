# 보험금 청구 시스템 통합 개발 (t943) — 진행 기록

지시문: 성용님 t943u "ONE FC 보험금 청구 시스템 통합 개발 지시문" (2026-12-08 01:06 KST)
브랜치: feat/claim-system-t943 (develop cbe15781b 기준, worktree .worktrees/t943)
최종 식별자: ONEFC_INSURANCE_CLAIM_SYSTEM_COMPLETE (전체 검수 통과 전에는 사용 금지)

## 0. 전체 단계 / 상태
| STEP | 내용 | 상태 |
|---|---|---|
| 01 | 좌표 30사 + 공통 렌더링 (#419,#421~#426) | 완료(develop/DEV). #427(사고경위 글자크기)은 성용님 '우선 놔둬봐'로 보류, open 유지·미병합 |
| 02 | 기존 시스템 분석·설계 | 완료 (이 문서 2~5절) |
| 03 | 청구 데이터·API | 완료(서버 case·첨부·테스트, S1) |
| 04 | 고객·보험회사 선택 UI | 완료(U1 웹) |
| 05 | 공통 청구정보 작성 UI | 완료(U1 웹, 서명/첨부/검토는 placeholder) |
| 06 | 서명·동의 (대면/비대면) | 완료(U2 웹) |
| 07 | 첨부자료 (썸네일·뷰어·고객앱 불러오기) | 완료(U2 웹) |
| 08 | PDF 생성·병합·미리보기·다운로드 | 완료(U3 웹) |
| 09 | 청구내역·재청구 | 완료(U3 웹) |
| 10 | 팩스 발송 준비 (발송 미연동) | 완료(U3 웹) |
| 11 | 통합 검수 | 진행 중 — 로컬 회귀 완료, DEV 검수 대기 |
| 12 | 운영 반영 | 성용님 t944u 지시로 main PR·병합·운영 백업·배포 보류(develop/DEV+검수까지만) |

## 1. 확정 정책 (지시문 기준)
- 신규/재청구/고객앱 청구는 하나의 "청구 건(case)" + 공통 작성 폼. 진입 방식(entry_type)만 다름.
- 복수 보험회사: case 1건 아래 보험회사별 insurance_claim_requests 행(기존 테이블 재사용). 공통정보는 case, 보험회사별 수정(계약자·수익자·계좌 등)은 request.company_overrides.
- 보험회사 선택 제한 없음. 청구서+동의서 활성 문서와 필드(좌표)가 있는 회사만 청구 가능, 나머지는 '준비 중'.
- 청구서에서 수정한 고객정보는 customers 테이블에 쓰지 않음(스냅샷만).
- 기본값: 계약자=피보험자, 수익자=피보험자, 계좌=자동이체. 기본값은 계약관계 확인으로 간주하지 않음.
- 서명은 보험회사 request 단위·역할(insured/contractor/beneficiary/guardian/guardian2/claimant) 단위로 저장. 다른 보험회사·문서로 복제 금지. 서명 시점 내용 해시(signedContentHash) 저장 → 보험회사·주요 청구내용 변경 시 서명 무효(재서명 필요).
- 비대면 서명: 토큰 링크(32B random, DB에는 sha256만, 만료 72h, 1회 완료 후 재사용 불가) + 본인확인(피보험자/서명자 생년월일 6자리, 5회 실패 시 잠금). 링크 전달은 복사/공유(실제 SMS 자동발송 없음).
- 첨부: case 단위 순서 목록. 고객앱 파일은 customer_claim_request_files.id 참조만(원본 복사·삭제 금지). 재청구 상속 첨부는 새 case 키로 서버측 복사(이전 청구 삭제 시에도 영향 없음). 제외(삭제)는 현재 case 목록에서만 제거.
- 파일 형식: PDF(%PDF 매직), JPEG/PNG/WEBP(매직 바이트 확인), 25MB/파일(기존 정책). 동일 파일(sha256 또는 고객앱 fileId) 중복 첨부 차단.
- PDF: 기존 공통 엔진(stampPdf + assertAllTextLayoutsWithEmbeddedFont)만 사용. 회사별 청구서/동의서/병합/전체(청구서→동의서→추가서류→첨부 순서) 4종을 생성 시점에 저장하고 미리보기·다운로드 모두 같은 저장본 사용.
- 사진 첨부는 EXIF 방향+사용자 회전 반영, 원본 해상도 유지하여 PDF 페이지로 변환. 원본은 그대로 보관.
- 생성 시 사용 문서 id·storageKey·updatedAt·필드 fingerprint를 generated metadata에 저장(양식 버전). 과거 PDF는 request별 저장 키라 최신 양식 변경 영향 없음.
- 필수 매핑(required 필드) 누락·텍스트 초과(PDF_TEXT_OVERFLOW) 시 생성 실패로 처리(불완전 PDF 완료 금지).
- 파일명: 고객명_보험회사_문서종류_YYYYMMDD.pdf (주민번호·계좌번호 미포함).
- 상태: case(draft/signature_pending/ready/generated) + request(draft/signature_pending/ready/generated/downloaded, 기존 fax_* 유지). 다운로드 기록은 download_log 별도, 보험회사 접수/지급과 무관. fax_status: not_ready(기본)/pending/sending/sent/failed — 이번 범위에서는 not_ready/pending까지만 기록, sent 기록 코드 없음.
- 팩스: insurance_companies.fax_number 존재 여부만 판단. 없으면 "보험회사 고객센터에 전화하여 보험금 청구용 팩스번호를 안내받아 주세요." + 기존 연락처(insurance_general_request.phone / insurance_contacts '고객센터') 표시(tel: 링크) + 청구 건별 직접 입력·안내받음 확인. 관리자 공통번호에 반영 안 함. 다운로드 시 팩스번호 강제 안 함. 발송 버튼은 '추후 지원'으로 비활성.
- 권한: 기존 claim scope(본인 담당 고객 또는 본인 작성) 그대로 case에도 적용. 고객앱 자료는 같은 고객 + 본인 담당 확인 후에만 조회. 로그에 주민번호·계좌·의료정보·서명 출력 금지.
- 메뉴: 기존 '새청구'(/insurance-claim/new), '청구내역'(/insurance-claim/requests) 라벨·순서·권한 유지. 경로는 새 흐름 화면으로 연결.

## 2. 확인한 기존 모듈 (재사용)
- 서버: server/registerInsuranceClaimCompanyApi.js (요청 CRUD, generate, zip download, 첨부/서명 업로드, 고객앱 첨부 조회, 회사/문서/프리셋 관리)
- server/insurance-claim/{repository/insuranceClaimRequestRepo.js, repository/insuranceClaimCompanyRepo.js, buildInsuranceClaimStampPayload.js, claimFieldValueResolver.js, consentFormGeneration.js, claimTemplateFormStorage.js, claimRequestAccessScope.js, storage/*}
- PDF 엔진: server/pdf-engine/renderer/stampPdf.js, pdfTextLayout.js(공통 렌더링 #426), pdf/mergePdfBuffers.js
- 고객앱: customer_claim_requests / customer_claim_request_files (server/apis/customerClaimAppApi.js), 알림 claimSubmittedPush·claimReceivedAlimtalk (변경 안 함)
- 고객: customers, customer_relations(연계고객), src/features/customers/api/customersApi (searchCustomers, getCustomerById)
- 웹: src/features/insurance-claim/* (ClaimRequestFormPage 템플릿 필드 기반 폼, ClaimCompanyPickerPanel, ClaimTemplateFieldsSection, claimTemplateFormFields), src/features/consent/components/SignaturePad·SignatureModal (서명 패드), src/utils/downloadBlobFile.ts, pdfjs-dist(5.x)
- 비대면 서명 패턴 참고: server/apis/contractPublicApi.js(+OTP) — SMS OTP는 실제 발송 위험으로 청구 링크에는 생년월일 확인 방식 사용
- 팩스번호: insurance_companies.fax_number (관리자 '보험청구 설정'), resolveDefaultClaimFaxNumber
- 네이티브: apps/mobile = WebView 쉘(웹 배포로 화면 반영). Electron = loadURL 웹 쉘.

## 3. DB 구조 (추가만, 삭제·변경 없음)
- insurance_claim_cases(id, ga_id, customer_id, created_by, entry_type[new|reclaim|customer_app], source_case_id, source_request_id(레거시 재청구), customer_claim_request_id, status, common_data JSONB, attachments JSONB, created_at, updated_at, deleted_at, deleted_by)
  - UNIQUE (customer_claim_request_id) WHERE deleted_at IS NULL AND entry_type='customer_app' → 중복 청구 방지
- insurance_claim_requests 추가 컬럼: case_id, company_overrides JSONB, signed_content_hash, fax_number, fax_number_source, fax_confirmed_at, fax_status, download_log JSONB, resend_of_request_id. status CHECK에 signature_pending, ready 추가.
- insurance_claim_sign_links(id, case_id, request_ids JSONB, signer_role, token_hash UNIQUE, expires_at, verify_failures, verified_at, completed_at, revoked_at, created_by, created_at)

## 4. API (설계)
- POST /api/insurance-claim/cases {customerId, entryType, sourceCaseId?, customerClaimRequestId?} → 고객앱은 기존 case 반환(멱등)
- GET /api/insurance-claim/cases/:id · PATCH (임시저장) · DELETE(작성 중만)
- GET /api/customers/:customerId/insurance-claim/cases (최근 작성일순, 레거시 요청 포함)
- PUT /api/insurance-claim/cases/:id/companies {companyIds[]} (회사별 request 동기화, 준비 중 회사 거부)
- PATCH /api/insurance-claim/cases/:id/companies/:requestId/overrides
- 첨부: POST .../attachments (업로드), POST .../attachments/import-app {fileIds[]}, PATCH .../attachments (순서·회전·제외), GET .../attachments/:attId/file (권한 확인 스트림)
- 고객앱: GET /api/insurance-claim/customers/:customerId/app-requests (접수별 그룹+파일), 파일 보기 GET .../app-files/:fileId
- 서명: POST .../requests/:requestId/signatures (대면 PNG), POST .../sign-links (비대면 링크 생성), 공개 /api/public/claim-sign/:token (GET 요약, POST verify, GET document preview, POST sign)
- 생성: POST .../cases/:id/generate → 회사별 claim/consent/bundle/full 저장
- 다운로드: GET .../requests/:requestId/documents/:kind (claim|consent|bundle|full), 다운로드 기록, 모바일용 서명된 단기 URL
- 팩스: PATCH .../requests/:requestId/fax {faxNumber, confirmed} (발송 API 없음)
- 재청구: POST /api/insurance-claim/cases/:id/reclaim (새 case, 이전 case 연결, 첨부 복사, 서명 미상속)

## 5. 다음 작업 시작 위치
- STEP 11 통합 검수 (U4 / 수동·E2E)

## 6. 작업 로그
- 2026-12-08 01:10 KST STEP 01 상태 확인: develop cbe15781b(#426). 보류 작업 fix/claim-description-fontsize-t940(cc0927ebc, PR #427 open)은 성용님 보류 지시로 병합하지 않고 그대로 둠. 미커밋 흔적 없음.
- 2026-12-08 01:25 KST STEP 02 분석·설계 완료(위 1~4절).
- S1 STEP 03 서버: `insurance_claim_cases`·`insurance_claim_sign_links`·`insurance_claim_requests` 확장(`initDb.js`); `insuranceClaimCaseRepo.js`, `claimCaseService.js`, `claimCaseAttachmentValidation.js`, `claimCaseAttachmentUtils.js`, `registerInsuranceClaimCaseRoutes.js`; 라우트 POST/GET/PATCH/DELETE cases, companies/availability, companies 동기화, overrides, reclaim, 첨부·고객앱 조회; 테스트 `node --test server/insurance-claim/*.test.js` 173 pass, 신규 `claimCaseService.test.js` 등 포함.
- S2 STEP 06/08/09/10 서버: `claimSignerRoles.js`, `claimSignatureState.js`, `claimRequestDocumentGeneration.js`, `claimCaseGenerateService.js`, `registerInsuranceClaimCaseS2Routes.js`, `registerClaimPublicSignApi.js`, `claimSignedAccessTokens.js`, `insuranceClaimSignLinkRepo.js`, `claimFaxPrepService.js`, `claimResendSameService.js`, `claimAttachmentPagesPdf.js`; 라우트 대면·비대면 서명, case generate, 문서 download/link, resend-same, fax GET/PATCH, 공개 claim-sign·claim-documents; 레거시 `POST /insurance-claim/requests/:id/generate` 공유 생성기 이관; 테스트 `server/insurance-claim/*.test.js` 192 pass (+`claimSignerRoles`·`claimSignatureState`·`claimSystemS2Security` 등 9파일).
- 2026-12-08 U1 STEP 04/05 웹: `claimCasesApi.ts`, `claimCaseHelpers.ts`, `ClaimCustomerSelectPage`, `ClaimCustomerManagePage`, `ClaimCaseWizardPage`, `ClaimCaseCompaniesStep`, `ClaimCaseInfoStep`, 서명·첨부·검토 placeholder 스텝, `appRouter` 신규 case 흐름, `ClaimRequestHistoryPage` 고객 관리 링크, `ClaimRequestsPage` 청구하기 버튼; 테스트 `claimCaseHelpers.test.ts`·`ClaimCaseCompaniesStep.test.ts` 11 pass; `tsc` 신규 파일 무오류.
- 2026-12-08 U2 STEP 06/07 웹: `ClaimCaseSignatureStep`(대면·비대면·signature-status·sign-links), `ClaimCaseAttachmentsStep`(업로드·순서/회전 PATCH·고객앱 import), `ClaimDocumentViewer`, `ClaimCaseAppFilesImportModal`, `ClaimAttachmentPdfThumbnails`, `claimDocumentViewerMath`·`claimAttachmentListReducer`, `claimCasesApi` 서명/첨부 blob API; `ClaimCaseWizardPage` 스텝 연동·`insurance-claim-form.css`; 테스트 `claimDocumentViewerMath.test.ts`·`claimAttachmentListReducer.test.ts` 7 pass.
- 2026-12-08 U3 STEP 08/09/10 웹: `ClaimCaseReviewStep`(generate·에러 매핑·stored PDF 미리보기/다운로드·공유), `ClaimCaseFaxSection`, `ClaimCaseDetailPage`, `ClaimCaseReclaimModal`, `ClaimPublicSignPage`·`claimPublicSignApi`, `claimCaseDocumentDownload`·`claimCaseGenerateErrors`·`claimCaseFaxUi`, `appRouter` (`/claim-sign/:token`, `/insurance-claim/cases/:id/detail`), 고객앱 인박스 `청구하기`, `getCaseById` 요청 메타 확장; 테스트 5파일 13 pass; `tsc` U3 터치 파일 무오류.
- 02:15 KST 로컬 회귀: 서버 2483 tests, 실패 38건 = develop 기준선(2447/38)과 동일 이름(신규 0). 웹 1420 tests, 기준선 대비 신규 실패 1건(nativeDialogAudit beforeunload) → beforeunload 제거, 이탈/백그라운드/언마운트 시 즉시 임시저장으로 수정. vite build 성공. 리뷰 수정: 레거시 생성 파일명 호환, 청구 토큰 키 HMAC 분리·비밀값 없으면 거부, 첨부 변환 실패 시 생성 실패, 고객앱 파일 고객 일치 재확인.
- F1: fax prep DB_ERROR 수정(insurance_contacts 컬럼), 첨부 한글 파일명 정규화
- F2: 수익자/예금주 PDF 매핑, 미성년 대리 서명, 회사별 override UI, accountType 정합
- F4: PDF 뷰어 렌더 수정, 단계 탭 한글, 썸네일 탭→뷰어, 공개서명 미성년 라벨
- F6: 뷰어 +/− 동작, 확대 시 잘림/폭 제한 제거, 핀치 줌 구현
- F7: 사고유형 질병/상해/교통 라디오·조건부 사고일시/장소 UI·PDF 매핑, 삼성/하나/신한 사고일시 좌표 조정, 청구 상태 한글·청구번호 KST·뷰어 초기 배율 라벨
- SUI1: 간소화 UI 입력 화면(순서·공통 입력·템플릿 자동필드 제거·보상안내 받으실 분·첨부/직접 입력)

## 7. DEV 최종 검수 (2026-12-08 KST, t943)
- 상태: develop/DEV 반영·검수까지 완료. main PR·운영 백업·배포는 t944u 지시로 보류(직전 정지).
- 후속 PR(develop): #429 F1 팩스준비 500·첨부 한글명 / #430 F2 수익자·예금주 매핑·미성년 대리서명·회사별 override UI / #431 F4 PDF 뷰어 렌더·단계 탭 한글·썸네일→뷰어·공개서명 라벨 / #432 F5 initDb status check 핫픽스(#431 배포 기동 실패 원인) / #433 F6 뷰어 +/−·핀치 줌·폭 제한 제거. F3(엔진 5pt 하한)은 가독성 기준 하향이라 폐기(미push).
- DEV API E2E: 82/83 PASS. 미통과 1건(36)은 삼성생명·라이나손해 양식에 피보험자 서명란만 있어 서명자 1명이 실제 동작 — DB손해보험·현대해상(다중 서명란)으로 실제 검증 PASS(피보험자+수익자+법정대리인 / 피보험자+계약자+법정대리인).
- 57: 직접 입력 팩스번호는 청구 건별로 숫자 정규화(0200000000) 저장, source=manual, status=pending(발송 아님) — 실제 동작 기준 PASS.
- 사고일시 PDF_TEXT_OVERFLOW: 삼성생명(일 칸 5pt, 월·일·시 칸 위치 어긋남)·하나생명(전 칸 4pt, 휴대폰도 초과)·신한라이프(분 칸 7pt). DEV 좌표 수정 이력 확인 불가(관리자 권한/DB 접속 없음) → 수정하지 않고 보고. 상세: 박스 /workspace/t943/date-overflow-report.md
- 남은 작은 항목: 청구 상세 상태 영문(downloaded) 표시, 청구번호 날짜가 UTC 기준, 뷰어 첫 화면 배율 표시가 100%로 보임(재렌더 후 정상).

## 8. t947~t953 후속 (2026-12-08 KST, develop/DEV까지 — main·Production 보류 t953u)
- 사고일시 PDF_TEXT_OVERFLOW 원인: 연도 자릿수가 아니라 저장된 칸 폭이 2자리 숫자 폭(6.5pt 기준 7.2pt)보다 좁았음(삼성 5~7pt·월/일/시 칸이 라벨 뒤, 하나 4pt, 신한 분 7pt). 엔진 최소 글자 크기는 유지. 삼성: 년/월/일/시 앞 칸 안에 중앙 정렬, 신한: 분 칸만 확대, 하나: 실제 양식이 YYYY-MM-DD 숫자 8칸이라 8칸·연 4자리로 재지정(시·분 칸 없음). DEV DB 선반영 전 백업: 박스 /workspace/t943/backup/t943_datetime_backup_before.sql, PC onefc-backups/t943_datetime_backup_before.sql. repo 프리셋 3개 동일 반영.
- #435(develop): 사고일시 좌표, 청구 유형 라디오(질병/상해/교통), 사고일시·장소는 상해·교통만 화면·PDF 출력, 유형 체크박스 자동 반영, 상태 한글, 청구번호 KST, 뷰어 첫 배율 라벨.
- #436(develop): 간소화 입력 화면(피보험자→계약자→수익자→보상안내 받으실 분→사고정보→수령계좌), 보험사별 템플릿 자동 입력란 화면 제거(좌표·필드 정의 유지), 장소·경위 직접 입력/자료 첨부, 보상안내·자동이체 체크박스 PDF 매핑, 위저드·상세 PC 폭 1000px.
- 알려진 남은 항목: 하나생명 휴대전화 칸(전화번호 입력 시 칸 폭 초과), 신규 청구 중 사고일시 미입력 시 상해·교통 검증 메시지, 교통사고 전용 추가 입력·계약자 동일 여부 체크박스 전용 매핑, 보험사별 필수 항목 예외 입력은 미구현.

## 9. t955 2차 UI·UX 통합 수정 (2026-12-08 KST, develop/DEV까지 — main·Production 보류)
- 보험회사 선택: PC 생명·손해 2열, 회사명 길이 기반 컴팩트 태그(선택 ✓), 모바일 태그 2열.
- 청구 정보: 카드 폭·패딩·간격·버튼 높이 통일. 피보험자·계약자·수익자 검색은 연계고객 등록과 같은 searchCustomers(250ms debounce) + CustomerRelationSearchResultList 재사용, 별도 「고객 불러오기」 버튼 제거. 계약자(다름)·수익자(별도 지정)에 「연계고객 불러오기」(listCustomerRelations + relation-groups 병합).
- 보상안내 받으실 분: 피보험자/계약자/설계사/별도 지정. 별도 지정 이름·연락처는 선택 보험사 양식에 claim_notify_name/claim_notify_extra_phone 필드가 있을 때만 표시·출력.
- 사고일시·장소 블록 정렬, 사고경위 입력창 테두리·4줄 높이. 수령계좌 직접 입력은 은행명·계좌번호·예금주만(holderMode custom, 예금주 주민번호 자동 채움 없음, 기존 매핑 필드는 유지).
- 서명 모달 배치 정리(동의 링크·확인 한 줄, 서명칸, 재작성, 적용 대상, 취소/서명 완료). PC 첨부는 FileUploader 드래그앤드롭 + 「고객 첨부자료 불러오기」 별도 버튼, 모바일은 기존 첨부 메뉴 유지.
- PDF 좌표 변경 없음.
