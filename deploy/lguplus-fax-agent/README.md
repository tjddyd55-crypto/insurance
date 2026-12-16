# LG U+ 웹팩스 호스트 모듈 배포 초안 (DRAFT)

> **상태**: 초안만 포함. Railway 서비스 생성·실제 배포·시크릿 커밋 금지.  
> ONE FC 웹 앱과 **별도 프로세스**로 U+ Java 에이전트(FaxClientNC)를 실행합니다.

## 역할

1. PostgreSQL `lgfax` 스키마의 `fc_meta_tran` / `fc_msg_tran` 을 폴링해 U+ 팩스 서버로 전송.
2. `AttFilePath` 디렉터리에서 `TR_DOCNAME` 첨부 파일을 읽음.
3. U+ 서버 `118.128.208.142:3402` 로 **아웃바운드 TCP** 접속.

## 앱과의 공유 조건

| 항목 | 앱 (Railway/서버) | 에이전트 |
|------|-------------------|----------|
| DB | `DATABASE_URL` 동일 Postgres | Fax.cfg `POSTGRESQL` 동일 URL·스키마 `lgfax` |
| 첨부 폴더 | `LGFAX_DOC_DIR` | Fax.cfg `AttFilePath` **같은 절대 경로** |
| 스키마 생성 | `LGFAX_SCHEMA_ENABLED=true` 시 `initDb` | 테이블 이미 있어야 함 |

에이전트는 **로컬 경로만** 지원합니다 (S3/R2 직접 연동 불가).

## Fax.cfg (런타임 주입)

- `Type=POSTGRESQL`, `db.schema=lgfax` (또는 `LGFAX_DB_SCHEMA` 와 동일)
- `Relay ID` / `Password`: LG 발급 계정 — **환경 변수로만 주입**, 이미지·Git에 넣지 않음
- `AttFilePath`: 볼륨 마운트 경로 (예 `/data/lgfax-send`)

U+ 배포 ZIP은 **상용 모듈**이라 이 저장소에 포함하지 않습니다.  
설치 시 `.sample` 접미사 제거 후 `Fax.cfg` 를 구성합니다.

## Railway / 인프라 선택지

Railway **Volume은 단일 서비스**에만 붙습니다.

1. **(a) 앱 컨테이너 내 멀티 프로세스**  
   시작 스크립트에서 Node 앱 + Java 에이전트를 함께 기동하고, 동일 볼륨을 `LGFAX_DOC_DIR` 과 `AttFilePath` 에 마운트.

2. **(b) 별도 VM/소형 서버**  
   에이전트 전용 호스트에서 DB·공유 NFS/볼륨으로 SendDoc 동기화. DB는 Railway Postgres public URL(또는 VPN) 접근 필요.

3. **(c) 오브젝트 스토리지**  
   에이전트가 지원하지 않음 — 사용 불가.

아웃바운드 **3402** 및 DB 접속이 허용되는지 배포 전 `telnet`/`nc` 로 확인하세요.

## 로그·데이터

- 에이전트 로그 디렉터리는 지속 볼륨 권장.
- `fc_*` 테이블 50만 건 이상 시 성능 저하 가능 — 보관·아카이브 정책 별도 검토.

## 관련 코드

- DDL: `server/fax/sql/lgfax_postgres.sql`
- 앱 프로바이더: `server/fax/lguplusProvider.js`
- 게이트: `server/fax/lguplusGates.js`