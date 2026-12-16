-- LG U+ 웹팩스 호스트 모듈용 PostgreSQL DDL (에이전트 faxclient_POSTGRESQL.xml 기준)
-- 스키마 이름은 Fax.cfg db.schema 및 LGFAX_DB_SCHEMA 와 동일하게 맞춥니다 (기본 lgfax).
-- 수동 적용: psql "$DATABASE_URL" -f server/fax/sql/lgfax_postgres.sql

CREATE SCHEMA IF NOT EXISTS lgfax;

CREATE SEQUENCE IF NOT EXISTS lgfax.fc_batchid
  START WITH 1 INCREMENT BY 1 MAXVALUE 99999999 CYCLE;

CREATE TABLE IF NOT EXISTS lgfax.fc_meta_tran (
  tr_batchid NUMERIC(12) NOT NULL,
  tr_type CHAR(1) DEFAULT '1',
  tr_senddate DATE DEFAULT now() NOT NULL,
  tr_id VARCHAR(16),
  tr_title VARCHAR(128),
  tr_sendname VARCHAR(50),
  tr_sendfaxnum VARCHAR(20),
  tr_msgcount INT NOT NULL,
  tr_docname VARCHAR(255) NOT NULL,
  tr_sendstat VARCHAR(1) DEFAULT '-',
  tr_reservetime DATE,
  PRIMARY KEY (tr_batchid)
);

CREATE TABLE IF NOT EXISTS lgfax.fc_msg_tran (
  tr_batchid NUMERIC(12) NOT NULL,
  tr_serialno NUMERIC(12) NOT NULL,
  tr_senddate DATE DEFAULT now() NOT NULL,
  tr_name VARCHAR(50),
  tr_phone VARCHAR(20) NOT NULL,
  tr_email VARCHAR(100),
  tr_sendstat VARCHAR(1) DEFAULT '0',
  tr_rsltstat VARCHAR(3) DEFAULT '-',
  tr_sendtime VARCHAR(14),
  tr_recvtime VARCHAR(14),
  tr_duration INT,
  tr_pagecnt INT,
  PRIMARY KEY (tr_batchid, tr_serialno)
);

CREATE TABLE IF NOT EXISTS lgfax.fc_recv_tran (
  tr_msgid VARCHAR(50),
  tr_title VARCHAR(500),
  tr_sendfaxnum VARCHAR(20),
  tr_recvfaxnum VARCHAR(20),
  tr_recvtime VARCHAR(20),
  tr_filenamelist VARCHAR(500)
);

CREATE TABLE IF NOT EXISTS lgfax.onefc_fax_map (
  job_id UUID PRIMARY KEY,
  batch_id NUMERIC(12) NOT NULL UNIQUE,
  doc_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fc_meta_tran_senddate_stat
  ON lgfax.fc_meta_tran (tr_senddate, tr_sendstat);

CREATE INDEX IF NOT EXISTS fc_meta_tran_tr_id
  ON lgfax.fc_meta_tran (tr_id);