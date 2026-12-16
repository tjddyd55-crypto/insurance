# LG U+ 웹팩스 기업연동형 — 상태 및 미결 사항

## 확인 완료 (에이전트 Fax.cfg · `faxclient_POSTGRESQL.xml`)

- **PostgreSQL 지원**: Fax.cfg `Type=POSTGRESQL`, JDBC·PG SQL 맵·DDL 포함. `db.schema` 로 전용 스키마 지정 (본 프로젝트 기본값 `lgfax`).
- **Linux**: 가이드상 Unix/Linux 지원. Docker는 에이전트 JAR + JRE 컨테이너로 별도 실행(초안: `deploy/lguplus-fax-agent/`).
- **파일 전달**: API 업로드가 아니라 `AttFilePath`(기본 `SendDoc`) 로컬 폴더에 PDF를 두고 `TR_DOCNAME` 에 상대 파일명을 기록. 앱(`LGFAX_DOC_DIR`)과 에이전트가 **동일 경로**를 봐야 함.

## 앱 연동 (이 저장소)

- 스키마: `server/fax/lguplusSchema.js` · 수동 SQL `server/fax/sql/lgfax_postgres.sql`. `LGFAX_SCHEMA_ENABLED=true` 일 때만 `initDb` 가 생성.
- 프로바이더: `server/fax/lguplusProvider.js` — DB 큐 INSERT + 파일 쓰기. 매핑 `lgfax.onefc_fax_map` (job UUID ↔ batch id).
- 실전송 게이트: `lguplusRealSendAllowed` — admin `realSend` + `FAX_PROVIDER=lguplus` + `FAX_REAL_SEND_ENABLED=true` + `LGFAX_DOC_DIR` + `LGFAX_SCHEMA_ENABLED=true`.
- 워커: Popbill 과 동일 폴링 규칙 (ACCEPTED/SENDING/UNKNOWN 2분, UNKNOWN 24h 상한, SUBMITTING 5분 stale → UNKNOWN).

## 미결 · 운영 전 확인

- **고정 IP / 계정 IP 제한**: 가이드에 명시 없음. LG 계정·방화벽에 Railway/VM egress IP 등록 필요 여부 확인.
- **Railway 아웃바운드 3402**: 에이전트가 `118.128.208.142:3402` 로 TCP 접속 가능해야 함.
- **PostgreSQL DATE 예약**: PG DDL의 `TR_SENDDATE`/`TR_RESERVETIME` 가 DATE 타입이라 시·분 예약 의미가 불명확. 즉시 발송만 사용 중.
- **DeleteSendFile**: Fax.cfg 에 발송 후 첨부 삭제 옵션 존재 — 앱·장애 분석 시 파일 보존 정책 결정.
- **테스트 계정 한도**: LG 테스트 ID/PW·발신·건수 제한.

## CRM 매핑

- `fax_jobs.id` (UUID) ↔ `onefc_fax_map` ↔ `FC_META_TRAN.TR_BATCHID` (`provider_id`).
- `TR_ID`(16자) 는 에이전트 미사용 — UUID 저장 불가.