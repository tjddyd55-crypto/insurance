/** @param {Record<string, string | undefined>} [env] */
export function resolveLgfaxSchemaName(env = process.env) {
  const name = (env.LGFAX_DB_SCHEMA ?? 'lgfax').trim().toLowerCase()
  if (!/^[a-z_][a-z0-9_]{0,30}$/.test(name)) {
    throw new Error('LGFAX_DB_SCHEMA 식별자가 올바르지 않습니다.')
  }
  return name
}

/** @param {string} schema */
export function buildLgfaxPostgresDdl(schema) {
  const s = resolveLgfaxSchemaName({ LGFAX_DB_SCHEMA: schema })
  return `
CREATE SCHEMA IF NOT EXISTS ${s};

CREATE SEQUENCE IF NOT EXISTS ${s}.fc_batchid
  START WITH 1 INCREMENT BY 1 MAXVALUE 99999999 CYCLE;

CREATE TABLE IF NOT EXISTS ${s}.fc_meta_tran (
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

CREATE TABLE IF NOT EXISTS ${s}.fc_msg_tran (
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

CREATE TABLE IF NOT EXISTS ${s}.fc_recv_tran (
  tr_msgid VARCHAR(50),
  tr_title VARCHAR(500),
  tr_sendfaxnum VARCHAR(20),
  tr_recvfaxnum VARCHAR(20),
  tr_recvtime VARCHAR(20),
  tr_filenamelist VARCHAR(500)
);

CREATE TABLE IF NOT EXISTS ${s}.onefc_fax_map (
  job_id UUID PRIMARY KEY,
  batch_id NUMERIC(12) NOT NULL UNIQUE,
  doc_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fc_meta_tran_senddate_stat
  ON ${s}.fc_meta_tran (tr_senddate, tr_sendstat);

CREATE INDEX IF NOT EXISTS fc_meta_tran_tr_id
  ON ${s}.fc_meta_tran (tr_id);
`.trim()
}

/**
 * LG U+ 호스트 모듈용 스키마 (기본 스키마 lgfax). 기존 앱 테이블은 건드리지 않음.
 * @param {import('pg').Pool | { query: (sql: string, params?: unknown[]) => Promise<unknown> }} db
 * @param {Record<string, string | undefined>} [env]
 */
export async function ensureLguplusFaxSchema(db, env = process.env) {
  const schema = resolveLgfaxSchemaName(env)
  const ddl = buildLgfaxPostgresDdl(schema)
  const statements = ddl
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
  for (const sql of statements) {
    await db.query(`${sql};`)
  }
}