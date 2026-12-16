# LG U+ 웹팩스 기업연동형 — 미결 사항

연동 가이드 수령 전 `server/fax/lguplusProvider.js` 는 STUB 만 유지한다. 아래는 구현 전에 LG / 사내 인프라와 확인할 질문 목록이다.

## DB · 에이전트

- PostgreSQL 지원 여부 (공개 자료상 에이전트는 Oracle / MSSQL / MySQL 지원으로 알려짐)
- Linux 또는 Docker 환경에서 LG 호스트 모듈(에이전트) 실행 가능 여부
- 전송 큐 테이블 스키마·컬럼·상태 코드 (가이드 확정 전 추측 금지)
- 전송 결과 회신 방식 (별도 결과 테이블 / 상태 코드 / 폴링 주기)

## PDF · 파일 전달

- PDF 전달 방식: 파일 시스템 경로, DB BLOB, 공유 스토리지(SMB/NFS) 등
- Railway 등 클라우드에서 에이전트가 접근 가능한 파일 저장 위치

## 네트워크 · 보안

- 고정 IP·방화벽·VPN 요구 사항
- 발신번호 사전 등록·검증 필요 여부

## 운영 (Railway)

- Railway(또는 동등 PaaS)에서 고객사 LG 에이전트 설치·운영이 가능한지, 아니면 별도 온프레미스/VM 이 필수인지

## CRM 연동 방향 (가이드 수령 후 결정)

- `fax_jobs` ↔ LG 큐 테이블 매핑 (job `id` / `provider_id` 보존 규칙)
- 실전송 게이트(`lguplusRealSendAllowed`) 조건
- 워커: API 폴링 vs DB 브리지 vs 에이전트 푸시