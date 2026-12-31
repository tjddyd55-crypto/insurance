import {ensureFaxSchema} from './fax/schema.js'
import { ensureLguplusFaxSchema } from './fax/lguplusSchema.js'
import { ensureScheduleViewPrefsTable } from './apis/registerScheduleViewPrefsApi.js'
import bcrypt from 'bcryptjs'
import { randomUUID } from 'node:crypto'
import { ensurePromotionCodesSchema } from './promotions/ensurePromotionCodesSchema.js'
import { ensurePublicServiceInquiriesSchema } from './public-inquiries/ensurePublicServiceInquiriesSchema.js'
import { ensurePublicAdvisorProfileSchema } from './public-advisor-profile/ensurePublicAdvisorProfileSchema.js'
import pool from './db.js'
import {
  runCompanyDirectorySanitize,
  touchContactLastUpdatedAt,
} from './lib/companyDirectorySanitize.js'
import { resolveInsuranceCategoryForApi } from './lib/insuranceCompanyCategoryResolve.js'
import { INSURER_SITES_SEED, insurerSiteBundledLogoPath } from './insurerSitesSeedData.js'
import { ensureGeneralGaCompany } from './lib/generalGa.js'
import {
  assertSafeForMutatingScript,
  isProductionDbTarget,
  logMaskedDbFingerprint,
} from './lib/dbEnvironmentGuard.js'
import { buildBillingSubscriptionStatusCheckConstraintSql } from './insurance-billing/subscriptionStatusPolicy.js'
import { ensureOptionalUserForeignKey, ensureUserIdColumnIsText } from './lib/dbFkTypeGuard.js'
import { buildNotificationStartupCleanupSql } from './notifications/notificationDedupeKey.js'

/**
 * ⚠️ 디버그 전용: insurance_forms 등 user_id FK는 ON DELETE CASCADE 로 함께 정리됨.
 * Railway 등에서 1회 사용 후 반드시 환경변수 제거.
 */
async function maybeDebugResetAllUsers() {
  if (process.env.INSURANCE_DEBUG_RESET_ALL_USERS !== 'true') {
    return
  }

  console.warn(
    '[initDb] INSURANCE_DEBUG_RESET_ALL_USERS=true → 모든 users 삭제(CASCADE). 조치 후 변수를 꺼 주세요.',
  )
  await pool.query('DELETE FROM users')
  console.log('[initDb] 기존 users 초기화 완료')
}

/**
 * INSURANCE_ENABLE_ADMIN_BOOTSTRAP=true 일 때만 동작.
 * 없으면 super_admin으로 생성하고, 이미 있으면 비밀번호·역할을 env 기준으로 갱신한다.
 */
async function ensureBootstrapAdminUser() {
  if (process.env.INSURANCE_ENABLE_ADMIN_BOOTSTRAP !== 'true') {
    return
  }

  const username = String(process.env.INSURANCE_ADMIN_BOOTSTRAP_USERNAME || 'admin').trim()
  const password = process.env.INSURANCE_ADMIN_BOOTSTRAP_PASSWORD || '1234'
  const hash = await bcrypt.hash(password, 10)

  const gaRes = await pool.query(`SELECT id FROM ga_companies WHERE code = 'YJASSET' LIMIT 1`)
  const gaId = gaRes.rows[0]?.id
  if (gaId == null) {
    throw new Error('[initDb] YJASSET GA 가 없어 bootstrap 관리자를 만들 수 없습니다.')
  }

  const existing = await pool.query(`SELECT id FROM users WHERE username = $1`, [username])

  if (existing.rowCount === 0) {
    console.log('[initDb] admin 계정 생성 시작:', username)
    const id = randomUUID()
    await pool.query(
      `
      INSERT INTO users (id, username, password_hash, role, ga_id)
      VALUES ($1, $2, $3, 'SUPER_ADMIN', $4)
      `,
      [id, username, hash, gaId],
    )
    console.log('[initDb] admin 생성 완료')
    return
  }

  await pool.query(
    `
    UPDATE users
    SET password_hash = $1, role = 'SUPER_ADMIN', ga_id = $3
    WHERE username = $2
    `,
    [hash, username, gaId],
  )
  console.log('[initDb] admin 비밀번호·역할(SUPER_ADMIN)·ga_id 업데이트 완료:', username)
}

function isPgUniqueViolation(err) {
  return Boolean(err && err.code === '23505')
}

function assertSafePgIdentifier(name) {
  const s = String(name)
  if (!/^[a-z][a-z0-9_]*$/i.test(s)) {
    throw new Error(`[initDb] 병합 FK 갱신: 허용되지 않는 식별자 "${s}"`)
  }
}

/**
 * insurance_company_master(id)를 company_id로 참조하는 public 테이블(pg_catalog).
 * information_schema로 열 목록만 조회하면 마스터 비참조 company_id까지 섞일 수 있어 FK 메타데이터로 한정한다.
 */
async function listChildTablesReferencingMasterCompanyId(client) {
  const { rows } = await client.query(`
    SELECT DISTINCT c.relname AS table_name
    FROM pg_constraint co
    JOIN pg_class c ON c.oid = co.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = co.conrelid AND a.attnum = co.conkey[1]
    WHERE co.contype = 'f'
      AND co.confrelid = CAST('insurance_company_master' AS regclass)
      AND n.nspname = 'public'
      AND c.relname <> 'insurance_company_master'
      AND a.attname = 'company_id'
      AND co.conkey IS NOT NULL
      AND array_length(co.conkey, 1) = 1
    ORDER BY 1
  `)
  const names = rows.map((r) => String(r.table_name))
  if (names.length === 0) {
    throw new Error(
      '[initDb] insurance_company_master 참조 company_id 자식 테이블이 0개입니다. 병합을 중단합니다.',
    )
  }
  return names
}

/**
 * (ga_id, category, name) 유니크 충돌 시 보수 병합: FK(company_id)를 유지 행으로 옮기고 중복 마스터 행 삭제.
 * 전 구간 단일 트랜잭션 — 중간 실패 시 ROLLBACK.
 */
async function mergeInsuranceCompanyMasterCategoryConflict(client, row, nextCategory) {
  const dup = await client.query(
    `
    SELECT id
    FROM insurance_company_master
    WHERE ga_id = $1
      AND category = $2
      AND TRIM(name) = TRIM($3)
      AND id <> $4
    LIMIT 1
    `,
    [row.ga_id, nextCategory, row.name, row.id],
  )
  if (dup.rowCount === 0) {
    return { merged: false, keepId: row.id, dropId: null }
  }
  const otherId = Number(dup.rows[0].id)
  const keepId = otherId
  const dropId = Number(row.id)
  console.warn('[보험사 category 충돌 병합]', {
    name: row.name,
    ga_id: row.ga_id,
    keepId,
    dropId,
    category: nextCategory,
  })

  const childTables = await listChildTablesReferencingMasterCompanyId(client)
  await client.query('BEGIN')
  try {
    for (const tableName of childTables) {
      assertSafePgIdentifier(tableName)
      await client.query(
        `UPDATE "${tableName}" SET company_id = $1 WHERE company_id = $2`,
        [keepId, dropId],
      )
    }
    await client.query(
      `
      INSERT INTO insurance_company_merge_logs (keep_id, drop_id, name, category, ga_id)
      VALUES ($1, $2, $3, $4, $5)
      `,
      [keepId, dropId, String(row.name ?? ''), nextCategory, row.ga_id ?? null],
    )
    await client.query(`DELETE FROM insurance_company_master WHERE id = $1`, [dropId])
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  }
  return { merged: true, keepId, dropId }
}

/**
 * insurance_company_master.category를 LIFE|NON_LIFE|GENERAL로 맞추고 CHECK 제약을 둔다.
 */
async function ensureInsuranceCompanyMasterCategoryNormalized(pool) {
  const client = await pool.connect()
  const { rows } = await client.query(
    `SELECT id, ga_id, name, category FROM insurance_company_master ORDER BY id`,
  )
  const deletedIds = new Set()
  let updated = 0
  let fallbackGeneral = 0
  try {
    for (const row of rows) {
      if (deletedIds.has(Number(row.id))) {
        continue
      }
      let next = resolveInsuranceCategoryForApi(row.category, row.name)
      if (!next || !['LIFE', 'NON_LIFE', 'GENERAL'].includes(next)) {
        next = 'GENERAL'
        fallbackGeneral += 1
        console.warn('[initDb] 보험사 category 추론 불가 → GENERAL', {
          id: row.id,
          name: row.name,
          categoryWas: row.category,
        })
      }
      if (next === row.category) {
        continue
      }
      try {
        await client.query(`UPDATE insurance_company_master SET category = $1 WHERE id = $2`, [
          next,
          row.id,
        ])
        updated += 1
      } catch (e) {
        if (!isPgUniqueViolation(e)) {
          console.error('[initDb] insurance_company_master category UPDATE 실패', {
            id: row.id,
            ga_id: row.ga_id,
            name: row.name,
            next,
            message: e instanceof Error ? e.message : String(e),
          })
          continue
        }
        console.warn('[보험사 category 충돌]', row.name, 'ga_id', row.ga_id)
        const { merged, dropId } = await mergeInsuranceCompanyMasterCategoryConflict(client, row, next)
        if (merged && dropId != null) {
          deletedIds.add(dropId)
        }
        updated += 1
      }
    }
  } finally {
    client.release()
  }
  if (updated > 0) {
    console.log('[initDb] insurance_company_master category 정규화 반영:', updated, '행')
  }
  if (fallbackGeneral > 0) {
    console.warn('[initDb] insurance_company_master GENERAL 폴백:', fallbackGeneral, '행 → 데이터 점검 권장')
  }

  await pool.query(`
    ALTER TABLE insurance_company_master
    DROP CONSTRAINT IF EXISTS insurance_company_master_category_check
  `)
  await pool.query(`
    ALTER TABLE insurance_company_master
    DROP CONSTRAINT IF EXISTS category_check
  `)
  await pool.query(`
    ALTER TABLE insurance_company_master
    ADD CONSTRAINT insurance_company_master_category_check
    CHECK (category IN ('LIFE', 'NON_LIFE', 'GENERAL'))
  `)
}

/**
 * 원수사 마스터 삭제 시 담당자 행은 company_id 해제(소프트 삭제는 애플리케이션에서 처리).
 * DB 레벨 안전망: ON DELETE SET NULL
 * (ADD COLUMN … REFERENCES 로 생긴 이명 FK까지 제거 후 단일 제약으로 통일)
 */
async function ensureInsurerManagerCompanyFkOnDeleteSetNull(executor) {
  const { rows } = await executor.query(`
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class cl ON c.conrelid = cl.oid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    WHERE n.nspname = 'public'
      AND cl.relname = 'insurer_managers'
      AND c.contype = 'f'
      AND c.confrelid = CAST('insurance_company_master' AS regclass)
  `)
  for (const r of rows) {
    const name = String(r.conname ?? '').replace(/"/g, '')
    if (!/^[a-z_][a-z0-9_]*$/i.test(name)) {
      continue
    }
    await executor.query(`ALTER TABLE insurer_managers DROP CONSTRAINT IF EXISTS "${name}"`)
  }
  await executor.query(`
    ALTER TABLE insurer_managers
    ADD CONSTRAINT fk_insurer_managers_insurance_company_master
    FOREIGN KEY (company_id) REFERENCES insurance_company_master(id) ON DELETE SET NULL
  `)
}

/** 손해사정사 마스터 삭제 시 company_id 해제(ON DELETE SET NULL) */
async function ensureLossAdjusterCompanyFkOnDeleteSetNull(executor) {
  const { rows } = await executor.query(`
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class cl ON c.conrelid = cl.oid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    WHERE n.nspname = 'public'
      AND cl.relname = 'loss_adjusters'
      AND c.contype = 'f'
      AND c.confrelid = CAST('insurance_company_master' AS regclass)
  `)
  for (const r of rows) {
    const name = String(r.conname ?? '').replace(/"/g, '')
    if (!/^[a-z_][a-z0-9_]*$/i.test(name)) {
      continue
    }
    await executor.query(`ALTER TABLE loss_adjusters DROP CONSTRAINT IF EXISTS "${name}"`)
  }
  await executor.query(`
    ALTER TABLE loss_adjusters
    ADD CONSTRAINT fk_loss_adjusters_insurance_company_master
    FOREIGN KEY (company_id) REFERENCES insurance_company_master(id) ON DELETE SET NULL
  `)
}

/**
 * 고객 지도 — geocoding 결과 좌표 저장
 */
async function ensureCustomerLocationsSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_locations (
      id BIGSERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      address_snapshot TEXT NOT NULL DEFAULT '',
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      provider VARCHAR(20),
      status VARCHAR(32) NOT NULL DEFAULT 'pending',
      error_message TEXT,
      geocoded_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_locations_customer_id
    ON customer_locations(customer_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_locations_user_id
    ON customer_locations(user_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_locations_lat_lng_success
    ON customer_locations(latitude, longitude)
    WHERE status = 'success' AND latitude IS NOT NULL AND longitude IS NOT NULL
  `)
  await executor.query(`
    ALTER TABLE customer_locations
    DROP CONSTRAINT IF EXISTS customer_locations_status_check
  `)
  await executor.query(`
    ALTER TABLE customer_locations
    ADD CONSTRAINT customer_locations_status_check
    CHECK (status IN ('pending', 'success', 'failed', 'skipped_no_address', 'stale'))
  `)
}

/**
 * 고객 청구 요청 앱(STEP 1) 스키마:
 * - 링크/디바이스 연결
 * - 요청/요청 첨부
 * - 푸시 토큰
 * - 소식지 읽음
 * - 감사/상태 이력 로그
 */
async function ensureCustomerClaimAppSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS agent_app_link_targets (
      agent_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_app_link_targets_customer
    ON agent_app_link_targets(customer_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_agent_app_link_targets_ga
    ON agent_app_link_targets(ga_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_app_links (
      id BIGSERIAL PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      link_code VARCHAR(64) NOT NULL UNIQUE,
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ,
      last_connected_at TIMESTAMPTZ
    )
  `)
  await executor.query(`
    ALTER TABLE customer_app_links
    DROP CONSTRAINT IF EXISTS customer_app_links_status_check
  `)
  await executor.query(`
    ALTER TABLE customer_app_links
    ADD CONSTRAINT customer_app_links_status_check
    CHECK (status IN ('active', 'inactive', 'expired', 'revoked'))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_app_links_agent_customer
    ON customer_app_links(agent_id, customer_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_app_links_status
    ON customer_app_links(status)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_app_devices (
      id BIGSERIAL PRIMARY KEY,
      link_id BIGINT NOT NULL REFERENCES customer_app_links(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      device_id VARCHAR(191) NOT NULL,
      device_platform VARCHAR(20),
      app_version VARCHAR(30),
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_active_at TIMESTAMPTZ,
      disconnected_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE customer_app_devices
    DROP CONSTRAINT IF EXISTS customer_app_devices_status_check
  `)
  await executor.query(`
    ALTER TABLE customer_app_devices
    ADD CONSTRAINT customer_app_devices_status_check
    CHECK (status IN ('active', 'inactive', 'disconnected'))
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_app_devices_agent_customer_device
    ON customer_app_devices(device_id, agent_id, customer_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_app_devices_agent_customer
    ON customer_app_devices(agent_id, customer_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_app_devices_status
    ON customer_app_devices(status)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_app_devices_last_active
    ON customer_app_devices(last_active_at DESC)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_claim_requests (
      id BIGSERIAL PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      link_id BIGINT REFERENCES customer_app_links(id) ON DELETE SET NULL,
      device_id VARCHAR(191) NOT NULL,
      request_type VARCHAR(30) NOT NULL DEFAULT 'claim',
      status VARCHAR(20) NOT NULL DEFAULT 'requested',
      title VARCHAR(150),
      memo TEXT,
      requester_name VARCHAR(120) NOT NULL DEFAULT '',
      requester_birth_date VARCHAR(20) NOT NULL DEFAULT '',
      requester_phone VARCHAR(30) NOT NULL DEFAULT '',
      submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ,
      processed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE customer_claim_requests
    DROP CONSTRAINT IF EXISTS customer_claim_requests_status_check
  `)
  await executor.query(`
    ALTER TABLE customer_claim_requests
    ADD CONSTRAINT customer_claim_requests_status_check
    CHECK (status IN ('requested', 'processing', 'done', 'rejected', 'canceled'))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_claim_requests_agent_customer
    ON customer_claim_requests(agent_id, customer_id)
  `)
  await executor.query(`
    ALTER TABLE customer_claim_requests
    ADD COLUMN IF NOT EXISTS link_id BIGINT REFERENCES customer_app_links(id) ON DELETE SET NULL
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_claim_requests_link_id
    ON customer_claim_requests(link_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_claim_requests_status
    ON customer_claim_requests(status)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_claim_requests_submitted_at
    ON customer_claim_requests(submitted_at DESC)
  `)
  await executor.query(`
    ALTER TABLE customer_claim_requests
    ADD COLUMN IF NOT EXISTS requester_name VARCHAR(120) NOT NULL DEFAULT ''
  `)
  await executor.query(`
    ALTER TABLE customer_claim_requests
    ADD COLUMN IF NOT EXISTS requester_birth_date VARCHAR(20) NOT NULL DEFAULT ''
  `)
  await executor.query(`
    ALTER TABLE customer_claim_requests
    ADD COLUMN IF NOT EXISTS requester_phone VARCHAR(30) NOT NULL DEFAULT ''
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_app_profiles (
      id BIGSERIAL PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      device_id VARCHAR(191) NOT NULL,
      name VARCHAR(120) NOT NULL,
      birth_date VARCHAR(20) NOT NULL,
      phone VARCHAR(30) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_app_profiles_agent_customer_device
    ON customer_app_profiles(agent_id, customer_id, device_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_app_profiles_agent_customer
    ON customer_app_profiles(agent_id, customer_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_claim_request_files (
      id BIGSERIAL PRIMARY KEY,
      request_id BIGINT NOT NULL REFERENCES customer_claim_requests(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      storage_key VARCHAR(255) NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      content_type VARCHAR(100),
      file_size BIGINT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_claim_request_files_request
    ON customer_claim_request_files(request_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_claim_request_files_agent_customer
    ON customer_claim_request_files(agent_id, customer_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_app_push_tokens (
      id BIGSERIAL PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      device_id VARCHAR(191) NOT NULL,
      push_provider VARCHAR(30) NOT NULL,
      push_token VARCHAR(255) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      last_registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE customer_app_push_tokens
    DROP CONSTRAINT IF EXISTS customer_app_push_tokens_status_check
  `)
  await executor.query(`
    ALTER TABLE customer_app_push_tokens
    ADD CONSTRAINT customer_app_push_tokens_status_check
    CHECK (status IN ('active', 'inactive'))
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_app_push_tokens_push_token
    ON customer_app_push_tokens(push_token)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_app_push_tokens_agent_customer
    ON customer_app_push_tokens(agent_id, customer_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_app_push_tokens_device
    ON customer_app_push_tokens(device_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_app_push_tokens_status
    ON customer_app_push_tokens(status)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_news_reads (
      id BIGSERIAL PRIMARY KEY,
      news_id BIGINT NOT NULL,
      agent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      read_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_news_reads_news_customer
    ON customer_news_reads(news_id, customer_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_news_reads_agent_customer
    ON customer_news_reads(agent_id, customer_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_link_audit_logs (
      id BIGSERIAL PRIMARY KEY,
      agent_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      device_id VARCHAR(191),
      link_code VARCHAR(64),
      action VARCHAR(30) NOT NULL,
      result VARCHAR(20) NOT NULL,
      reason VARCHAR(255),
      meta_json JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_link_audit_logs_created
    ON customer_link_audit_logs(created_at DESC)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_link_audit_logs_agent_customer
    ON customer_link_audit_logs(agent_id, customer_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS customer_claim_status_logs (
      id BIGSERIAL PRIMARY KEY,
      request_id BIGINT NOT NULL REFERENCES customer_claim_requests(id) ON DELETE CASCADE,
      from_status VARCHAR(20),
      to_status VARCHAR(20) NOT NULL,
      changed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      memo VARCHAR(255)
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_claim_status_logs_request
    ON customer_claim_status_logs(request_id, changed_at DESC)
  `)
}

/**
 * CRM-Platform 1차 메타(industries / tenants / user_memberships).
 * - 도메인 테이블·users.role·users.ga_id·R2 실제 경로에는 관여하지 않는다.
 * - r2_key_prefix 는 기록용 템플릿 문자열(런타임 CRM_R2_OBJECT_ROOT 대체 안 함).
 */
async function ensureCrmPlatformMetaSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS industries (
      id BIGSERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE TABLE IF NOT EXISTS tenants (
      id BIGSERIAL PRIMARY KEY,
      industry_id BIGINT NOT NULL REFERENCES industries(id),
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      legacy_ga_id INTEGER UNIQUE REFERENCES ga_companies(id),
      r2_key_prefix TEXT,
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_tenants_industry_id
    ON tenants (industry_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS user_memberships (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      scope_type TEXT NOT NULL,
      scope_id TEXT,
      tenant_id BIGINT REFERENCES tenants(id),
      industry_id BIGINT REFERENCES industries(id),
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_user_memberships_user_role_scope_scopeid
    ON user_memberships (user_id, role, scope_type, (COALESCE(scope_id, '')))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_user_memberships_user_id
    ON user_memberships (user_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_user_memberships_tenant_id
    ON user_memberships (tenant_id)
    WHERE tenant_id IS NOT NULL
  `)

  await executor.query(`
    ALTER TABLE user_memberships
    ADD COLUMN IF NOT EXISTS membership_type TEXT NOT NULL DEFAULT 'agent'
  `)
  await executor.query(`
    ALTER TABLE user_memberships
    ADD COLUMN IF NOT EXISTS customer_access TEXT NOT NULL DEFAULT 'own'
  `)
  await executor.query(`
    UPDATE user_memberships
    SET
      membership_type = CASE LOWER(TRIM(COALESCE(role::text, '')))
          WHEN 'staff' THEN 'staff'
          WHEN 'tenant_admin' THEN 'admin'
          ELSE 'agent'
        END,
      customer_access = CASE LOWER(TRIM(COALESCE(role::text, '')))
          WHEN 'staff' THEN 'none'
          WHEN 'tenant_admin' THEN 'tenant'
          ELSE 'own'
        END,
      updated_at = NOW()
    WHERE scope_type = 'tenant'
      AND membership_type = 'agent'
      AND customer_access = 'own'
      AND LOWER(TRIM(COALESCE(role::text, ''))) IN ('staff', 'tenant_admin', 'user')
  `)
  await executor.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'user_memberships_customer_access_chk'
      ) THEN
        ALTER TABLE user_memberships
        ADD CONSTRAINT user_memberships_customer_access_chk
        CHECK (customer_access IN ('none', 'own', 'tenant', 'assigned'));
      END IF;
    END $$;
  `)
  await executor.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'user_memberships_membership_type_chk'
      ) THEN
        ALTER TABLE user_memberships
        ADD CONSTRAINT user_memberships_membership_type_chk
        CHECK (membership_type IN ('agent', 'staff', 'admin', 'owner'));
      END IF;
    END $$;
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS tenant_registration_codes (
      id BIGSERIAL PRIMARY KEY,
      code TEXT NOT NULL,
      tenant_id BIGINT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      industry_code TEXT NOT NULL REFERENCES industries(code) ON UPDATE CASCADE ON DELETE RESTRICT,
      default_membership_type TEXT NOT NULL DEFAULT 'agent',
      default_customer_access TEXT NOT NULL DEFAULT 'own',
      default_role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      expires_at TIMESTAMPTZ,
      max_uses INTEGER,
      used_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT tenant_reg_codes_default_membership_chk
        CHECK (default_membership_type IN ('agent', 'staff', 'admin', 'owner')),
      CONSTRAINT tenant_reg_codes_customer_access_chk
        CHECK (default_customer_access IN ('none', 'own', 'tenant', 'assigned')),
      CONSTRAINT tenant_reg_codes_default_role_chk
        CHECK (default_role IN ('user', 'staff', 'tenant_admin')),
      CONSTRAINT tenant_reg_codes_status_chk
        CHECK (status IN ('active', 'inactive')),
      CONSTRAINT tenant_reg_codes_max_uses_chk
        CHECK (max_uses IS NULL OR (max_uses >= 0 AND max_uses <= 100000000))
    )
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS tenant_registration_codes_code_uk
    ON tenant_registration_codes (code)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS tenant_registration_codes_tenant_idx
    ON tenant_registration_codes (tenant_id, status)
  `)

  await executor.query(`
    INSERT INTO industries (code, name, status, config)
    VALUES ('insurance', '보험', 'active', '{}'::jsonb)
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      status = EXCLUDED.status,
      updated_at = NOW()
  `)

  await executor.query(`
    INSERT INTO industries (code, name, status, config)
    VALUES ('gym', '체육관', 'active', '{}'::jsonb),
           ('government', '정부지원', 'active', '{}'::jsonb)
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      status = EXCLUDED.status,
      updated_at = NOW()
  `)

  await executor.query(`
    INSERT INTO tenants (industry_id, code, name, status, legacy_ga_id, r2_key_prefix, config)
    SELECT i.id, 'yjasset', '영진에셋', 'active', g.id,
      'crm-platform/{environment}/insurance/tenants/yjasset',
      '{}'::jsonb
    FROM industries i
    INNER JOIN ga_companies g ON g.code = 'YJASSET' AND g.is_deleted IS NOT TRUE
    WHERE i.code = 'insurance'
    LIMIT 1
    ON CONFLICT (code) DO UPDATE SET
      industry_id = EXCLUDED.industry_id,
      name = EXCLUDED.name,
      status = EXCLUDED.status,
      legacy_ga_id = EXCLUDED.legacy_ga_id,
      r2_key_prefix = EXCLUDED.r2_key_prefix,
      updated_at = NOW()
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS crm_customer_management_templates (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      industry_code TEXT NOT NULL REFERENCES industries(code) ON UPDATE CASCADE ON DELETE RESTRICT,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      revision INT NOT NULL DEFAULT 1,
      form_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
      list_columns JSONB NOT NULL DEFAULT '[]'::jsonb,
      detail_tabs JSONB NOT NULL DEFAULT '[]'::jsonb,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      shared_feature_bindings JSONB NOT NULL DEFAULT '[]'::jsonb,
      extension_feature_bindings JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT ccmt_status_check CHECK (status IN ('active', 'draft', 'archived'))
    )
  `)
  await executor.query(`
    ALTER TABLE crm_customer_management_templates
    DROP CONSTRAINT IF EXISTS ccmt_status_check
  `)
  await executor.query(`
    ALTER TABLE crm_customer_management_templates
    ADD CONSTRAINT ccmt_status_check CHECK (status IN ('active', 'draft', 'archived'))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_ccmt_industry_status_updated
    ON crm_customer_management_templates (industry_code, status, updated_at DESC)
  `)

  await executor.query(`
    ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS crm_customer_template_id BIGINT REFERENCES crm_customer_management_templates(id) ON DELETE SET NULL
  `)

  await executor.query(`
    ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS seat_limit INTEGER
  `)
  await executor.query(`
    ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS license_policy JSONB NOT NULL DEFAULT '{}'::jsonb
  `)
  await executor.query(`
    ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS billing_entitlement JSONB NOT NULL DEFAULT '{}'::jsonb
  `)
  await executor.query(`
    ALTER TABLE tenants
    DROP CONSTRAINT IF EXISTS tenants_seat_limit_check
  `)
  await executor.query(`
    ALTER TABLE tenants
    ADD CONSTRAINT tenants_seat_limit_check
    CHECK (seat_limit IS NULL OR (seat_limit >= 1 AND seat_limit <= 500000))
  `)

  await executor.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_login_ip TEXT
  `)
  await executor.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_login_user_agent TEXT
  `)

  /* t527: 실제 접속 채널·기기 telemetry (additive nullable, backfill 없음 — 다음 접속부터 누적) */
  await executor.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS first_client_type TEXT,
    ADD COLUMN IF NOT EXISTS last_client_type TEXT,
    ADD COLUMN IF NOT EXISTS last_device_model TEXT,
    ADD COLUMN IF NOT EXISTS last_app_version TEXT,
    ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS user_auth_sessions (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      ip_inet TEXT,
      user_agent TEXT,
      fingerprint TEXT
    )
  `)
  await executor.query(`
    ALTER TABLE user_auth_sessions
    ADD COLUMN IF NOT EXISTS client_type TEXT,
    ADD COLUMN IF NOT EXISTS platform TEXT,
    ADD COLUMN IF NOT EXISTS device_model TEXT,
    ADD COLUMN IF NOT EXISTS app_version TEXT
  `)
  await executor.query(`
    DROP INDEX IF EXISTS idx_user_auth_sessions_user_active
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_user_auth_sessions_user_active
    ON user_auth_sessions (user_id, expires_at DESC)
    WHERE revoked_at IS NULL
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS user_registered_devices (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      fingerprint TEXT NOT NULL,
      label TEXT,
      registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      revoked_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, fingerprint)
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_user_registered_devices_user
    ON user_registered_devices (user_id)
    WHERE revoked_at IS NULL
  `)
}

/**
 * users / ga / tenants 를 읽기만 함. NOT EXISTS 로 멱등 시드.
 * ensureBootstrapAdminUser 이후에 호출할 것(신규 SUPER_ADMIN 반영).
 *
 * tenant 스코프: scope_id = tenants.id::text (platform 은 scope_id NULL).
 * USER 계정 예전 오시드 보정: user 멤버십이 이미 있으면 중복 staff 삭제,
 * 단독 staff 행은 role=user 로 업데이트.
 */
async function seedCrmPlatformUserMemberships(executor) {
  await executor.query(`
    UPDATE user_memberships m
    SET scope_id = m.tenant_id::text,
        updated_at = NOW()
    WHERE m.scope_type = 'tenant'
      AND m.tenant_id IS NOT NULL
      AND m.scope_id IS DISTINCT FROM m.tenant_id::text
  `)

  await executor.query(`
    DELETE FROM user_memberships m
    USING users u, tenants t
    WHERE m.user_id = u.id
      AND COALESCE(u.is_deleted, FALSE) IS NOT TRUE
      AND UPPER(TRIM(COALESCE(u.role, ''))) = 'USER'
      AND m.role = 'staff'
      AND m.scope_type = 'tenant'
      AND t.legacy_ga_id = u.ga_id
      AND m.tenant_id IS NOT DISTINCT FROM t.id
      AND m.scope_id IS NOT DISTINCT FROM t.id::text
      AND EXISTS (
        SELECT 1 FROM user_memberships m2
        WHERE m2.user_id = m.user_id
          AND m2.role = 'user'
          AND m2.scope_type = 'tenant'
          AND m2.tenant_id IS NOT DISTINCT FROM t.id
          AND m2.scope_id IS NOT DISTINCT FROM t.id::text
      )
  `)

  await executor.query(`
    UPDATE user_memberships m
    SET role = 'user', updated_at = NOW()
    FROM users u, tenants t
    WHERE m.user_id = u.id
      AND COALESCE(u.is_deleted, FALSE) IS NOT TRUE
      AND UPPER(TRIM(COALESCE(u.role, ''))) = 'USER'
      AND m.role = 'staff'
      AND m.scope_type = 'tenant'
      AND t.legacy_ga_id = u.ga_id
      AND m.tenant_id IS NOT DISTINCT FROM t.id
      AND m.scope_id IS NOT DISTINCT FROM t.id::text
      AND NOT EXISTS (
        SELECT 1 FROM user_memberships m2
        WHERE m2.user_id = m.user_id
          AND m2.role = 'user'
          AND m2.scope_type = 'tenant'
          AND m2.tenant_id IS NOT DISTINCT FROM t.id
      )
  `)

  await executor.query(`
    INSERT INTO user_memberships (user_id, role, scope_type, scope_id, tenant_id, industry_id, status)
    SELECT u.id, 'super_admin', 'platform', NULL, NULL, NULL, 'active'
    FROM users u
    WHERE COALESCE(u.is_deleted, FALSE) IS NOT TRUE
      AND UPPER(TRIM(COALESCE(u.role, ''))) = 'SUPER_ADMIN'
      AND NOT EXISTS (
        SELECT 1 FROM user_memberships m
        WHERE m.user_id = u.id
          AND m.role = 'super_admin'
          AND m.scope_type = 'platform'
          AND COALESCE(m.scope_id, '') = ''
      )
  `)

  await executor.query(`
    INSERT INTO user_memberships (user_id, role, scope_type, scope_id, tenant_id, industry_id, status)
    SELECT u.id, 'tenant_admin', 'tenant', t.id::text, t.id, t.industry_id, 'active'
    FROM users u
    INNER JOIN tenants t ON t.legacy_ga_id = u.ga_id AND t.code = 'yjasset'
    WHERE COALESCE(u.is_deleted, FALSE) IS NOT TRUE
      AND UPPER(TRIM(COALESCE(u.role, ''))) = 'GA_ADMIN'
      AND NOT EXISTS (
        SELECT 1 FROM user_memberships m
        WHERE m.user_id = u.id
          AND m.role = 'tenant_admin'
          AND m.scope_type = 'tenant'
          AND m.tenant_id IS NOT DISTINCT FROM t.id
          AND m.scope_id IS NOT DISTINCT FROM t.id::text
      )
  `)

  await executor.query(`
    INSERT INTO user_memberships (user_id, role, scope_type, scope_id, tenant_id, industry_id, status)
    SELECT u.id, 'staff', 'tenant', t.id::text, t.id, t.industry_id, 'active'
    FROM users u
    INNER JOIN tenants t ON t.legacy_ga_id = u.ga_id AND t.code = 'yjasset'
    WHERE COALESCE(u.is_deleted, FALSE) IS NOT TRUE
      AND UPPER(TRIM(COALESCE(u.role, ''))) = 'GA_STAFF'
      AND NOT EXISTS (
        SELECT 1 FROM user_memberships m
        WHERE m.user_id = u.id
          AND m.role = 'staff'
          AND m.scope_type = 'tenant'
          AND m.tenant_id IS NOT DISTINCT FROM t.id
          AND m.scope_id IS NOT DISTINCT FROM t.id::text
      )
  `)

  await executor.query(`
    INSERT INTO user_memberships (user_id, role, scope_type, scope_id, tenant_id, industry_id, status)
    SELECT u.id, 'user', 'tenant', t.id::text, t.id, t.industry_id, 'active'
    FROM users u
    INNER JOIN tenants t ON t.legacy_ga_id = u.ga_id AND t.code = 'yjasset'
    WHERE COALESCE(u.is_deleted, FALSE) IS NOT TRUE
      AND UPPER(TRIM(COALESCE(u.role, ''))) = 'USER'
      AND NOT EXISTS (
        SELECT 1 FROM user_memberships m
        WHERE m.user_id = u.id
          AND m.role = 'user'
          AND m.scope_type = 'tenant'
          AND m.tenant_id IS NOT DISTINCT FROM t.id
          AND m.scope_id IS NOT DISTINCT FROM t.id::text
      )
  `)
}

export async function initDb() {
  const startedAt = Date.now()
  console.log('[initDb] 시작 (idempotent DDL·시드 — 원격 DB면 수 분 소요될 수 있음)')

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username VARCHAR(50) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'
  `)

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT ''
  `)

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT ''
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ga_companies (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    ALTER TABLE ga_companies
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'
  `)
  await pool.query(`
    ALTER TABLE ga_companies
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false
  `)
  await pool.query(`ALTER TABLE ga_companies DROP CONSTRAINT IF EXISTS ga_companies_status_check`)
  await pool.query(`
    ALTER TABLE ga_companies
    ADD CONSTRAINT ga_companies_status_check
    CHECK (status IN ('active', 'blocked', 'inactive'))
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ga_history (
      id SERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      old_code VARCHAR(64) NOT NULL,
      new_code VARCHAR(64) NOT NULL,
      old_name VARCHAR(255) NOT NULL,
      new_name VARCHAR(255) NOT NULL,
      changed_by TEXT NOT NULL,
      changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ga_history_ga_id
    ON ga_history (ga_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ga_groups (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      logo_url TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ga_group_members (
      ga_id INTEGER PRIMARY KEY REFERENCES ga_companies(id) ON DELETE CASCADE,
      group_id INTEGER NOT NULL REFERENCES ga_groups(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ga_group_members_group_id
    ON ga_group_members (group_id)
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ga_group_excel_upload_batches (
      id SERIAL PRIMARY KEY,
      group_id INTEGER NOT NULL REFERENCES ga_groups(id) ON DELETE CASCADE,
      file_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (group_id, file_hash)
    )
  `)

  await pool.query(
    `
    INSERT INTO ga_companies (name, code)
    VALUES ('영진에셋', 'YJASSET')
    ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
    `,
  )

  await ensureGeneralGaCompany(pool)

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'
  `)
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false
  `)
  await pool.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check`)
  await pool.query(`
    ALTER TABLE users
    ADD CONSTRAINT users_status_check
    CHECK (status IN ('active', 'blocked', 'inactive', 'reset', 'deletion_requested'))
  `)
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ
  `)

  /* 휴대폰 유니크는 운영 정책 확정 후 ADD CONSTRAINT ... UNIQUE (phone_number) 등으로 붙일 수 있음 */
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS phone_number VARCHAR(20)
  `)
  /*
   * PDF 자동화 엔진의 고객 자동 매핑 대상 컬럼.
   * 프로필 UI 는 후속 PR. 지금은 NULL 로 시작하며, 값이 비어 있으면 render 엔진이
   * "사용자가 직접 입력" 로 폴백하므로 기존 흐름에 영향이 없다.
   */
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS customer_dob DATE
  `)
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS customer_address TEXT
  `)

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_sms_requested_at TIMESTAMPTZ
  `)
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS sms_request_count INTEGER NOT NULL DEFAULT 0
  `)
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS sms_request_window_start TIMESTAMPTZ
  `)

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS sms_blocked_until TIMESTAMPTZ
  `)
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS sms_auth_failure_count INTEGER NOT NULL DEFAULT 0
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sms_verification_codes (
      id SERIAL PRIMARY KEY,
      purpose VARCHAR(50) NOT NULL,
      user_id TEXT NULL,
      username VARCHAR(100) NULL,
      phone_number VARCHAR(20) NOT NULL,
      code VARCHAR(10) NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      verified_at TIMESTAMPTZ NULL,
      used BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sms_verification_phone_purpose
    ON sms_verification_codes (phone_number, purpose)
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sms_verification_user_purpose
    ON sms_verification_codes (user_id, purpose)
  `)

  await pool.query(`
    ALTER TABLE sms_verification_codes
    ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sms_verification_logs (
      id SERIAL PRIMARY KEY,
      user_id TEXT NULL,
      phone_number VARCHAR(20) NOT NULL,
      purpose VARCHAR(50) NOT NULL,
      success BOOLEAN NOT NULL,
      ip TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sms_verification_logs_created
    ON sms_verification_logs (created_at DESC)
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sms_verification_logs_user_created
    ON sms_verification_logs (user_id, created_at DESC)
    WHERE user_id IS NOT NULL
  `)

  await pool.query(`
    ALTER TABLE sms_verification_logs
    ADD COLUMN IF NOT EXISTS user_agent TEXT NOT NULL DEFAULT ''
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS signup_welcome_sms_log (
      user_id TEXT PRIMARY KEY,
      phone_number VARCHAR(20) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'queued',
      provider VARCHAR(32) NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS delegate_password_plaintext TEXT
  `)

  await pool.query(`
    UPDATE users
    SET delegate_password_plaintext = NULL
    WHERE delegate_password_plaintext IS NOT NULL
      AND password_hash IS NOT NULL
      AND TRIM(password_hash) <> ''
  `)

  await pool.query(`
    UPDATE users u
    SET ga_id = g.id
    FROM ga_companies g
    WHERE g.code = 'YJASSET' AND u.ga_id IS NULL
  `)

  await pool.query(`
    UPDATE users SET role = CASE role
      WHEN 'super_admin' THEN 'SUPER_ADMIN'
      WHEN 'staff' THEN 'GA_ADMIN'
      WHEN 'user' THEN 'USER'
      WHEN 'SUPER_ADMIN' THEN 'SUPER_ADMIN'
      WHEN 'GA_ADMIN' THEN 'GA_ADMIN'
      WHEN 'GA_STAFF' THEN 'GA_STAFF'
      WHEN 'USER' THEN 'USER'
      ELSE 'USER'
    END
  `)

  const nullGaUsers = await pool.query(`SELECT COUNT(*) AS c FROM users WHERE ga_id IS NULL`)
  if ((nullGaUsers.rows[0]?.c ?? 0) > 0) {
    throw new Error('[initDb] users.ga_id 가 비어 있는 행이 있습니다.')
  }

  await pool.query(`
    ALTER TABLE users ALTER COLUMN ga_id SET NOT NULL
  `)

  await ensureCrmPlatformMetaSchema(pool)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS feature_requests (
      id SERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT feature_requests_status_check CHECK (status IN ('pending', 'reviewed', 'done'))
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_feature_requests_created
    ON feature_requests(created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_feature_requests_ga
    ON feature_requests(ga_id)
  `)

  await pool.query(`
    ALTER TABLE feature_requests
    ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT ''
  `)
  await pool.query(`
    ALTER TABLE feature_requests
    ADD COLUMN IF NOT EXISTS request_type TEXT NOT NULL DEFAULT 'feature'
  `)
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'feature_requests_request_type_check'
      ) THEN
        ALTER TABLE feature_requests
          ADD CONSTRAINT feature_requests_request_type_check
          CHECK (request_type IN ('error', 'inquiry', 'feature', 'other'));
      END IF;
    END $$;
  `)
  await pool.query(`
    UPDATE feature_requests
    SET title = LEFT(TRIM(content), 120)
    WHERE COALESCE(TRIM(title), '') = ''
      AND TRIM(content) <> ''
  `)

  // 문의/요청 댓글.
  // - feature_requests(1) : feature_request_comments(N) 관계.
  // - author_role 은 현재 'admin' 만 기록되지만, 추후 요청자 답글을 허용할 경우
  //   'user' 등 다른 값을 추가할 수 있도록 CHECK 제약 대신 애플리케이션 레이어에서 검증한다.
  // - 요청이 삭제되면 댓글도 함께 정리(CASCADE).
  //
  // 운영 DB 에 이 테이블이 "일부 스키마" 로 이미 존재할 수 있는 과도기가 있었으므로,
  // 신규 환경/기존 환경 모두에서 동일하게 수렴하도록 자가치유(ALTER ... IF NOT EXISTS)
  // 패턴을 사용한다. 제약(NOT NULL, FK) 은 중복 추가를 피하기 위해 DO 블록으로 감싼다.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS feature_request_comments (
      id SERIAL PRIMARY KEY
    )
  `)
  await pool.query(`
    ALTER TABLE feature_request_comments
      ADD COLUMN IF NOT EXISTS request_id INTEGER,
      ADD COLUMN IF NOT EXISTS feature_request_id INTEGER,
      ADD COLUMN IF NOT EXISTS ga_id INTEGER,
      ADD COLUMN IF NOT EXISTS author_id TEXT,
      ADD COLUMN IF NOT EXISTS author_user_id TEXT,
      ADD COLUMN IF NOT EXISTS author_role TEXT,
      ADD COLUMN IF NOT EXISTS author_username TEXT,
      ADD COLUMN IF NOT EXISTS content TEXT,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `)
  // 레거시(request_id/author_id) ↔ 신규(feature_request_id/author_user_id) 상호 backfill
  await pool.query(`
    UPDATE feature_request_comments
    SET feature_request_id = request_id
    WHERE feature_request_id IS NULL
      AND request_id IS NOT NULL
  `)
  await pool.query(`
    UPDATE feature_request_comments
    SET request_id = feature_request_id
    WHERE request_id IS NULL
      AND feature_request_id IS NOT NULL
  `)
  await pool.query(`
    UPDATE feature_request_comments
    SET author_user_id = author_id
    WHERE author_user_id IS NULL
      AND author_id IS NOT NULL
  `)
  await pool.query(`
    UPDATE feature_request_comments
    SET author_id = author_user_id
    WHERE author_id IS NULL
      AND author_user_id IS NOT NULL
  `)
  await pool.query(`
    UPDATE feature_request_comments c
    SET ga_id = r.ga_id
    FROM feature_requests r
    WHERE c.ga_id IS NULL
      AND (
        c.feature_request_id = r.id
        OR c.request_id = r.id
      )
  `)
  // FK(feature_request_id → feature_requests.id) - 이미 존재하면 무시.
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'feature_request_comments_feature_request_id_fkey'
      ) THEN
        ALTER TABLE feature_request_comments
          ADD CONSTRAINT feature_request_comments_feature_request_id_fkey
          FOREIGN KEY (feature_request_id) REFERENCES feature_requests(id)
          ON DELETE CASCADE;
      END IF;
    END $$;
  `)
  // FK(author_user_id → users.id) - 이미 존재하면 무시.
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'feature_request_comments_author_user_id_fkey'
      ) THEN
        ALTER TABLE feature_request_comments
          ADD CONSTRAINT feature_request_comments_author_user_id_fkey
          FOREIGN KEY (author_user_id) REFERENCES users(id)
          ON DELETE CASCADE;
      END IF;
    END $$;
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_frc_request_created
    ON feature_request_comments(feature_request_id, created_at)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_feature_request_comments_ga_request
    ON feature_request_comments (ga_id, feature_request_id, created_at, id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_forms (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_name TEXT NOT NULL DEFAULT '',
      car_number TEXT NOT NULL DEFAULT '',
      expiry_date DATE,
      form_data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  // 구버전 스키마 호환: 누락 컬럼을 보강한다.
  await pool.query(`
    ALTER TABLE insurance_forms
    ADD COLUMN IF NOT EXISTS customer_name TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS car_number TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS expiry_date DATE,
    ADD COLUMN IF NOT EXISTS form_data JSONB NOT NULL DEFAULT CAST('{}' AS jsonb),
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `)

  await pool.query(`
    UPDATE insurance_forms
    SET updated_at = NOW()
    WHERE updated_at IS NULL
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_forms_user
    ON insurance_forms(user_id)
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_forms_expiry
    ON insurance_forms(expiry_date)
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_forms_user_updated
    ON insurance_forms(user_id, updated_at DESC)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customers (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT '',
      ssn TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      carrier TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      height TEXT NOT NULL DEFAULT '',
      weight TEXT NOT NULL DEFAULT '',
      job TEXT NOT NULL DEFAULT '',
      driving TEXT NOT NULL DEFAULT '',
      medical TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS contract_status TEXT NOT NULL DEFAULT 'CONTRACTED'
      CHECK (contract_status IN ('CONTRACTED', 'UNCONTRACTED'))
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customers_user_search
    ON customers(user_id, created_at DESC)
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customers_user_id
    ON customers(user_id)
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customers_search
    ON customers(user_id, name, phone)
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    UPDATE customers c
    SET ga_id = u.ga_id
    FROM users u
    WHERE c.user_id = u.id AND c.ga_id IS NULL
  `)
  const nullCust = await pool.query(`SELECT COUNT(*) AS c FROM customers WHERE ga_id IS NULL`)
  if ((nullCust.rows[0]?.c ?? 0) > 0) {
    throw new Error('[initDb] customers.ga_id NULL')
  }
  await pool.query(`ALTER TABLE customers ALTER COLUMN ga_id SET NOT NULL`)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customers_ga
    ON customers(ga_id)
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS car_number TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS car_model TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS car_year TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS renewal_date DATE
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS insurance_age INTEGER,
    ADD COLUMN IF NOT EXISTS next_age_date DATE,
    ADD COLUMN IF NOT EXISTS is_driver BOOLEAN,
    ADD COLUMN IF NOT EXISTS car_type TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS notes JSONB NOT NULL DEFAULT CAST('[]' AS jsonb)
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT FALSE
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS sms_opt_out BOOLEAN NOT NULL DEFAULT FALSE
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS birth_date DATE
  `)
  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS customer_code VARCHAR(50)
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS crm_extension JSONB NOT NULL DEFAULT CAST('{"v":1,"fields":{}}' AS jsonb)
  `)
  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS inflow_source TEXT,
    ADD COLUMN IF NOT EXISTS inflow_source_note TEXT,
    ADD COLUMN IF NOT EXISTS referrer_name TEXT
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customers_inflow_source
    ON customers(inflow_source)
  `)
  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS address_sido TEXT,
    ADD COLUMN IF NOT EXISTS address_sigungu TEXT,
    ADD COLUMN IF NOT EXISTS address_eupmyeondong TEXT
  `)
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'customers_customer_code_key'
      ) THEN
        ALTER TABLE customers
        ADD CONSTRAINT customers_customer_code_key UNIQUE (customer_code);
      END IF;
    END $$;
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES tenants(id) ON DELETE SET NULL
  `)
  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
  `)
  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
  `)
  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS visibility_scope TEXT NOT NULL DEFAULT 'own'
  `)
  await pool.query(`
    UPDATE customers c
    SET tenant_id = t.id
    FROM tenants t
    WHERE c.ga_id = t.legacy_ga_id
      AND c.tenant_id IS NULL
  `)
  await pool.query(`
    UPDATE customers SET owner_user_id = user_id WHERE owner_user_id IS NULL
  `)
  await pool.query(`
    UPDATE customers SET created_by_user_id = user_id WHERE created_by_user_id IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customers_region_owner
    ON customers (
      ga_id,
      (COALESCE(owner_user_id, user_id)),
      address_sido,
      address_sigungu,
      address_eupmyeondong
    )
    WHERE deleted_at IS NULL AND address_sido IS NOT NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customers_tenant_id
    ON customers (tenant_id)
    WHERE tenant_id IS NOT NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_cars (
      id BIGSERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      car_type TEXT NOT NULL DEFAULT '',
      car_number TEXT NOT NULL DEFAULT '',
      car_model TEXT NOT NULL DEFAULT '',
      car_year TEXT NOT NULL DEFAULT '',
      renewal_date DATE NULL,
      memo TEXT NOT NULL DEFAULT '',
      is_primary BOOLEAN NOT NULL DEFAULT false,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_cars_customer_id
    ON customer_cars(customer_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_cars_user_customer
    ON customer_cars(user_id, customer_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_cars_ga_customer
    ON customer_cars(ga_id, customer_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_cars_renewal_date
    ON customer_cars(renewal_date)
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_cars_primary_per_customer
    ON customer_cars(customer_id)
    WHERE is_primary = true
  `)
  /** 자동차 정보 — 보험회사(자유 입력). nullable 추가 컬럼, 기존 행은 NULL 유지 */
  await pool.query(`
    ALTER TABLE customer_cars
    ADD COLUMN IF NOT EXISTS insurance_company TEXT NULL
  `)

  await pool.query(`
    INSERT INTO customer_cars (
      customer_id,
      user_id,
      ga_id,
      car_type,
      car_number,
      car_model,
      car_year,
      renewal_date,
      is_primary,
      sort_order
    )
    SELECT
      c.id,
      c.user_id,
      c.ga_id,
      COALESCE(c.car_type, ''),
      COALESCE(c.car_number, ''),
      COALESCE(c.car_model, ''),
      COALESCE(c.car_year, ''),
      c.renewal_date,
      true,
      0
    FROM customers c
    WHERE NOT EXISTS (
      SELECT 1 FROM customer_cars cc WHERE cc.customer_id = c.id
    )
    AND (
      COALESCE(TRIM(c.car_type), '') <> ''
      OR COALESCE(TRIM(c.car_number), '') <> ''
      OR COALESCE(TRIM(c.car_model), '') <> ''
      OR COALESCE(TRIM(c.car_year), '') <> ''
      OR c.renewal_date IS NOT NULL
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_special_dates (
      id BIGSERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      purpose_type TEXT NOT NULL DEFAULT 'CELEBRATION',
      title TEXT NOT NULL DEFAULT '',
      date_value DATE NOT NULL,
      memo TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      deleted_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_special_dates_customer_id
    ON customer_special_dates(customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_special_dates_user_customer
    ON customer_special_dates(user_id, customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_special_dates_ga_customer
    ON customer_special_dates(ga_id, customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_special_dates_date_value
    ON customer_special_dates(date_value)
    WHERE deleted_at IS NULL
  `)

  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'customer_special_dates_purpose_type_check'
      ) THEN
        ALTER TABLE customer_special_dates
        ADD CONSTRAINT customer_special_dates_purpose_type_check
        CHECK (purpose_type IN ('CELEBRATION', 'THANKS', 'NOTICE', 'CHECKUP'));
      END IF;
    END $$
  `)

  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS business_representative_name TEXT NOT NULL DEFAULT ''
  `)
  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS business_number TEXT NOT NULL DEFAULT ''
  `)
  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS business_address TEXT NOT NULL DEFAULT ''
  `)
  await pool.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS business_memo TEXT NOT NULL DEFAULT ''
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_fire_insurance_locations (
      id BIGSERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      address TEXT NOT NULL DEFAULT '',
      memo TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      deleted_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_fire_insurance_locations_customer_id
    ON customer_fire_insurance_locations(customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_fire_insurance_locations_user_customer
    ON customer_fire_insurance_locations(user_id, customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_fire_insurance_locations_ga_customer
    ON customer_fire_insurance_locations(ga_id, customer_id)
    WHERE deleted_at IS NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_custom_fields (
      id BIGSERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      label TEXT NOT NULL DEFAULT '',
      value TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      deleted_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_custom_fields_customer_id
    ON customer_custom_fields(customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_custom_fields_user_customer
    ON customer_custom_fields(user_id, customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_custom_fields_ga_customer
    ON customer_custom_fields(ga_id, customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_custom_fields_customer_sort
    ON customer_custom_fields(customer_id, sort_order)
    WHERE deleted_at IS NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_premium_payment_methods (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      insurance_company TEXT NOT NULL DEFAULT '',
      policy_number TEXT NOT NULL DEFAULT '',
      cardholder_name TEXT NOT NULL DEFAULT '',
      card_number_ciphertext TEXT NOT NULL,
      encryption_key_version TEXT NOT NULL DEFAULT '1',
      card_number_last4 TEXT NOT NULL DEFAULT '',
      card_brand TEXT NULL,
      card_expiry_month SMALLINT NOT NULL,
      card_expiry_year SMALLINT NOT NULL,
      memo TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by TEXT NULL,
      updated_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ NULL,
      CONSTRAINT customer_premium_payment_methods_expiry_month_check
        CHECK (card_expiry_month BETWEEN 1 AND 12),
      CONSTRAINT customer_premium_payment_methods_expiry_year_check
        CHECK (card_expiry_year BETWEEN 2000 AND 2100)
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_premium_payments_customer_active
    ON customer_premium_payment_methods(customer_id, is_active)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_premium_payments_ga_owner
    ON customer_premium_payment_methods(ga_id, owner_user_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_premium_payments_last4
    ON customer_premium_payment_methods(card_number_last4)
    WHERE deleted_at IS NULL
  `)

  /* 카드 수납: 고객 카드정보 / 수납 대상 계약 / 월별 완료 이력 */
  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_payment_cards (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      label TEXT NOT NULL DEFAULT '',
      card_owner_name TEXT NOT NULL DEFAULT '',
      card_number_ciphertext TEXT NOT NULL,
      encryption_key_version TEXT NOT NULL DEFAULT '1',
      card_number_last4 TEXT NOT NULL DEFAULT '',
      card_expiry_month SMALLINT NOT NULL,
      card_expiry_year SMALLINT NOT NULL,
      is_default BOOLEAN NOT NULL DEFAULT FALSE,
      created_by TEXT NULL,
      updated_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ NULL,
      CONSTRAINT customer_payment_cards_expiry_month_check
        CHECK (card_expiry_month BETWEEN 1 AND 12),
      CONSTRAINT customer_payment_cards_expiry_year_check
        CHECK (card_expiry_year BETWEEN 2000 AND 2100)
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_payment_cards_customer
    ON customer_payment_cards(customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_payment_cards_ga_owner
    ON customer_payment_cards(ga_id, owner_user_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_payment_cards_last4
    ON customer_payment_cards(card_number_last4)
    WHERE deleted_at IS NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_card_payment_contracts (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      payment_card_id BIGINT NULL REFERENCES customer_payment_cards(id) ON DELETE SET NULL,
      insurance_company TEXT NOT NULL DEFAULT '',
      policy_number TEXT NULL,
      product_name TEXT NULL,
      premium_amount NUMERIC(14, 0) NULL,
      payment_day SMALLINT NULL,
      memo TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PENDING',
      last_completed_at TIMESTAMPTZ NULL,
      created_by TEXT NULL,
      updated_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ NULL,
      CONSTRAINT customer_card_payment_contracts_payment_day_check
        CHECK (payment_day IS NULL OR (payment_day BETWEEN 1 AND 31)),
      CONSTRAINT customer_card_payment_contracts_status_check
        CHECK (status IN ('PENDING', 'PAUSED'))
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_card_payment_contracts_customer
    ON customer_card_payment_contracts(customer_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_card_payment_contracts_ga
    ON customer_card_payment_contracts(ga_id, owner_user_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_card_payment_contracts_company
    ON customer_card_payment_contracts(insurance_company)
    WHERE deleted_at IS NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_card_payment_completions (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      contract_id BIGINT NOT NULL REFERENCES customer_card_payment_contracts(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      target_month TEXT NOT NULL,
      completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_by TEXT NULL,
      memo TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT customer_card_payment_completions_month_check
        CHECK (target_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
      CONSTRAINT customer_card_payment_completions_unique
        UNIQUE (contract_id, target_month)
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_card_payment_completions_month
    ON customer_card_payment_completions(ga_id, target_month)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_card_payment_completions_customer
    ON customer_card_payment_completions(customer_id, target_month)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ga_customer_excel_settings (
      ga_id INTEGER PRIMARY KEY REFERENCES ga_companies(id) ON DELETE CASCADE,
      feature_enabled BOOLEAN NOT NULL DEFAULT false,
      config_ready BOOLEAN NOT NULL DEFAULT false,
      sample_original_filename TEXT,
      sample_uploaded_at TIMESTAMPTZ,
      sample_columns JSONB NOT NULL DEFAULT '[]'::jsonb,
      match_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
      display_column_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      filter_column_id TEXT,
      filter_op TEXT,
      filter_value TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      settings_version INTEGER NOT NULL DEFAULT 1
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ga_customer_excel_uploads (
      id SERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      uploaded_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      original_filename TEXT NOT NULL DEFAULT '',
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      row_count INTEGER NOT NULL DEFAULT 0,
      settings_version_at_upload INTEGER NOT NULL DEFAULT 1
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ga_customer_excel_uploads_ga
    ON ga_customer_excel_uploads(ga_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ga_customer_excel_rows (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      upload_id INTEGER NOT NULL REFERENCES ga_customer_excel_uploads(id) ON DELETE CASCADE,
      row_index INTEGER NOT NULL,
      cells JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ga_customer_excel_rows_ga_upload
    ON ga_customer_excel_rows(ga_id, upload_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ga_customer_match_aliases (
      id SERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      alias_value TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT ga_customer_match_aliases_value_len CHECK (char_length(alias_value) <= 100)
    )
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS ga_customer_match_aliases_ga_customer_value_uk
    ON ga_customer_match_aliases(ga_id, customer_id, alias_value)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ga_customer_match_aliases_lookup
    ON ga_customer_match_aliases(ga_id, customer_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_excel_data (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      row_index INTEGER NOT NULL,
      row_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_user_excel_data_user_ga
    ON user_excel_data(user_id, ga_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_excel_column_settings (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      column_name TEXT NOT NULL,
      is_visible BOOLEAN NOT NULL DEFAULT true,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, ga_id, column_name)
    )
  `)

  // 일정 화면 표시 설정(사용자별) — additive only
  await ensureScheduleViewPrefsTable(pool)

  await pool.query(`
    ALTER TABLE insurance_forms
    ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_forms_user_customer
    ON insurance_forms(user_id, customer_id)
    WHERE customer_id IS NOT NULL
  `)

  await pool.query(`
    ALTER TABLE insurance_forms
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    UPDATE insurance_forms f
    SET ga_id = u.ga_id
    FROM users u
    WHERE f.user_id = u.id AND f.ga_id IS NULL
  `)
  const nullForms = await pool.query(`SELECT COUNT(*) AS c FROM insurance_forms WHERE ga_id IS NULL`)
  if ((nullForms.rows[0]?.c ?? 0) > 0) {
    throw new Error('[initDb] insurance_forms.ga_id NULL')
  }
  await pool.query(`ALTER TABLE insurance_forms ALTER COLUMN ga_id SET NOT NULL`)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_forms_ga
    ON insurance_forms(ga_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_contacts (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL CHECK (category IN ('LIFE', 'NON_LIFE', 'GENERAL')),
      company_name TEXT NOT NULL,
      manager_name TEXT NOT NULL,
      position TEXT NOT NULL DEFAULT '',
      phone_number TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    ALTER TABLE insurance_contacts
    ADD COLUMN IF NOT EXISTS category TEXT,
    ADD COLUMN IF NOT EXISTS company_name TEXT,
    ADD COLUMN IF NOT EXISTS manager_name TEXT,
    ADD COLUMN IF NOT EXISTS position TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS phone_number TEXT,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_contacts_category
    ON insurance_contacts(category, company_name, manager_name)
  `)

  await pool.query(`
    ALTER TABLE insurance_contacts
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    ALTER TABLE insurance_contacts
    ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS owner_scope TEXT NOT NULL DEFAULT 'GA'
  `)
  await pool.query(`
    UPDATE insurance_contacts
    SET owner_scope = 'USER'
    WHERE user_id IS NOT NULL
      AND owner_scope = 'GA'
  `)
  await pool.query(`
    UPDATE insurance_contacts
    SET owner_scope = 'GA'
    WHERE owner_scope IS NULL OR TRIM(owner_scope) = ''
  `)
  await pool.query(`
    UPDATE insurance_contacts
    SET ga_id = NULL
    WHERE owner_scope = 'USER' AND ga_id IS NOT NULL
  `)
  await pool.query(`
    UPDATE insurance_contacts c
    SET ga_id = g.id
    FROM ga_companies g
    WHERE g.code = 'YJASSET'
      AND c.owner_scope = 'GA'
      AND c.ga_id IS NULL
      AND c.user_id IS NULL
  `)
  const nullIcGa = await pool.query(
    `
    SELECT COUNT(*) AS c
    FROM insurance_contacts
    WHERE owner_scope = 'GA'
      AND ga_id IS NULL
      AND user_id IS NULL
    `,
  )
  if ((nullIcGa.rows[0]?.c ?? 0) > 0) {
    throw new Error('[initDb] insurance_contacts.ga_id NULL')
  }
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_contacts_ga
    ON insurance_contacts(ga_id)
  `)
  await pool.query(`ALTER TABLE insurance_contacts ALTER COLUMN ga_id DROP NOT NULL`)
  await pool.query(`
    DO $$ BEGIN
      ALTER TABLE insurance_contacts ADD CONSTRAINT insurance_contacts_owner_invariant
      CHECK (
        (owner_scope = 'GA' AND ga_id IS NOT NULL AND user_id IS NULL)
        OR (owner_scope = 'USER' AND user_id IS NOT NULL AND ga_id IS NULL)
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_contacts_user
    ON insurance_contacts(user_id)
    WHERE user_id IS NOT NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_contact_updates (
      id TEXT PRIMARY KEY,
      contact_id TEXT,
      action_type TEXT NOT NULL CHECK (action_type IN ('CREATE', 'UPDATE', 'DELETE')),
      category TEXT NOT NULL CHECK (category IN ('LIFE', 'NON_LIFE', 'GENERAL')),
      company_name TEXT NOT NULL,
      manager_name TEXT NOT NULL,
      position TEXT NOT NULL DEFAULT '',
      old_phone_number TEXT,
      new_phone_number TEXT,
      description TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    ALTER TABLE insurance_contact_updates
    ADD COLUMN IF NOT EXISTS contact_id TEXT,
    ADD COLUMN IF NOT EXISTS action_type TEXT,
    ADD COLUMN IF NOT EXISTS category TEXT,
    ADD COLUMN IF NOT EXISTS company_name TEXT,
    ADD COLUMN IF NOT EXISTS manager_name TEXT,
    ADD COLUMN IF NOT EXISTS position TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS old_phone_number TEXT,
    ADD COLUMN IF NOT EXISTS new_phone_number TEXT,
    ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_contact_updates_created
    ON insurance_contact_updates(created_at DESC)
  `)

  await pool.query(`
    ALTER TABLE insurance_contact_updates
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    UPDATE insurance_contact_updates u
    SET ga_id = c.ga_id
    FROM insurance_contacts c
    WHERE u.contact_id = c.id AND u.ga_id IS NULL
  `)
  await pool.query(`
    UPDATE insurance_contact_updates u
    SET ga_id = g.id
    FROM ga_companies g
    WHERE g.code = 'YJASSET' AND u.ga_id IS NULL
  `)
  const nullIcuGa = await pool.query(`SELECT COUNT(*) AS c FROM insurance_contact_updates WHERE ga_id IS NULL`)
  if ((nullIcuGa.rows[0]?.c ?? 0) > 0) {
    throw new Error('[initDb] insurance_contact_updates.ga_id NULL')
  }
  await pool.query(`ALTER TABLE insurance_contact_updates ALTER COLUMN ga_id SET NOT NULL`)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_contact_meta (
      meta_key TEXT PRIMARY KEY,
      meta_value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_company_master (
      id SERIAL PRIMARY KEY,
      category TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '',
      customer_center TEXT NOT NULL DEFAULT '',
      system_phone TEXT NOT NULL DEFAULT '',
      incall_number TEXT NOT NULL DEFAULT '',
      visit_info TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_company_contacts (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES insurance_company_master(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT '',
      position TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT ''
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_general_request (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES insurance_company_master(id) ON DELETE CASCADE,
      description TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      fax TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT ''
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_company_contacts_company
    ON insurance_company_contacts(company_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_company_update_log (
      id SERIAL PRIMARY KEY,
      company_id INTEGER REFERENCES insurance_company_master(id) ON DELETE SET NULL,
      company_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by_username TEXT NOT NULL DEFAULT '',
      before_payload JSONB NOT NULL DEFAULT '{}',
      after_payload JSONB NOT NULL DEFAULT '{}'
    )
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_company_update_log_updated
    ON insurance_company_update_log (updated_at DESC)
  `)

  /** 보험사(마스터) 삭제 후에도 콘텐츠 보존 — company_id 끊고 표시용 스냅샷 유지 */
  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_company_newsletters (
      id TEXT PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      company_id INTEGER REFERENCES insurance_company_master(id) ON DELETE SET NULL,
      company_name_snapshot TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      body_text TEXT NOT NULL DEFAULT '',
      payload JSONB NOT NULL DEFAULT CAST('{}' AS jsonb),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_company_newsletters_ga
    ON insurance_company_newsletters(ga_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_company_newsletters_company
    ON insurance_company_newsletters(company_id)
    WHERE company_id IS NOT NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS newsletter_boards (
      id TEXT PRIMARY KEY,
      ga_id INTEGER REFERENCES ga_companies(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      label TEXT NOT NULL,
      is_public BOOLEAN NOT NULL DEFAULT false,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      is_deleted BOOLEAN NOT NULL DEFAULT false,
      deleted_at TIMESTAMPTZ
    )
  `)
  // 활성 slug unique 는 board_scope/owner_ga_id 기준으로 아래에서 생성한다.
  // 여기서 전역 UNIQUE(slug) 를 만들면 이후 DROP 후 재기동 시 중복 slug 데이터에 막혀 startup 이 실패한다.
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_newsletter_boards_visible
    ON newsletter_boards(is_public, ga_id, is_deleted)
  `)
  await pool.query(`
    ALTER TABLE newsletter_boards
    ADD COLUMN IF NOT EXISTS content_scope TEXT NOT NULL DEFAULT 'ga'
  `)
  await pool.query(`
    UPDATE newsletter_boards
    SET content_scope = CASE WHEN is_public = true THEN 'global' ELSE 'ga' END
    WHERE content_scope IS NULL OR content_scope = ''
  `)
  await pool.query(`
    UPDATE newsletter_boards
    SET ga_id = NULL
    WHERE ga_id IS NOT NULL
  `)

  await pool.query(`
    ALTER TABLE insurance_company_newsletters
    ALTER COLUMN ga_id DROP NOT NULL
  `)

  /** 소식지 soft-delete: 삭제 시 row 를 보존하고 deleted_at 만 채운다(복구·이력 보존). */
  await pool.query(`
    ALTER TABLE insurance_company_newsletters
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_company_newsletters_active
    ON insurance_company_newsletters(ga_id)
    WHERE deleted_at IS NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS public_board_writer_accounts (
      id TEXT PRIMARY KEY,
      login_id TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT true,
      allowed_board_ids TEXT[],
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_login_at TIMESTAMPTZ
    )
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_public_board_writer_login_active
    ON public_board_writer_accounts(LOWER(TRIM(login_id)))
    WHERE is_active = true
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_company_newsletter_attachments (
      id TEXT PRIMARY KEY,
      newsletter_id TEXT NOT NULL REFERENCES insurance_company_newsletters(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      url TEXT NOT NULL,
      object_key TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes BIGINT NOT NULL DEFAULT 0,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_icn_att_newsletter
    ON insurance_company_newsletter_attachments(newsletter_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_news_comments (
      id TEXT PRIMARY KEY,
      newsletter_id TEXT NOT NULL REFERENCES insurance_company_newsletters(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      author_user_id TEXT NOT NULL REFERENCES users(id),
      author_type TEXT NOT NULL DEFAULT 'agent',
      author_name TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_news_comments_newsletter_created
    ON customer_news_comments (newsletter_id, created_at ASC)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurance_company_merge_logs (
      id SERIAL PRIMARY KEY,
      keep_id INTEGER NOT NULL,
      drop_id INTEGER NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      category TEXT,
      ga_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_insurance_company_merge_logs_created
    ON insurance_company_merge_logs (created_at DESC)
  `)

  await pool.query(`
    ALTER TABLE insurance_company_master
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ
  `)
  await pool.query(`
    ALTER TABLE insurance_company_master
    ADD COLUMN IF NOT EXISTS updated_by_username TEXT NOT NULL DEFAULT ''
  `)
  await pool.query(`
    UPDATE insurance_company_master
    SET updated_at = created_at
    WHERE updated_at IS NULL
  `)

  await pool.query(`
    ALTER TABLE insurance_company_master
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    UPDATE insurance_company_master m
    SET ga_id = g.id
    FROM ga_companies g
    WHERE g.code = 'YJASSET' AND m.ga_id IS NULL
  `)
  const nullM = await pool.query(`SELECT COUNT(*) AS c FROM insurance_company_master WHERE ga_id IS NULL`)
  if ((nullM.rows[0]?.c ?? 0) > 0) {
    throw new Error('[initDb] insurance_company_master.ga_id NULL')
  }
  await pool.query(`DROP INDEX IF EXISTS uq_insurance_company_master_category_name`)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_insurance_company_master_ga_category_name
    ON insurance_company_master (ga_id, category, name)
  `)
  await pool.query(`ALTER TABLE insurance_company_master ALTER COLUMN ga_id SET NOT NULL`)

  await pool.query(`
    ALTER TABLE insurance_company_master
    ADD COLUMN IF NOT EXISTS company_code VARCHAR(20)
  `)
  await pool.query(`
    UPDATE insurance_company_master
    SET company_code = 'INS' || LPAD(CAST(id AS text), 6, '0')
    WHERE company_code IS NULL OR BTRIM(company_code) = ''
  `)
  await pool.query(`DROP INDEX IF EXISTS uq_insurance_company_master_company_code`)
  await pool.query(`
    CREATE UNIQUE INDEX uq_insurance_company_master_company_code
    ON insurance_company_master (company_code)
  `)

  await pool.query(`
    ALTER TABLE insurance_company_update_log
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    UPDATE insurance_company_update_log l
    SET ga_id = m.ga_id
    FROM insurance_company_master m
    WHERE l.company_id = m.id AND l.ga_id IS NULL
  `)
  await pool.query(`
    UPDATE insurance_company_update_log l
    SET ga_id = g.id
    FROM ga_companies g
    WHERE g.code = 'YJASSET' AND l.ga_id IS NULL
  `)
  const nullLog = await pool.query(`SELECT COUNT(*) AS c FROM insurance_company_update_log WHERE ga_id IS NULL`)
  if ((nullLog.rows[0]?.c ?? 0) > 0) {
    throw new Error('[initDb] insurance_company_update_log.ga_id NULL')
  }
  await pool.query(`ALTER TABLE insurance_company_update_log ALTER COLUMN ga_id SET NOT NULL`)

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_insurance_general_request_company
    ON insurance_general_request(company_id)
  `)

  // 메리츠(화재)는 손해보험사: 잘못 LIFE로 들어간 행을 NON_LIFE로 정정 (중복 없을 때만)
  const meritzRes = await pool.query(`
    UPDATE insurance_company_master icm
    SET category = 'NON_LIFE'
    WHERE icm.category = 'LIFE'
      AND (
        icm.name = '메리츠화재'
        OR icm.name = '메리츠 화재'
        OR (icm.name LIKE '메리츠%' AND icm.name LIKE '%화재%')
        OR icm.name = '메리츠'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM insurance_company_master x
        WHERE x.category = 'NON_LIFE'
          AND TRIM(x.name) = TRIM(icm.name)
          AND x.id <> icm.id
          AND x.ga_id = icm.ga_id
      )
  `)
  if (meritzRes.rowCount > 0) {
    console.log('[initDb] 메리츠(화재) 분류 정정: LIFE → NON_LIFE', meritzRes.rowCount, '행')
  }

  const meritzNameCond = `
        l.name = '메리츠화재'
        OR l.name = '메리츠 화재'
        OR (l.name LIKE '메리츠%' AND l.name LIKE '%화재%')
        OR l.name = '메리츠'
  `

  await pool.query(`
    UPDATE insurance_company_contacts c
    SET company_id = n.id
    FROM insurance_company_master l
    INNER JOIN insurance_company_master n
      ON n.category = 'NON_LIFE'
      AND l.category = 'LIFE'
      AND TRIM(l.name) = TRIM(n.name)
      AND n.ga_id = l.ga_id
    WHERE c.company_id = l.id
      AND (${meritzNameCond})
  `)

  await pool.query(`
    DELETE FROM insurance_general_request g
    USING insurance_company_master l
    INNER JOIN insurance_company_master n
      ON n.category = 'NON_LIFE'
      AND l.category = 'LIFE'
      AND TRIM(l.name) = TRIM(n.name)
      AND n.ga_id = l.ga_id
    WHERE g.company_id = l.id
      AND (${meritzNameCond})
  `)

  const meritzDedup = await pool.query(`
    DELETE FROM insurance_company_master l
    USING insurance_company_master n
    WHERE l.category = 'LIFE'
      AND n.category = 'NON_LIFE'
      AND TRIM(l.name) = TRIM(n.name)
      AND l.ga_id = n.ga_id
      AND (${meritzNameCond})
    RETURNING l.id
  `)
  if (meritzDedup.rowCount > 0) {
    console.log('[initDb] 메리츠 LIFE 중복 마스터 제거:', meritzDedup.rowCount, '행')
  }

  await ensureInsuranceCompanyMasterCategoryNormalized(pool)

  await pool.query(`
    UPDATE insurance_company_master
    SET company_code = 'INS' || LPAD(CAST(id AS text), 6, '0')
    WHERE company_code IS NULL OR BTRIM(company_code) = ''
  `)
  const nullCompanyCode = await pool.query(`
    SELECT COUNT(*) AS c
    FROM insurance_company_master
    WHERE company_code IS NULL OR BTRIM(company_code) = ''
  `)
  if ((nullCompanyCode.rows[0]?.c ?? 0) > 0) {
    throw new Error('[initDb] insurance_company_master.company_code가 비어 있어 NOT NULL을 적용할 수 없습니다.')
  }
  await pool.query(`
    ALTER TABLE insurance_company_master
    ALTER COLUMN company_code SET NOT NULL
  `)

  const meritzIc = await pool.query(`
    UPDATE insurance_contacts
    SET category = 'NON_LIFE'
    WHERE category = 'LIFE'
      AND (
        TRIM(company_name) = '메리츠화재'
        OR TRIM(company_name) = '메리츠 화재'
        OR (TRIM(company_name) LIKE '메리츠%' AND TRIM(company_name) LIKE '%화재%')
        OR TRIM(company_name) = '메리츠'
      )
  `)
  if (meritzIc.rowCount > 0) {
    console.log('[initDb] 재보험 연락처 메리츠 분류 정정: LIFE → NON_LIFE', meritzIc.rowCount, '행')
  }

  const yjGaRes = await pool.query(`SELECT id FROM ga_companies WHERE code = 'YJASSET' LIMIT 1`)
  const yjGaId = yjGaRes.rows[0]?.id

  const directoryClient = await pool.connect()
  try {
    await directoryClient.query('BEGIN')
    await runCompanyDirectorySanitize(directoryClient, (msg, ...args) =>
      console.log('[initDb][company-directory]', msg, ...args),
      yjGaId,
    )
    if (yjGaId != null) {
      await directoryClient.query(`
        INSERT INTO insurance_company_master (ga_id,category,name,company_code,customer_center)
        SELECT $1::integer,'LIFE','AIA생명','AIA_' || $2::text,'1588-9898'
        WHERE NOT EXISTS (
          SELECT 1 FROM insurance_company_master
          WHERE ga_id=$1::integer AND category='LIFE'
            AND LOWER(REGEXP_REPLACE(name,'[[:space:]]','','g')) IN ('aia생명','aia','aia생명보험','에이아이에이생명','에이아이에이생명보험')
        )
        ON CONFLICT DO NOTHING
      `, [yjGaId, String(yjGaId)])
    }
    await touchContactLastUpdatedAt(directoryClient, yjGaId)
    await directoryClient.query('COMMIT')
  } catch (e) {
    await directoryClient.query('ROLLBACK')
    console.error('[initDb] 보험사 디렉터리 자동 정리 실패(서버는 계속 기동):', e)
  } finally {
    directoryClient.release()
  }

  const updatedAtColumnCheck = await pool.query(
    `
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'insurance_forms'
      AND column_name = 'updated_at'
    `,
  )

  if (updatedAtColumnCheck.rowCount === 0) {
    throw new Error('DB 점검 실패: insurance_forms.updated_at 컬럼이 없습니다.')
  }

  const indexCheck = await pool.query(
    `
    SELECT indexdef
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'insurance_forms'
      AND indexname = 'idx_forms_user_updated'
    `,
  )

  if (
    indexCheck.rowCount === 0 ||
    !String(indexCheck.rows[0].indexdef).includes('(user_id, updated_at DESC)')
  ) {
    throw new Error('DB 점검 실패: idx_forms_user_updated 인덱스가 올바르지 않습니다.')
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS consent_templates (
      id TEXT PRIMARY KEY,
      ga_id INTEGER NOT NULL,
      insurance_company_id TEXT NOT NULL,
      fax_number TEXT NOT NULL DEFAULT '',
      fields JSONB NOT NULL DEFAULT CAST('[]' AS jsonb),
      pdf_storage_key TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    WITH ranked AS (
      SELECT id,
        ROW_NUMBER() OVER (
          PARTITION BY ga_id, insurance_company_id
          ORDER BY created_at ASC, id ASC
        ) AS rn
      FROM consent_templates
    )
    DELETE FROM consent_templates c
    USING ranked r
    WHERE c.id = r.id AND r.rn > 1
  `)

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_consent_templates_ga_insurer
    ON consent_templates(ga_id, insurance_company_id)
  `)

  await pool.query(`
    ALTER TABLE consent_templates
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `)

  const yjConsentGa = await pool.query(`SELECT id FROM ga_companies WHERE code = 'YJASSET' LIMIT 1`)
  const yjConsentGaId = yjConsentGa.rows[0]?.id
  if (yjConsentGaId != null) {
    await pool.query(
      `
      DELETE FROM consent_templates a
      USING consent_templates b
      WHERE a.ga_id IS DISTINCT FROM $1
        AND b.ga_id = $1
        AND a.insurance_company_id = b.insurance_company_id
      `,
      [yjConsentGaId],
    )
    await pool.query(`UPDATE consent_templates SET ga_id = $1 WHERE ga_id IS DISTINCT FROM $1`, [
      yjConsentGaId,
    ])
    await pool.query(`
      DELETE FROM consent_templates a
      USING consent_templates b
      WHERE a.ga_id = b.ga_id
        AND a.insurance_company_id = b.insurance_company_id
        AND CAST(a.id AS text) > CAST(b.id AS text)
    `)
  }
  await pool.query(`ALTER TABLE consent_templates DROP CONSTRAINT IF EXISTS fk_consent_templates_ga`)
  await pool.query(`
    ALTER TABLE consent_templates
    ADD CONSTRAINT fk_consent_templates_ga FOREIGN KEY (ga_id) REFERENCES ga_companies(id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurer_managers (
      id TEXT PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      insurer_type TEXT NOT NULL,
      insurer_name TEXT NOT NULL,
      username VARCHAR(50) NOT NULL,
      password_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      is_deleted BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`ALTER TABLE insurer_managers DROP CONSTRAINT IF EXISTS insurer_managers_insurer_type_check`)
  await pool.query(`
    ALTER TABLE insurer_managers
    ADD CONSTRAINT insurer_managers_insurer_type_check
    CHECK (insurer_type IN ('LIFE', 'NON_LIFE'))
  `)
  await pool.query(`ALTER TABLE insurer_managers DROP CONSTRAINT IF EXISTS insurer_managers_status_check`)
  await pool.query(`
    ALTER TABLE insurer_managers
    ADD CONSTRAINT insurer_managers_status_check
    CHECK (status IN ('ACTIVE', 'BLOCKED'))
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_insurer_managers_username_active
    ON insurer_managers (username)
    WHERE is_deleted = false
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_insurer_managers_ga_insurer_active
    ON insurer_managers (ga_id, insurer_name)
    WHERE is_deleted = false
  `)

  await pool.query(`
    ALTER TABLE insurer_managers
    ADD COLUMN IF NOT EXISTS password_plaintext TEXT
  `)

  await pool.query(`
    UPDATE insurer_managers
    SET password_plaintext = NULL
    WHERE password_plaintext IS NOT NULL
      AND password_hash IS NOT NULL
      AND TRIM(password_hash) <> ''
  `)

  await pool.query(`
    ALTER TABLE insurer_managers
    ADD COLUMN IF NOT EXISTS company_id INTEGER REFERENCES insurance_company_master(id)
  `)
  await pool.query(`
    UPDATE insurer_managers im
    SET company_id = m.id
    FROM insurance_company_master m
    WHERE im.company_id IS NULL
      AND im.ga_id = m.ga_id
      AND TRIM(im.insurer_name) = TRIM(m.name)
  `)
  await pool.query(`DROP INDEX IF EXISTS uq_insurer_managers_ga_insurer_active`)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_insurer_managers_ga_company_active
    ON insurer_managers (ga_id, company_id)
    WHERE is_deleted = false AND company_id IS NOT NULL
  `)
  await pool.query(`
    ALTER TABLE insurer_managers
    ALTER COLUMN company_id DROP NOT NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loss_adjusters (
      id TEXT PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      company_id INTEGER REFERENCES insurance_company_master(id),
      company_name TEXT NOT NULL DEFAULT '',
      adjuster_type TEXT NOT NULL DEFAULT 'NON_LIFE',
      adjuster_name TEXT NOT NULL DEFAULT '',
      username VARCHAR(50) NOT NULL,
      password_hash TEXT NOT NULL,
      password_plaintext TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      is_deleted BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    UPDATE loss_adjusters
    SET password_plaintext = NULL
    WHERE password_plaintext IS NOT NULL
      AND password_hash IS NOT NULL
      AND TRIM(password_hash) <> ''
  `)
  await pool.query(`
    ALTER TABLE loss_adjusters
    ADD COLUMN IF NOT EXISTS company_name TEXT NOT NULL DEFAULT ''
  `)
  await pool.query(`
    ALTER TABLE loss_adjusters
    ALTER COLUMN adjuster_type SET DEFAULT 'NON_LIFE'
  `)
  await pool.query(`
    ALTER TABLE loss_adjusters
    ALTER COLUMN adjuster_name SET DEFAULT ''
  `)
  await pool.query(`
    UPDATE loss_adjusters
    SET company_name = TRIM(adjuster_name)
    WHERE TRIM(COALESCE(company_name, '')) = ''
      AND TRIM(COALESCE(adjuster_name, '')) <> ''
  `)
  await pool.query(`ALTER TABLE loss_adjusters DROP CONSTRAINT IF EXISTS loss_adjusters_adjuster_type_check`)
  await pool.query(`
    ALTER TABLE loss_adjusters
    ADD CONSTRAINT loss_adjusters_adjuster_type_check
    CHECK (adjuster_type IN ('LIFE', 'NON_LIFE'))
  `)
  await pool.query(`ALTER TABLE loss_adjusters DROP CONSTRAINT IF EXISTS loss_adjusters_status_check`)
  await pool.query(`
    ALTER TABLE loss_adjusters
    ADD CONSTRAINT loss_adjusters_status_check
    CHECK (status IN ('ACTIVE', 'BLOCKED'))
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_loss_adjusters_username_active
    ON loss_adjusters (username)
    WHERE is_deleted = false
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_loss_adjusters_ga_company_active
    ON loss_adjusters (ga_id, company_id)
    WHERE is_deleted = false AND company_id IS NOT NULL
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_loss_adjuster_unique
    ON loss_adjusters (ga_id, company_id, username)
    WHERE is_deleted = false
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS insurer_manager_recovery_logs (
      id SERIAL PRIMARY KEY,
      manager_id TEXT,
      old_company_id INTEGER,
      new_company_id INTEGER,
      recovery_type TEXT NOT NULL,
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id BIGSERIAL PRIMARY KEY,
      actor_user_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      ga_id INTEGER,
      company_id INTEGER,
      meta JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await ensureInsurerManagerCompanyFkOnDeleteSetNull(pool)
  await ensureLossAdjusterCompanyFkOnDeleteSetNull(pool)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_insurer_manager_unique
    ON insurer_managers (ga_id, company_id, username)
    WHERE is_deleted = false
  `)

  await maybeDebugResetAllUsers()
  await ensureBootstrapAdminUser()
  await seedCrmPlatformUserMemberships(pool)
  await seedConsentTemplatesIfNeeded()

  await pool.query(`
    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      name TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_teams_ga ON teams(ga_id)
  `)
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS team_id TEXT REFERENCES teams(id) ON DELETE SET NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_users_team ON users(team_id) WHERE team_id IS NOT NULL
  `)
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS invited_by_user_id TEXT
  `)
  await pool.query(`
    UPDATE users SET invited_by_user_id = id WHERE invited_by_user_id IS NULL
  `)
  await pool.query(`
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_invited_by_user_id_fkey
  `)
  await pool.query(`
    ALTER TABLE users
    ADD CONSTRAINT users_invited_by_user_id_fkey
    FOREIGN KEY (invited_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
  `)
  await pool.query(`
    ALTER TABLE users ALTER COLUMN invited_by_user_id SET NOT NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_users_invited_by ON users(invited_by_user_id)
  `)
  await pool.query(`
    ALTER TABLE teams
    ADD COLUMN IF NOT EXISTS owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_teams_owner ON teams(owner_user_id) WHERE owner_user_id IS NOT NULL
  `)
  await pool.query(`
    UPDATE teams t
    SET owner_user_id = u.id
    FROM (
      SELECT DISTINCT ON (team_id) team_id, id
      FROM users
      WHERE team_id IS NOT NULL AND is_deleted = false
      ORDER BY team_id, display_name ASC NULLS LAST, username ASC
    ) u
    WHERE t.id = u.team_id AND (t.owner_user_id IS NULL OR t.owner_user_id = '')
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS team_posts (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      author_user_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      is_notice BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    ALTER TABLE team_posts
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    UPDATE team_posts p
    SET ga_id = t.ga_id
    FROM teams t
    WHERE p.team_id = t.id AND p.ga_id IS NULL
  `)
  await pool.query(`
    ALTER TABLE team_posts ALTER COLUMN ga_id SET NOT NULL
  `)
  await pool.query(`
    ALTER TABLE team_posts
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ
  `)
  await pool.query(`
    UPDATE team_posts SET updated_at = created_at WHERE updated_at IS NULL
  `)
  await pool.query(`
    ALTER TABLE team_posts ALTER COLUMN updated_at SET DEFAULT NOW()
  `)
  try {
    await pool.query(`
      ALTER TABLE team_posts ALTER COLUMN updated_at SET NOT NULL
    `)
  } catch (e) {
    console.error(
      '[initDb] team_posts.updated_at NOT NULL 설정 실패 — team_posts 수동 점검 후 패치 API가 동작하지 않을 수 있음:',
      e instanceof Error ? e.message : e,
    )
  }
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_team_posts_team_notice_created
    ON team_posts(team_id, is_notice DESC, created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_team_posts_ga_team
    ON team_posts(ga_id, team_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_team_posts_ga_team_created_at
    ON team_posts (ga_id, team_id, created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_team_posts_ga_team_notice_created
    ON team_posts (ga_id, team_id, is_notice DESC, created_at DESC)
  `)
  /*
   * TODO(스키마 강화): team_posts(team_id, ga_id) → teams(id, ga_id) 복합 FK 는
   * teams 에 UNIQUE (id, ga_id) 선행 후 가능. 현재는 앱 레벨에서 team·ga 정합성 검증.
   *
   * TODO(멀티테넌트): team_post_attachments 에 ga_id 비정규화 시 INSERT/UPDATE 도 동일 GA로 검증.
   * 지금은 모든 첨부 조회를 team_posts 와 조인해 p.ga_id 로 제한한다.
   */
  await pool.query(`
    CREATE TABLE IF NOT EXISTS team_post_attachments (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES team_posts(id) ON DELETE CASCADE,
      file_url TEXT NOT NULL,
      file_name TEXT NOT NULL
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_team_post_attachments_post
    ON team_post_attachments(post_id)
  `)

  await pool.query(`
    ALTER TABLE team_posts
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT false
  `)
  await pool.query(`
    UPDATE team_posts SET is_deleted = false WHERE is_deleted IS NULL
  `)
  try {
    await pool.query(`
      ALTER TABLE team_posts ALTER COLUMN is_deleted SET NOT NULL
    `)
    await pool.query(`
      ALTER TABLE team_posts ALTER COLUMN is_deleted SET DEFAULT false
    `)
  } catch (e) {
    console.error('[initDb] team_posts.is_deleted NOT NULL 설정 실패:', e instanceof Error ? e.message : e)
  }
  await pool.query(`
    ALTER TABLE team_posts
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS team_post_comments (
      id BIGSERIAL PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES team_posts(id) ON DELETE CASCADE,
      team_id TEXT NOT NULL,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      author_user_id TEXT NOT NULL REFERENCES users(id),
      content TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ,
      is_deleted BOOLEAN NOT NULL DEFAULT false,
      deleted_at TIMESTAMPTZ
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_team_post_comments_post_ga_team_created
    ON team_post_comments (post_id, ga_id, team_id, created_at DESC)
  `)
  await pool.query(`
    ALTER TABLE team_post_comments
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT false
  `)
  await pool.query(`
    UPDATE team_post_comments SET is_deleted = false WHERE is_deleted IS NULL
  `)
  try {
    await pool.query(`
      ALTER TABLE team_post_comments ALTER COLUMN is_deleted SET NOT NULL
    `)
    await pool.query(`
      ALTER TABLE team_post_comments ALTER COLUMN is_deleted SET DEFAULT false
    `)
  } catch (e) {
    console.error('[initDb] team_post_comments.is_deleted NOT NULL 설정 실패:', e instanceof Error ? e.message : e)
  }
  await pool.query(`
    ALTER TABLE team_post_comments
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      team_id TEXT,
      type TEXT NOT NULL DEFAULT '',
      reference_id TEXT,
      message TEXT NOT NULL DEFAULT '',
      is_read BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_notifications_user_ga_read_created
    ON notifications (user_id, ga_id, is_read, created_at DESC)
  `)
  await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS customer_id INTEGER NULL`)
  await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS customer_name TEXT NULL`)
  await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_date DATE NULL`)
  await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS claim_request_id BIGINT NULL`)
  await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS special_date_id BIGINT NULL`)
  await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_dismissed BOOLEAN NOT NULL DEFAULT false`)
  await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ NULL`)
  await pool.query(`
    UPDATE notifications
    SET confirmed_at = created_at
    WHERE is_dismissed = true
      AND confirmed_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_notifications_user_ga_active_created
    ON notifications (user_id, ga_id, is_dismissed, created_at DESC)
  `)
  await pool.query(buildNotificationStartupCleanupSql())
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS notifications_unique_customer_target
    ON notifications (user_id, ga_id, type, customer_id, target_date)
    WHERE type IN ('car_expiry', 'insurance_age_date')
      AND customer_id IS NOT NULL
      AND target_date IS NOT NULL
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS notifications_unique_claim_request
    ON notifications (user_id, ga_id, type, claim_request_id)
    WHERE type = 'claim_request_received'
      AND claim_request_id IS NOT NULL
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS notifications_unique_customer_created
    ON notifications (user_id, ga_id, type, customer_id)
    WHERE type = 'customer_created'
      AND customer_id IS NOT NULL
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS notifications_unique_newsletter_published
    ON notifications (user_id, ga_id, type, reference_id)
    WHERE type = 'newsletter_published'
      AND reference_id IS NOT NULL
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS notifications_unique_special_date
    ON notifications (user_id, ga_id, type, special_date_id, target_date)
    WHERE type = 'special_date'
      AND special_date_id IS NOT NULL
      AND target_date IS NOT NULL
  `)
  await pool.query(`
    UPDATE notifications
    SET is_dismissed = true,
        is_read = true,
        confirmed_at = COALESCE(confirmed_at, NOW())
    WHERE type = 'insurance_age_date'
      AND is_dismissed = false
      AND (
        target_date IS NULL
        OR target_date < (NOW() AT TIME ZONE 'Asia/Seoul')::date
        OR target_date > ((NOW() AT TIME ZONE 'Asia/Seoul')::date + 30)
      )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS notification_settings (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      customer_claim_message BOOLEAN NOT NULL DEFAULT true,
      new_customer_registered BOOLEAN NOT NULL DEFAULT true,
      insurer_news_uploaded BOOLEAN NOT NULL DEFAULT true,
      car_renewal_one_month BOOLEAN NOT NULL DEFAULT true,
      insurer_contact_updated BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, ga_id)
    )
  `)
  await pool.query(`
    ALTER TABLE notification_settings
    ADD COLUMN IF NOT EXISTS modal_suppressed_until TIMESTAMPTZ NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_notification_settings (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      insurance_age_enabled BOOLEAN NOT NULL DEFAULT true,
      insurance_age_days_before INTEGER NOT NULL DEFAULT 30,
      car_expiry_enabled BOOLEAN NOT NULL DEFAULT true,
      car_expiry_days_before INTEGER NOT NULL DEFAULT 30,
      special_date_enabled BOOLEAN NOT NULL DEFAULT true,
      special_date_days_before INTEGER NOT NULL DEFAULT 30,
      claim_request_enabled BOOLEAN NOT NULL DEFAULT true,
      app_push_enabled BOOLEAN NOT NULL DEFAULT true,
      new_customer_enabled BOOLEAN NOT NULL DEFAULT true,
      customer_app_file_enabled BOOLEAN NOT NULL DEFAULT true,
      work_alert_enabled BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (ga_id, user_id)
    )
  `)
  await pool.query(`ALTER TABLE user_notification_settings ADD COLUMN IF NOT EXISTS app_push_enabled BOOLEAN NOT NULL DEFAULT true`)
  await pool.query(`ALTER TABLE user_notification_settings ADD COLUMN IF NOT EXISTS new_customer_enabled BOOLEAN NOT NULL DEFAULT true`)
  await pool.query(`ALTER TABLE user_notification_settings ADD COLUMN IF NOT EXISTS customer_app_file_enabled BOOLEAN NOT NULL DEFAULT true`)
  await pool.query(`ALTER TABLE user_notification_settings ADD COLUMN IF NOT EXISTS work_alert_enabled BOOLEAN NOT NULL DEFAULT true`)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS alimtalk_send_logs (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER,
      user_id TEXT,
      customer_id INTEGER,
      template_key TEXT NOT NULL,
      tpl_code TEXT,
      receiver_masked TEXT,
      status TEXT NOT NULL,
      provider TEXT,
      provider_message_id TEXT,
      provider_code INTEGER,
      provider_message TEXT,
      dry_run BOOLEAN NOT NULL DEFAULT TRUE,
      request_context JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_alimtalk_send_logs_customer_created
    ON alimtalk_send_logs (customer_id, created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_alimtalk_send_logs_user_created
    ON alimtalk_send_logs (user_id, created_at DESC)
  `)
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'user_notification_settings_days_check'
      ) THEN
        ALTER TABLE user_notification_settings
        ADD CONSTRAINT user_notification_settings_days_check
        CHECK (
          insurance_age_days_before BETWEEN 0 AND 365
          AND car_expiry_days_before BETWEEN 0 AND 365
          AND special_date_days_before BETWEEN 0 AND 365
        );
      END IF;
    END $$
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_user_notification_settings_user_ga
    ON user_notification_settings (user_id, ga_id)
  `)

  // CRM 사용자 Android FCM device tokens (고객앱 customer_app_push_tokens 와 분리)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_push_devices (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NULL REFERENCES ga_companies(id),
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform TEXT NOT NULL DEFAULT 'ANDROID',
      device_token TEXT NOT NULL,
      app_package TEXT NOT NULL DEFAULT 'com.onefc.app',
      installation_id TEXT NOT NULL,
      app_version TEXT NULL,
      is_active BOOLEAN NOT NULL DEFAULT true,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      revoked_at TIMESTAMPTZ NULL
    )
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_user_push_devices_device_token
    ON user_push_devices (device_token)
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_user_push_devices_user_installation
    ON user_push_devices (user_id, installation_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_user_push_devices_user_active
    ON user_push_devices (user_id, is_active)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS notification_push_outbox (
      id BIGSERIAL PRIMARY KEY,
      notification_id BIGINT NULL REFERENCES notifications(id) ON DELETE SET NULL,
      recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      dedupe_key TEXT NOT NULL,
      payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'PENDING',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      sent_at TIMESTAMPTZ NULL,
      last_error TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    ALTER TABLE notification_push_outbox
    ADD COLUMN IF NOT EXISTS ga_id INTEGER NULL REFERENCES ga_companies(id)
  `)
  await pool.query(`
    UPDATE notification_push_outbox o
    SET ga_id = u.ga_id
    FROM users u
    WHERE o.ga_id IS NULL
      AND o.recipient_user_id = u.id
      AND u.ga_id IS NOT NULL
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_push_outbox_dedupe_recipient
    ON notification_push_outbox (dedupe_key, recipient_user_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_notification_push_outbox_pending
    ON notification_push_outbox (status, next_attempt_at)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_notification_push_outbox_ga_pending
    ON notification_push_outbox (ga_id, status, next_attempt_at)
  `)

  // 고객앱 청구 접수 → 담당자 카카오 알림톡 outbox (동기 청구 API와 분리)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS claim_alimtalk_outbox (
      id BIGSERIAL PRIMARY KEY,
      event_type TEXT NOT NULL DEFAULT 'CUSTOMER_CLAIM_SUBMITTED',
      channel TEXT NOT NULL DEFAULT 'KAKAO_ALIMTALK',
      recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NULL,
      claim_request_id BIGINT NOT NULL,
      customer_id INTEGER NULL,
      template_code TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      submitted_at_label TEXT NOT NULL,
      receiver_digits TEXT NOT NULL,
      receiver_masked TEXT NOT NULL,
      dedupe_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      sent_at TIMESTAMPTZ NULL,
      provider_code INTEGER NULL,
      provider_message_id TEXT NULL,
      last_error TEXT NULL,
      permanent_failure BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_claim_alimtalk_outbox_dedupe_recipient
    ON claim_alimtalk_outbox (dedupe_key, recipient_user_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_claim_alimtalk_outbox_pending
    ON claim_alimtalk_outbox (status, next_attempt_at)
    WHERE permanent_failure = false
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_claim_alimtalk_outbox_ga_pending
    ON claim_alimtalk_outbox (ga_id, status, next_attempt_at)
    WHERE permanent_failure = false
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_registration_alimtalk_outbox (
      id BIGSERIAL PRIMARY KEY,
      event_type TEXT NOT NULL DEFAULT 'PUBLIC_CUSTOMER_REGISTRATION_COMPLETED',
      channel TEXT NOT NULL DEFAULT 'KAKAO_ALIMTALK',
      recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NULL,
      customer_id INTEGER NOT NULL,
      template_code TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      registered_at_label TEXT NOT NULL,
      customer_check_url TEXT NOT NULL,
      receiver_digits TEXT NOT NULL,
      receiver_masked TEXT NOT NULL,
      dedupe_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      sent_at TIMESTAMPTZ NULL,
      provider_code INTEGER NULL,
      provider_message_id TEXT NULL,
      last_error TEXT NULL,
      permanent_failure BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_registration_alimtalk_outbox_dedupe_recipient
    ON customer_registration_alimtalk_outbox (dedupe_key, recipient_user_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_registration_alimtalk_outbox_pending
    ON customer_registration_alimtalk_outbox (status, next_attempt_at)
    WHERE permanent_failure = false
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_registration_alimtalk_outbox_ga_pending
    ON customer_registration_alimtalk_outbox (ga_id, status, next_attempt_at)
    WHERE permanent_failure = false
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_notices (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      content_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      plain_text TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      show_as_popup BOOLEAN NOT NULL DEFAULT FALSE,
      popup_priority INTEGER NOT NULL DEFAULT 0,
      starts_at TIMESTAMPTZ,
      ends_at TIMESTAMPTZ,
      created_by TEXT,
      updated_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_admin_notices_popup_active
    ON admin_notices (status, show_as_popup, popup_priority DESC, updated_at DESC)
  `)
  await pool.query(`
    ALTER TABLE admin_notices
    ADD COLUMN IF NOT EXISTS content_html TEXT NOT NULL DEFAULT ''
  `)
  await pool.query(`
    ALTER TABLE admin_notices
    ADD COLUMN IF NOT EXISTS audience_scope TEXT NOT NULL DEFAULT 'GLOBAL'
  `)
  await pool.query(`
    ALTER TABLE admin_notices
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    UPDATE admin_notices
    SET audience_scope = 'GLOBAL', ga_id = NULL
    WHERE audience_scope IS NULL OR TRIM(audience_scope) = ''
  `)
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'admin_notices_audience_scope_check'
      ) THEN
        ALTER TABLE admin_notices
          ADD CONSTRAINT admin_notices_audience_scope_check
          CHECK (audience_scope IN ('GLOBAL', 'GA'));
      END IF;
    END $$;
  `)
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'admin_notices_ga_scope_check'
      ) THEN
        ALTER TABLE admin_notices
          ADD CONSTRAINT admin_notices_ga_scope_check
          CHECK (
            (audience_scope = 'GLOBAL' AND ga_id IS NULL)
            OR (audience_scope = 'GA' AND ga_id IS NOT NULL)
          );
      END IF;
    END $$;
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_admin_notices_ga_scope
    ON admin_notices (ga_id, status, updated_at DESC)
    WHERE audience_scope = 'GA'
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_notice_dismissals (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      notice_id BIGINT NOT NULL REFERENCES admin_notices(id) ON DELETE CASCADE,
      dismissed_until TIMESTAMPTZ,
      dismissed_forever BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, notice_id)
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_insurer_accounts (
      id BIGSERIAL PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER REFERENCES ga_companies(id),
      category TEXT NOT NULL,
      company_name TEXT NOT NULL,
      login_id TEXT,
      login_password_encrypted TEXT,
      memo TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_custom BOOLEAN NOT NULL DEFAULT FALSE,
      is_archived BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    ALTER TABLE user_insurer_accounts
    ADD COLUMN IF NOT EXISTS login_password_encrypted TEXT
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_user_insurer_accounts_owner_active
    ON user_insurer_accounts (owner_user_id, is_archived, category, sort_order)
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_user_insurer_accounts_owner_default_company
    ON user_insurer_accounts (owner_user_id, category, company_name)
    WHERE is_archived = false AND is_custom = false
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_insurer_account_share_tokens (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_user_insurer_account_share_tokens_owner_active
    ON user_insurer_account_share_tokens (ga_id, owner_user_id, revoked_at, created_at DESC)
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_user_insurer_account_share_tokens_active_owner
    ON user_insurer_account_share_tokens (ga_id, owner_user_id)
    WHERE revoked_at IS NULL
  `)

  // 계정관리 "스태프 공유" ON/OFF 상태. 기존 공유 URL 토큰과는 별개 기능이다.
  // 행이 없으면 OFF(기본값). ON 인 사용자만 같은 GA 스태프의 공유 목록에 노출된다.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_insurer_account_share_prefs (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_user_insurer_account_share_prefs_owner
    ON user_insurer_account_share_prefs (ga_id, owner_user_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_user_insurer_account_share_prefs_enabled
    ON user_insurer_account_share_prefs (ga_id, is_enabled)
    WHERE is_enabled = true
  `)

  // GA 스태프용 "공유 계정관리 목록" 공개 URL 토큰. USER별 공유 URL 토큰과 별도 테이블.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_insurer_account_shared_list_links (
      id BIGSERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE,
      created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      regenerated_from_id BIGINT REFERENCES user_insurer_account_shared_list_links(id) ON DELETE SET NULL,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_user_insurer_account_shared_list_links_ga_active
    ON user_insurer_account_shared_list_links (ga_id, revoked_at, created_at DESC)
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_user_insurer_account_shared_list_links_active_ga
    ON user_insurer_account_shared_list_links (ga_id)
    WHERE revoked_at IS NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_consultations (
      id SERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      body TEXT NOT NULL DEFAULT '',
      consultation_date DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    ALTER TABLE customer_consultations
    ADD COLUMN IF NOT EXISTS consultation_date DATE
  `)
  await pool.query(`
    UPDATE customer_consultations
    SET consultation_date = CASE
      WHEN body ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN TO_DATE(SUBSTRING(body FROM 1 FOR 10), 'YYYY-MM-DD')
      ELSE (created_at AT TIME ZONE 'UTC')::DATE
    END
    WHERE consultation_date IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_consultations_customer_created
    ON customer_consultations(customer_id, created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_consultations_customer_consultation_date
    ON customer_consultations(customer_id, consultation_date DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_consultations_user
    ON customer_consultations(user_id)
  `)
  await pool.query(`
    ALTER TABLE customer_consultations
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `)
  await pool.query(`
    ALTER TABLE customer_consultations
    ADD COLUMN IF NOT EXISTS contact_result TEXT
  `)
  await pool.query(`
    ALTER TABLE customer_consultations
    ADD COLUMN IF NOT EXISTS follow_up_status TEXT
  `)
  await pool.query(`
    ALTER TABLE customer_consultations
    ADD COLUMN IF NOT EXISTS next_contact_date DATE
  `)
  await pool.query(`
    ALTER TABLE customer_consultations
    ADD COLUMN IF NOT EXISTS follow_up_note TEXT
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_consultations_next_contact_date
    ON customer_consultations(next_contact_date)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_consultations_follow_up_status
    ON customer_consultations(follow_up_status)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_consultations_customer_next_contact
    ON customer_consultations(customer_id, next_contact_date)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS todos (
      id BIGSERIAL PRIMARY KEY,
      tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      assignee_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      title VARCHAR(500) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      due_date DATE,
      due_time TIME,
      status TEXT NOT NULL DEFAULT 'pending',
      priority TEXT NOT NULL DEFAULT 'normal',
      source_type TEXT NOT NULL DEFAULT 'manual',
      source_id TEXT,
      related_entity_type TEXT,
      related_entity_id TEXT,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      canceled_at TIMESTAMPTZ,
      CONSTRAINT todos_status_chk CHECK (status IN ('pending', 'completed', 'canceled')),
      CONSTRAINT todos_priority_chk CHECK (priority IN ('low', 'normal', 'high')),
      CONSTRAINT todos_source_type_chk CHECK (
        source_type IN (
          'manual',
          'customer_memo',
          'consultation_note',
          'pdf_document',
          'e_document',
          'system'
        )
      )
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_todos_ga_owner_status_due
    ON todos (ga_id, owner_user_id, status, due_date)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_todos_ga_assignee_status_due
    ON todos (ga_id, assignee_user_id, status, due_date)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_todos_ga_updated
    ON todos (ga_id, updated_at DESC)
  `)
  // 주간 할 일(직접 지정) 키: 그 주 월요일. additive·nullable·default 없음 → 기존 행 변화 없음.
  await pool.query(`ALTER TABLE todos ADD COLUMN IF NOT EXISTS weekly_focus_week_start DATE`)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_todos_ga_weekly_focus
    ON todos (ga_id, weekly_focus_week_start)
    WHERE weekly_focus_week_start IS NOT NULL
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ta_call_settings (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      daily_target_count INTEGER NOT NULL DEFAULT 10,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT ta_call_settings_user_unique UNIQUE (user_id),
      CONSTRAINT ta_call_settings_target_chk CHECK (
        daily_target_count >= 1 AND daily_target_count <= 50
      )
    )
  `)

  await pool.query(`
    ALTER TABLE ta_call_settings
    ADD COLUMN IF NOT EXISTS target_gender TEXT NOT NULL DEFAULT 'all'
  `)
  await pool.query(`
    ALTER TABLE ta_call_settings
    ADD COLUMN IF NOT EXISTS target_sangnyeong_days INTEGER
  `)
  await pool.query(`
    ALTER TABLE ta_call_settings
    ADD COLUMN IF NOT EXISTS target_insurance_age_min INTEGER
  `)
  await pool.query(`
    ALTER TABLE ta_call_settings
    ADD COLUMN IF NOT EXISTS target_insurance_age_max INTEGER
  `)
  await pool.query(`
    ALTER TABLE ta_call_settings
    ADD COLUMN IF NOT EXISTS exclude_minors BOOLEAN NOT NULL DEFAULT TRUE
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ta_call_assignments (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      assignment_date DATE NOT NULL,
      rotation_round INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'not_called',
      customer_name_snapshot TEXT NOT NULL DEFAULT '',
      customer_phone_snapshot TEXT NOT NULL DEFAULT '',
      customer_birth_date_snapshot DATE,
      customer_gender_snapshot TEXT NOT NULL DEFAULT '',
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT ta_call_assignments_status_chk CHECK (
        status IN ('not_called', 'completed', 'no_answer')
      ),
      CONSTRAINT ta_call_assignments_user_date_customer_unique UNIQUE (
        user_id, assignment_date, customer_id
      )
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ta_call_assignments_user_date
    ON ta_call_assignments (user_id, assignment_date)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ta_call_assignments_user_round
    ON ta_call_assignments (user_id, rotation_round)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ta_call_assignments_user_round_customer
    ON ta_call_assignments (user_id, rotation_round, customer_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ta_call_assignments_customer
    ON ta_call_assignments (customer_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_files (
      id BIGSERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      content TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL,
      object_key TEXT,
      file_url TEXT NOT NULL,
      file_size BIGINT,
      mime_type TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ,
      deleted_at TIMESTAMPTZ
    )
  `)
  await pool.query(
    `ALTER TABLE customer_files ADD COLUMN IF NOT EXISTS content TEXT NOT NULL DEFAULT ''`,
  )
  await pool.query(`ALTER TABLE customer_files ADD COLUMN IF NOT EXISTS object_key TEXT`)
  await pool.query(
    `ALTER TABLE customer_files ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ`,
  )
  await pool.query(
    `ALTER TABLE customer_files ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
  )
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_files_customer_created
    ON customer_files (customer_id, created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_files_user
    ON customer_files (user_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_files_customer_ga_active
    ON customer_files (customer_id, ga_id)
    WHERE deleted_at IS NULL
  `)
  /** 고객 소속 GA·담당자와 customer_files 정렬 (기존 NULL/불일치 보정) — customers.ga_id는 INTEGER FK 유지 */
  await pool.query(`
    UPDATE customer_files f
    SET ga_id = c.ga_id,
        user_id = c.user_id
    FROM customers c
    WHERE f.customer_id = c.id
      AND (
        f.ga_id IS NULL
        OR f.user_id IS NULL
        OR f.ga_id IS DISTINCT FROM c.ga_id
        OR f.user_id IS DISTINCT FROM c.user_id
      )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS folders (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER REFERENCES ga_companies(id),
      name VARCHAR(12) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT chk_folders_name_len CHECK (char_length(trim(name)) BETWEEN 1 AND 12)
    )
  `)
  await pool.query(`
    ALTER TABLE folders
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    UPDATE folders f
    SET ga_id = u.ga_id
    FROM users u
    WHERE f.user_id = u.id
      AND f.ga_id IS NULL
      AND u.ga_id IS NOT NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_folders_user_ga_created
    ON folders (user_id, ga_id, created_at DESC)
  `)

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS storage_limit BIGINT NOT NULL DEFAULT 1073741824
  `)
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS storage_used BIGINT NOT NULL DEFAULT 0
  `)
  await pool.query(`
    ALTER TABLE teams
    ADD COLUMN IF NOT EXISTS storage_limit BIGINT NOT NULL DEFAULT 1073741824
  `)
  await pool.query(`
    ALTER TABLE teams
    ADD COLUMN IF NOT EXISTS storage_used BIGINT NOT NULL DEFAULT 0
  `)
  await pool.query(`
    ALTER TABLE teams
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true
  `)
  await pool.query(`
    ALTER TABLE folders
    ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_folders_user_ga_customer_created
    ON folders (user_id, ga_id, customer_id, created_at DESC)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS files (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
      folder_id BIGINT REFERENCES folders(id) ON DELETE SET NULL,
      original_name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_size BIGINT,
      mime_type TEXT,
      is_confirmed BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    ALTER TABLE files
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_files_user_created
    ON files (user_id, created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_files_customer_created
    ON files (customer_id, created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_files_user_folder_created
    ON files (user_id, folder_id, created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_files_user_confirmed_created
    ON files (user_id, created_at DESC)
    WHERE is_confirmed = true
  `)

  /** folders: 레거시 uq_folders_user_name 미사용.�합 후 partial unique 인����다. */
  await pool.query(`DROP INDEX IF EXISTS uq_folders_user_name`)
  await pool.query(`DROP INDEX IF EXISTS uq_folders_user_ga_personal_name`)
  await pool.query(`DROP INDEX IF EXISTS uq_folders_user_ga_customer_name`)
  await pool.query(`
    UPDATE files f
    SET folder_id = m.keep_id
    FROM folders fo
    INNER JOIN (
      SELECT user_id, ga_id, lower(btrim(name)) AS norm, MIN(id) AS keep_id
      FROM folders
      WHERE customer_id IS NULL
      GROUP BY user_id, ga_id, lower(btrim(name))
      HAVING COUNT(*) > 1
    ) m ON fo.user_id = m.user_id
      AND fo.ga_id IS NOT DISTINCT FROM m.ga_id
      AND lower(btrim(fo.name)) = m.norm
      AND fo.customer_id IS NULL
    WHERE f.folder_id = fo.id
      AND fo.id <> m.keep_id
  `)
  await pool.query(`
    UPDATE files f
    SET folder_id = m.keep_id
    FROM folders fo
    INNER JOIN (
      SELECT user_id, ga_id, customer_id, lower(btrim(name)) AS norm, MIN(id) AS keep_id
      FROM folders
      WHERE customer_id IS NOT NULL
      GROUP BY user_id, ga_id, customer_id, lower(btrim(name))
      HAVING COUNT(*) > 1
    ) m ON fo.user_id = m.user_id
      AND fo.ga_id IS NOT DISTINCT FROM m.ga_id
      AND fo.customer_id IS NOT DISTINCT FROM m.customer_id
      AND lower(btrim(fo.name)) = m.norm
    WHERE f.folder_id = fo.id
      AND fo.id <> m.keep_id
  `)
  await pool.query(`
    DELETE FROM folders fo
    WHERE fo.customer_id IS NULL
      AND fo.id NOT IN (
        SELECT MIN(id)
        FROM folders f2
        WHERE f2.customer_id IS NULL
        GROUP BY f2.user_id, f2.ga_id, lower(btrim(f2.name))
      )
  `)
  await pool.query(`
    DELETE FROM folders fo
    WHERE fo.customer_id IS NOT NULL
      AND fo.id NOT IN (
        SELECT MIN(id)
        FROM folders f2
        WHERE f2.customer_id IS NOT NULL
        GROUP BY f2.user_id, f2.ga_id, f2.customer_id, lower(btrim(f2.name))
      )
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_folders_user_ga_personal_name
    ON folders (user_id, ga_id, lower(btrim(name)))
    WHERE customer_id IS NULL
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_folders_user_ga_customer_name
    ON folders (user_id, ga_id, customer_id, lower(btrim(name)))
    WHERE customer_id IS NOT NULL
  `)
  await pool.query(`
    ALTER TABLE folders
    ADD COLUMN IF NOT EXISTS parent_id BIGINT REFERENCES folders(id) ON DELETE CASCADE
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_folders_parent_id
    ON folders (parent_id)
    WHERE parent_id IS NOT NULL
  `)
  await pool.query(`DROP INDEX IF EXISTS uq_folders_user_ga_personal_name`)
  await pool.query(`DROP INDEX IF EXISTS uq_folders_user_ga_customer_name`)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_folders_user_ga_personal_parent_name
    ON folders (user_id, ga_id, COALESCE(parent_id, 0), lower(btrim(name)))
    WHERE customer_id IS NULL
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_folders_user_ga_customer_parent_name
    ON folders (user_id, ga_id, customer_id, COALESCE(parent_id, 0), lower(btrim(name)))
    WHERE customer_id IS NOT NULL
  `)

  await pool.query(`
    INSERT INTO files (
      user_id,
      ga_id,
      customer_id,
      folder_id,
      original_name,
      display_name,
      file_path,
      file_size,
      mime_type,
      is_confirmed,
      created_at
    )
    SELECT
      cf.user_id,
      cf.ga_id,
      cf.customer_id,
      NULL::BIGINT AS folder_id,
      cf.file_name AS original_name,
      cf.file_name AS display_name,
      COALESCE(NULLIF(cf.object_key, ''), NULLIF(cf.file_url, '')) AS file_path,
      cf.file_size,
      cf.mime_type,
      true AS is_confirmed,
      cf.created_at
    FROM customer_files cf
    WHERE cf.deleted_at IS NULL
      AND COALESCE(NULLIF(cf.object_key, ''), NULLIF(cf.file_url, '')) IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM files f
        WHERE f.user_id = cf.user_id
          AND f.ga_id = cf.ga_id
          AND f.customer_id = cf.customer_id
          AND f.file_path = COALESCE(NULLIF(cf.object_key, ''), NULLIF(cf.file_url, ''))
          AND f.created_at = cf.created_at
      )
  `)

  await pool.query(`
    ALTER TABLE files
    ADD COLUMN IF NOT EXISTS team_id TEXT REFERENCES teams(id) ON DELETE SET NULL
  `)
  await pool.query(`
    ALTER TABLE files
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ
  `)
  await pool.query(`
    ALTER TABLE files
    ADD COLUMN IF NOT EXISTS content TEXT NOT NULL DEFAULT ''
  `)
  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'files' AND column_name = 'upload_status'
      ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'files' AND column_name = 'status'
      ) THEN
        ALTER TABLE files RENAME COLUMN upload_status TO status;
      END IF;
    END $$;
  `)
  await pool.query(`
    ALTER TABLE files
    ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active'
  `)
  await pool.query(`
    UPDATE files
    SET customer_id = NULL
    WHERE team_id IS NOT NULL
      AND customer_id IS NOT NULL
  `)
  await pool.query(`ALTER TABLE files DROP CONSTRAINT IF EXISTS chk_files_team_customer_exclusive`)
  await pool.query(`
    ALTER TABLE files
    ADD CONSTRAINT chk_files_team_customer_exclusive
    CHECK (team_id IS NULL OR customer_id IS NULL)
  `)
  await pool.query(`ALTER TABLE files DROP CONSTRAINT IF EXISTS chk_files_upload_status`)
  await pool.query(`ALTER TABLE files DROP CONSTRAINT IF EXISTS chk_files_status`)
  await pool.query(`
    ALTER TABLE files
    ADD CONSTRAINT chk_files_status
    CHECK (status IN ('uploading', 'active', 'failed'))
  `)
  await pool.query(`DROP INDEX IF EXISTS idx_files_team_ga_confirmed`)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_files_team_ga_active
    ON files (team_id, ga_id)
    WHERE team_id IS NOT NULL AND status = 'active'
  `)

  /** 자동차별 첨부 — files.customer_car_id (차량 레코드 id, 번호판 아님) */
  await pool.query(`
    ALTER TABLE files
    ADD COLUMN IF NOT EXISTS customer_car_id INTEGER REFERENCES customer_cars(id) ON DELETE SET NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_files_customer_car_created
    ON files (customer_car_id, created_at DESC)
    WHERE customer_car_id IS NOT NULL AND deleted_at IS NULL AND status = 'active'
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS storage_upload_staging (
      object_key TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_storage_upload_staging_ga_created
    ON storage_upload_staging (ga_id, created_at ASC)
  `)

  await pool.query(`
    UPDATE users u
    SET storage_used = COALESCE((
      SELECT SUM(f.file_size)::bigint
      FROM files f
      WHERE f.user_id = u.id
        AND f.ga_id = u.ga_id
        AND f.status = 'active'
        AND f.team_id IS NULL
        AND f.deleted_at IS NULL
    ), 0)
  `)
  await pool.query(`
    UPDATE teams t
    SET storage_used = COALESCE((
      SELECT SUM(f.file_size)::bigint
      FROM files f
      WHERE f.team_id = t.id
        AND f.ga_id = t.ga_id
        AND f.status = 'active'
        AND f.deleted_at IS NULL
    ), 0)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_relations (
      id SERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      related_customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT chk_customer_relations_distinct CHECK (customer_id <> related_customer_id)
    )
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_relations_pair
    ON customer_relations(customer_id, related_customer_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_relations_by_customer
    ON customer_relations(customer_id)
  `)

  const { ensureCustomerRelationGroupsSchema } = await import(
    './customer-relation-groups/ensureCustomerRelationGroupsSchema.js'
  )
  await ensureCustomerRelationGroupsSchema(pool)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS analytics_events (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL,
      ga_id INTEGER REFERENCES ga_companies(id) ON DELETE SET NULL,
      event_type TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_analytics_events_created_seoul
    ON analytics_events (CAST((created_at AT TIME ZONE 'Asia/Seoul') AS date), event_type)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_analytics_events_ga_created
    ON analytics_events (ga_id, created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_analytics_events_login_dau
    ON analytics_events (event_type, ga_id, CAST((created_at AT TIME ZONE 'Asia/Seoul') AS date))
    WHERE event_type = 'login'
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS analytics_daily_stats (
      id BIGSERIAL PRIMARY KEY,
      stat_date DATE NOT NULL,
      scope_type TEXT NOT NULL CHECK (scope_type IN ('overall', 'ga')),
      ga_id INTEGER REFERENCES ga_companies(id) ON DELETE CASCADE,
      total_users INT NOT NULL DEFAULT 0,
      daily_active_users INT NOT NULL DEFAULT 0,
      weekly_active_users INT NOT NULL DEFAULT 0,
      new_users INT NOT NULL DEFAULT 0,
      customers_created INT NOT NULL DEFAULT 0,
      documents_created INT NOT NULL DEFAULT 0,
      team_messages_created INT NOT NULL DEFAULT 0
    )
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_analytics_daily_overall
    ON analytics_daily_stats(stat_date)
    WHERE scope_type = 'overall'
  `)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_analytics_daily_ga
    ON analytics_daily_stats(stat_date, ga_id)
    WHERE scope_type = 'ga'
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_analytics_daily_stat_date
    ON analytics_daily_stats(stat_date)
  `)

  await ensureCustomerClaimAppSchema(pool)
  await ensureCustomerLocationsSchema(pool)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_claim_requests (
      id SERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL,
      ga_id INTEGER NOT NULL,
      title TEXT,
      content TEXT,
      status VARCHAR(20) DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    );
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_claim_files (
      id SERIAL PRIMARY KEY,
      claim_request_id INTEGER REFERENCES customer_claim_requests(id) ON DELETE CASCADE,
      file_url TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS memo (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id TEXT NOT NULL,
      ga_id INTEGER REFERENCES ga_companies(id),
      content TEXT DEFAULT '',
      x INTEGER DEFAULT 100,
      y INTEGER DEFAULT 100,
      width INTEGER DEFAULT 200,
      height INTEGER DEFAULT 160,
      z_index BIGINT DEFAULT 0,
      font_size INTEGER DEFAULT 16,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `)
  await pool.query(`
    ALTER TABLE memo
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await pool.query(`
    ALTER TABLE memo
    ADD COLUMN IF NOT EXISTS width INTEGER DEFAULT 200
  `)
  await pool.query(`
    ALTER TABLE memo
    ADD COLUMN IF NOT EXISTS height INTEGER DEFAULT 160
  `)
  await pool.query(`
    ALTER TABLE memo
    ADD COLUMN IF NOT EXISTS z_index BIGINT DEFAULT 0
  `)
  await pool.query(`
    ALTER TABLE memo
    ADD COLUMN IF NOT EXISTS font_size INTEGER DEFAULT 16
  `)
  await pool.query(`
    ALTER TABLE memo
    ADD COLUMN IF NOT EXISTS font_weight TEXT DEFAULT 'normal'
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_memo_user_id ON memo (user_id)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_memo_ga_id ON memo (ga_id)
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS calendar_items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id),
      owner_type VARCHAR(32) NOT NULL,
      owner_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      assigned_to TEXT,
      item_type VARCHAR(16) NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      description TEXT,
      start_at TIMESTAMPTZ,
      end_at TIMESTAMPTZ,
      due_date DATE,
      all_day BOOLEAN NOT NULL DEFAULT false,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      priority VARCHAR(16) NOT NULL DEFAULT 'normal',
      color VARCHAR(32),
      location TEXT,
      visibility VARCHAR(16) NOT NULL DEFAULT 'private',
      sort_order INTEGER NOT NULL DEFAULT 0,
      deleted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT calendar_items_owner_type_check CHECK (
        owner_type IN ('user', 'team', 'customer', 'crm', 'workspace')
      ),
      CONSTRAINT calendar_items_item_type_check CHECK (item_type IN ('schedule', 'todo')),
      CONSTRAINT calendar_items_status_check CHECK (status IN ('pending', 'completed', 'cancelled')),
      CONSTRAINT calendar_items_priority_check CHECK (priority IN ('low', 'normal', 'high')),
      CONSTRAINT calendar_items_visibility_check CHECK (visibility IN ('private', 'shared'))
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_calendar_items_owner
    ON calendar_items (ga_id, owner_type, owner_id)
    WHERE deleted_at IS NULL
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_calendar_items_start
    ON calendar_items (ga_id, start_at)
    WHERE deleted_at IS NULL AND item_type = 'schedule'
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_calendar_items_due
    ON calendar_items (ga_id, due_date)
    WHERE deleted_at IS NULL AND item_type = 'todo'
  `)

  await ensureSubscriptionSchema(pool)
  await ensureSignatureSchema(pool)
  await ensurePdfTemplateSchema(pool)
  await ensureInsuranceClaimCompanySchema(pool)
  await ensureContractSelfSmsSchema(pool)
  await ensureInsurerSitesSchema(pool)
  await ensureCardPaymentInsurerLinkSchema(pool)
  await ensurePublicCustomerInviteSessionsSchema(pool)
  const { ensureCoverageSimulationShareSchema } = await import(
    './coverage-simulator/coverageSimulationShareSchema.js'
  )
  await ensureCoverageSimulationShareSchema(pool)
  const { ensureCoverageSimulatorStorageSchema } = await import(
    './coverage-simulator/coverageSimulatorStorageSchema.js'
  )
  await ensureCoverageSimulatorStorageSchema(pool)
  const { ensurePersonalBinderSchema } = await import(
    './personal-binder/personalBinderSchema.js'
  )
  await ensurePersonalBinderSchema(pool)
  const { ensureMaterialShareSchema } = await import('./material-share/materialShareSchema.js')
  await ensureMaterialShareSchema(pool)
  const { ensurePersonalBinderShareSchema } = await import(
    './personal-binder/personalBinderShareSchema.js'
  )
  await ensurePersonalBinderShareSchema(pool)
  const { ensurePersonalBinderShareGaScopeColumns } = await import(
    './personal-binder/personalBinderShareSchemaGa.js'
  )
  await ensurePersonalBinderShareGaScopeColumns(pool)
  const { ensureNewsletterCollectionsSchema } = await import(
    './newsletter-collections/newsletterCollectionsSchema.js'
  )
  await ensureNewsletterCollectionsSchema(pool)
  await ensureReferralSchema(pool)
  const { ensureGaApprovalSchema } = await import('./ga-approval/gaApprovalService.js')
  await ensureGaApprovalSchema(pool)
  await ensureBillingSchema(pool)
  await ensureInsuranceBillingPhase1Schema(pool)
  const { ensureIndependentBillingPlansSchema } = await import(
    './billing/ensureIndependentBillingPlansSchema.js'
  )
  await ensureIndependentBillingPlansSchema(pool)
  await ensurePromotionCodeSchema(pool)
  await ensurePromotionCodesSchema(pool)
  console.log('[initDb][promotion-codes] schema ensure 완료')
  const { ensureExcelAiConvertSchema } = await import(
    './customers/excelAiConvert/ensureExcelAiConvertSchema.js'
  )
  await ensureExcelAiConvertSchema(pool)
  console.log('[initDb][excel-ai-convert] schema ensure 완료')
  try {
    await ensurePublicServiceInquiriesSchema(pool)
    console.log('[initDb][public-service-inquiries] schema ensure 완료')
  } catch (error) {
    // 공개 문의 테이블 실패가 전체 앱 기동을 막지 않도록 격리한다.
    console.error('[initDb][public-service-inquiries] schema ensure 실패', error)
  }
  try {
    await ensurePublicAdvisorProfileSchema(pool)
    console.log('[initDb][public-advisor-profile] schema ensure 완료')
  } catch (error) {
    console.error('[initDb][public-advisor-profile] schema ensure 실패', error)
  }
  const { ensureSmsModuleSchema } = await import('./sms/ensureSmsModuleSchema.js')
  await ensureSmsModuleSchema(pool)
  console.log('[initDb][sms-module] schema ensure 완료')
  const { ensureServiceIntegrationsSchema } = await import('./integrations/ensureServiceIntegrationsSchema.js')
  await ensureServiceIntegrationsSchema(pool)
  console.log('[initDb][service-integrations] schema ensure 완료')
  const { ensureGoogleAutoSyncSchema } = await import('./integrations/google/googleCalendarAutoSync.js')
  await ensureGoogleAutoSyncSchema(pool)
  const { ensureCrmUserBulkSmsSchema } = await import('./lib/crmUserBulkSmsSchema.js')
  await ensureCrmUserBulkSmsSchema(pool)
  console.log('[initDb][crm-user-bulk-sms] schema ensure 완료')
  await ensureNewsletterBoardScopeSchema(pool)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS education_schedules (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      public_scope TEXT NOT NULL,
      ga_group_id INTEGER REFERENCES ga_groups(id) ON DELETE RESTRICT,
      ga_id INTEGER REFERENCES ga_companies(id) ON DELETE RESTRICT,
      branch_ga_id INTEGER REFERENCES ga_companies(id) ON DELETE RESTRICT,
      edu_date DATE NOT NULL,
      title TEXT NOT NULL,
      instructor TEXT NOT NULL DEFAULT '',
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (
        (public_scope = 'GROUP_COMMON' AND ga_group_id IS NOT NULL
          AND ga_id IS NULL AND branch_ga_id IS NULL)
        OR
        (public_scope = 'GA_COMMON' AND ga_id IS NOT NULL
          AND ga_group_id IS NULL AND branch_ga_id IS NULL)
        OR
        (public_scope = 'BRANCH' AND branch_ga_id IS NOT NULL
          AND ga_id IS NULL AND ga_group_id IS NULL)
      ),
      CHECK (
        char_length(title) BETWEEN 1 AND 160
        AND title = btrim(regexp_replace(title, '[[:space:]]+', ' ', 'g'))
      ),
      CHECK (
        char_length(instructor) <= 100
        AND instructor = btrim(regexp_replace(instructor, '[[:space:]]+', ' ', 'g'))
      )
    );

    ALTER TABLE education_schedules
      ADD COLUMN IF NOT EXISTS emphasis TEXT NOT NULL DEFAULT 'normal'
      CHECK (emphasis IN ('normal', 'highlight', 'important'));

    CREATE UNIQUE INDEX IF NOT EXISTS uq_education_schedules_group_common
      ON education_schedules (ga_group_id, edu_date, title, instructor)
      WHERE public_scope = 'GROUP_COMMON';

    CREATE UNIQUE INDEX IF NOT EXISTS uq_education_schedules_ga_common
      ON education_schedules (ga_id, edu_date, title, instructor)
      WHERE public_scope = 'GA_COMMON';

    CREATE UNIQUE INDEX IF NOT EXISTS uq_education_schedules_branch
      ON education_schedules (branch_ga_id, edu_date, title, instructor)
      WHERE public_scope = 'BRANCH';
  `)

  console.log(`[initDb] 완료 (${Date.now() - startedAt}ms)`)
}

/**
 * newsletter_boards board_scope SSOT + board_writer_accounts 마이그레이션.
 * 기존 게시글·원수사/손해사정사 데이터는 삭제하지 않는다.
 */
async function ensureNewsletterBoardScopeSchema(executor) {
  await executor.query(`
    ALTER TABLE newsletter_boards
    ADD COLUMN IF NOT EXISTS board_scope TEXT NOT NULL DEFAULT 'ga'
  `)
  await executor.query(`
    ALTER TABLE newsletter_boards
    ADD COLUMN IF NOT EXISTS owner_ga_id INTEGER REFERENCES ga_companies(id) ON DELETE CASCADE
  `)
  await executor.query(`
    ALTER TABLE newsletter_boards
    ADD COLUMN IF NOT EXISTS description TEXT
  `)
  await executor.query(`
    ALTER TABLE newsletter_boards
    ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0
  `)
  await executor.query(`
    ALTER TABLE newsletter_boards
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true
  `)
  await executor.query(`
    ALTER TABLE newsletter_boards
    ADD COLUMN IF NOT EXISTS system_key TEXT
  `)

  await executor.query(`
    UPDATE newsletter_boards
    SET board_scope = CASE
      WHEN content_scope = 'global' THEN 'global'
      ELSE 'ga'
    END
    WHERE board_scope IS NULL OR board_scope = '' OR board_scope NOT IN ('system', 'global', 'ga')
  `)

  await executor.query(`
    UPDATE newsletter_boards
    SET is_public = (board_scope = 'global'),
        content_scope = CASE WHEN board_scope = 'global' THEN 'global' ELSE 'ga' END
    WHERE board_scope IN ('global', 'ga')
  `)

  await executor.query(`DROP INDEX IF EXISTS idx_newsletter_boards_active_slug`)
  // 활성 (slug, owner_ga) 중복이 있으면 unique index 생성이 실패하므로 최신 1건만 남기고 soft-delete.
  await executor.query(`
    WITH ranked AS (
      SELECT id,
        ROW_NUMBER() OVER (
          PARTITION BY slug, COALESCE(owner_ga_id, 0)
          ORDER BY created_at DESC NULLS LAST, id DESC
        ) AS rn
      FROM newsletter_boards
      WHERE is_deleted = false
        AND board_scope IN ('global', 'ga')
    )
    UPDATE newsletter_boards b
    SET is_deleted = true,
        deleted_at = COALESCE(b.deleted_at, NOW()),
        is_active = false,
        updated_at = NOW()
    FROM ranked r
    WHERE b.id = r.id
      AND r.rn > 1
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_newsletter_boards_active_slug_scope
    ON newsletter_boards (slug, COALESCE(owner_ga_id, 0))
    WHERE is_deleted = false AND board_scope IN ('global', 'ga')
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_newsletter_boards_scope_owner
    ON newsletter_boards (board_scope, owner_ga_id, is_deleted)
    WHERE is_deleted = false
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_newsletter_boards_ga_system_key
    ON newsletter_boards (owner_ga_id, system_key)
    WHERE is_deleted = false AND system_key IS NOT NULL AND owner_ga_id IS NOT NULL
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS board_writer_accounts (
      id TEXT PRIMARY KEY,
      login_id TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      writer_scope TEXT NOT NULL DEFAULT 'global',
      owner_ga_id INTEGER REFERENCES ga_companies(id) ON DELETE CASCADE,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_login_at TIMESTAMPTZ,
      CONSTRAINT board_writer_accounts_scope_check CHECK (writer_scope IN ('global', 'ga')),
      CONSTRAINT board_writer_accounts_ga_scope_owner CHECK (
        (writer_scope = 'global' AND owner_ga_id IS NULL)
        OR (writer_scope = 'ga' AND owner_ga_id IS NOT NULL)
      )
    )
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_board_writer_login_active
    ON board_writer_accounts (LOWER(TRIM(login_id)))
    WHERE is_active = true
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS board_writer_permissions (
      id BIGSERIAL PRIMARY KEY,
      writer_account_id TEXT NOT NULL REFERENCES board_writer_accounts(id) ON DELETE CASCADE,
      board_id TEXT NOT NULL REFERENCES newsletter_boards(id) ON DELETE CASCADE,
      can_create BOOLEAN NOT NULL DEFAULT true,
      can_edit_own BOOLEAN NOT NULL DEFAULT true,
      can_delete_own BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (writer_account_id, board_id)
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_board_writer_permissions_board
    ON board_writer_permissions (board_id)
  `)

  await executor.query(`
    ALTER TABLE board_writer_accounts
    ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE SET NULL
  `)
  await executor.query(`
    ALTER TABLE board_writer_accounts
    ADD COLUMN IF NOT EXISTS organization_name TEXT NOT NULL DEFAULT ''
  `)

  await executor.query(`
    INSERT INTO board_writer_accounts (
      id, login_id, password_hash, name, writer_scope, owner_ga_id,
      is_active, created_by_user_id, created_at, updated_at, last_login_at
    )
    SELECT
      p.id,
      p.login_id,
      p.password_hash,
      p.name,
      'global',
      NULL,
      p.is_active,
      p.created_by_user_id,
      p.created_at,
      p.updated_at,
      p.last_login_at
    FROM public_board_writer_accounts p
  ON CONFLICT (id) DO NOTHING
  `)

  await executor.query(`
    INSERT INTO board_writer_permissions (writer_account_id, board_id, can_create, can_edit_own, can_delete_own)
    SELECT p.id, unnest(p.allowed_board_ids), true, true, true
    FROM public_board_writer_accounts p
    WHERE p.allowed_board_ids IS NOT NULL
      AND cardinality(p.allowed_board_ids) > 0
    ON CONFLICT (writer_account_id, board_id) DO NOTHING
  `)
}

/** 추천코드·추천 관계 — 결제 할인은 추후 결제 모듈에서 연동 */
async function ensureReferralSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS referral_codes (
      id BIGSERIAL PRIMARY KEY,
      owner_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      code VARCHAR(8) NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_referral_codes_code
    ON referral_codes (code)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS referral_relationships (
      id BIGSERIAL PRIMARY KEY,
      referrer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referred_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      code VARCHAR(8) NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      activated_at TIMESTAMPTZ,
      deactivated_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE referral_relationships DROP CONSTRAINT IF EXISTS referral_relationships_status_check
  `)
  await executor.query(`
    ALTER TABLE referral_relationships
    ADD CONSTRAINT referral_relationships_status_check
    CHECK (status IN ('pending', 'active', 'inactive'))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_referral_relationships_referrer
    ON referral_relationships (referrer_user_id)
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_referral_relationships_pair
    ON referral_relationships (referrer_user_id, referred_user_id)
  `)

  const { backfillReferralCodesForExistingUsers } = await import('./referrals/referralService.js')
  await backfillReferralCodesForExistingUsers(executor)
}

/**
 * 프로모션 코드 (관리자 발급) — 기존 referral_codes/relationships 와 독립.
 *
 * - code 는 대소문자 구분 없이 unique 를 보장하기 위해 code_normalized 를 별도로 저장한다.
 * - user 1명당 1개의 프로모션 코드만 적용(초기 정책). stackable 은 범위 제외.
 * - 실제 invoice 적용 내역은 promotion_code_redemptions 로 기록한다.
 */
async function ensurePromotionCodeSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS promotion_codes (
      id BIGSERIAL PRIMARY KEY,
      code TEXT NOT NULL,
      code_normalized TEXT NOT NULL UNIQUE,
      code_type TEXT NOT NULL DEFAULT 'discount',
      discount_type TEXT NOT NULL,
      discount_amount INTEGER,
      discount_percent INTEGER,
      duration_months INTEGER,
      starts_at TIMESTAMPTZ,
      ends_at TIMESTAMPTZ,
      max_uses INTEGER,
      used_count INTEGER NOT NULL DEFAULT 0,
      per_account_limit INTEGER NOT NULL DEFAULT 1,
      owner_name TEXT,
      owner_type TEXT NOT NULL DEFAULT 'normal',
      memo TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      deleted_at TIMESTAMPTZ,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT promotion_codes_code_type_check CHECK (code_type IN ('referral', 'discount', 'influencer')),
      CONSTRAINT promotion_codes_discount_type_check CHECK (
        discount_type IN (
          'first_month_fixed',
          'recurring_fixed',
          'first_month_percent',
          'recurring_percent',
          'first_month_free'
        )
      ),
      CONSTRAINT promotion_codes_owner_type_check CHECK (owner_type IN ('normal', 'influencer', 'partner', 'admin')),
      CONSTRAINT promotion_codes_discount_amount_nonneg CHECK (discount_amount IS NULL OR discount_amount >= 0),
      CONSTRAINT promotion_codes_discount_percent_range CHECK (discount_percent IS NULL OR (discount_percent >= 0 AND discount_percent <= 100)),
      CONSTRAINT promotion_codes_duration_months_nonneg CHECK (duration_months IS NULL OR duration_months >= 0),
      CONSTRAINT promotion_codes_max_uses_nonneg CHECK (max_uses IS NULL OR max_uses >= 0),
      CONSTRAINT promotion_codes_used_count_nonneg CHECK (used_count >= 0),
      CONSTRAINT promotion_codes_per_account_limit_pos CHECK (per_account_limit >= 1)
    )
  `)

  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_promotion_codes_active
    ON promotion_codes (is_active, deleted_at)
  `)

  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_promotion_codes_owner
    ON promotion_codes (owner_type, owner_name)
    WHERE deleted_at IS NULL
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS promotion_code_accounts (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      promotion_code_id BIGINT NOT NULL REFERENCES promotion_codes(id) ON DELETE RESTRICT,
      code_normalized TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_promotion_code_accounts_code
    ON promotion_code_accounts (promotion_code_id, applied_at DESC)
  `)

  // payment_invoices 에 프로모션 코드 적용 정보를 붙인다 (기존 추천인 할인 컬럼과 공존).
  await executor.query(`
    ALTER TABLE payment_invoices
    ADD COLUMN IF NOT EXISTS promotion_code_id BIGINT REFERENCES promotion_codes(id) ON DELETE SET NULL
  `)
  await executor.query(`
    ALTER TABLE payment_invoices
    ADD COLUMN IF NOT EXISTS promotion_discount_amount INTEGER NOT NULL DEFAULT 0
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_payment_invoices_promotion_code
    ON payment_invoices (promotion_code_id)
    WHERE promotion_code_id IS NOT NULL
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS promotion_code_redemptions (
      id BIGSERIAL PRIMARY KEY,
      promotion_code_id BIGINT NOT NULL REFERENCES promotion_codes(id) ON DELETE RESTRICT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subscription_id BIGINT REFERENCES billing_subscriptions(id) ON DELETE SET NULL,
      invoice_id BIGINT REFERENCES payment_invoices(id) ON DELETE SET NULL,
      original_amount INTEGER NOT NULL,
      discount_amount INTEGER NOT NULL,
      final_amount INTEGER NOT NULL,
      applied_month_index INTEGER NOT NULL DEFAULT 1,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT promotion_code_redemptions_amounts_nonneg CHECK (
        original_amount >= 0 AND discount_amount >= 0 AND final_amount >= 0
      ),
      CONSTRAINT promotion_code_redemptions_month_index_pos CHECK (applied_month_index >= 1)
    )
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_promotion_code_redemptions_invoice_once
    ON promotion_code_redemptions (promotion_code_id, invoice_id)
    WHERE invoice_id IS NOT NULL
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_promotion_code_redemptions_user
    ON promotion_code_redemptions (user_id, applied_at DESC)
  `)
}

/** billing_subscriptions.status 분포 로그 (CHECK 적용 전) */
async function logBillingSubscriptionStatusDistribution(executor) {
  try {
    const r = await executor.query(`
      SELECT status, COUNT(*)::int AS count
      FROM billing_subscriptions
      GROUP BY status
      ORDER BY status
    `)
    console.log('[initDb][billing_subscriptions] status distribution:', JSON.stringify(r.rows))
  } catch (error) {
    console.warn(
      '[initDb][billing_subscriptions] status distribution skipped:',
      error?.message ?? error,
    )
  }
}

/**
 * billing_subscriptions_status_check — 기존 row 검증으로 서버가 죽지 않게 NOT VALID 적용.
 * VALIDATE CONSTRAINT는 별도 마이그레이션에서 수행한다.
 */
async function ensureBillingSubscriptionsStatusCheckNotValid(executor) {
  await logBillingSubscriptionStatusDistribution(executor)
  await executor.query(`
    ALTER TABLE billing_subscriptions DROP CONSTRAINT IF EXISTS billing_subscriptions_status_check
  `)
  const checkSql = buildBillingSubscriptionStatusCheckConstraintSql()
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD CONSTRAINT billing_subscriptions_status_check
    ${checkSql}
  `)
  console.log('[initDb][billing_subscriptions] billing_subscriptions_status_check applied (NOT VALID)')
}

/** 월 이용료·가상 결제 — PG live 연동은 추후 */
async function ensureBillingSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS payment_settings (
      id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      provider TEXT NOT NULL DEFAULT 'toss',
      mode TEXT NOT NULL DEFAULT 'virtual',
      client_key TEXT,
      secret_key_ciphertext TEXT,
      webhook_secret_ciphertext TEXT,
      is_enabled BOOLEAN NOT NULL DEFAULT false,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
    )
  `)
  await executor.query(`
    ALTER TABLE payment_settings DROP CONSTRAINT IF EXISTS payment_settings_mode_check
  `)
  await executor.query(`
    ALTER TABLE payment_settings
    ADD CONSTRAINT payment_settings_mode_check
    CHECK (mode IN ('virtual', 'live'))
  `)
  await executor.query(`
    ALTER TABLE payment_settings DROP CONSTRAINT IF EXISTS payment_settings_provider_check
  `)
  await executor.query(`
    ALTER TABLE payment_settings
    ADD CONSTRAINT payment_settings_provider_check
    CHECK (provider IN ('toss', 'none'))
  `)
  await executor.query(`
    INSERT INTO payment_settings (id, provider, mode, is_enabled)
    VALUES (1, 'toss', 'virtual', false)
    ON CONFLICT (id) DO NOTHING
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS billing_plans (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      amount INTEGER NOT NULL,
      cycle TEXT NOT NULL DEFAULT 'monthly',
      is_active BOOLEAN NOT NULL DEFAULT true,
      allows_referral_discount BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS allows_referral_discount BOOLEAN NOT NULL DEFAULT true
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS supply_amount INTEGER
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.1
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS apply_vat BOOLEAN NOT NULL DEFAULT true
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS description TEXT
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS referral_discount_start_count INTEGER NOT NULL DEFAULT 1
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS referral_discount_unit_supply_amount INTEGER NOT NULL DEFAULT 1000
  `)
  await executor.query(`
    INSERT INTO billing_plans (
      code, name, amount, supply_amount, vat_rate, apply_vat, cycle, is_active,
      allows_referral_discount, referral_discount_start_count, referral_discount_unit_supply_amount
    )
    VALUES ('monthly_basic', '월 이용료', 8800, 8000, 0.1, true, 'monthly', true, true, 1, 3000)
    -- 재시작 시 관리자 설정(금액·VAT·활성·추천) 덮어쓰기 금지: 신규 행만 초기화
    ON CONFLICT (code) DO NOTHING
  `)
  await executor.query(`
    INSERT INTO billing_plans (
      code, name, amount, supply_amount, vat_rate, apply_vat, cycle, is_active,
      allows_referral_discount, referral_discount_start_count, referral_discount_unit_supply_amount
    )
    VALUES ('monthly_discount', '할인 이용료', 5500, 5000, 0.1, true, 'monthly', true, true, 4, 3000)
    -- 재시작 시 관리자 설정(금액·VAT·활성·추천) 덮어쓰기 금지: 신규 행만 초기화
    ON CONFLICT (code) DO NOTHING
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS ga_billing_settings (
      ga_id INTEGER PRIMARY KEY REFERENCES ga_companies(id) ON DELETE CASCADE,
      default_plan_code TEXT NOT NULL REFERENCES billing_plans(code),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS user_billing_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      override_plan_code TEXT NOT NULL REFERENCES billing_plans(code),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS billing_subscriptions (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL REFERENCES billing_plans(code),
      status TEXT NOT NULL DEFAULT 'none',
      current_period_start TIMESTAMPTZ,
      current_period_end TIMESTAMPTZ,
      next_billing_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await ensureBillingSubscriptionsStatusCheckNotValid(executor)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_billing_subscriptions_status
    ON billing_subscriptions (status)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS payment_invoices (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subscription_id BIGINT REFERENCES billing_subscriptions(id) ON DELETE SET NULL,
      plan_code TEXT NOT NULL REFERENCES billing_plans(code),
      base_amount INTEGER NOT NULL,
      referral_discount_amount INTEGER NOT NULL DEFAULT 0,
      referee_first_month_discount_amount INTEGER NOT NULL DEFAULT 0,
      discount_amount INTEGER NOT NULL DEFAULT 0,
      final_amount INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      billing_period_start TIMESTAMPTZ,
      billing_period_end TIMESTAMPTZ,
      due_at TIMESTAMPTZ NOT NULL,
      paid_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE payment_invoices DROP CONSTRAINT IF EXISTS payment_invoices_status_check
  `)
  await executor.query(`
    ALTER TABLE payment_invoices
    ADD CONSTRAINT payment_invoices_status_check
    CHECK (status IN ('pending', 'paid', 'failed', 'cancelled', 'expired'))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_payment_invoices_user_created
    ON payment_invoices (user_id, created_at DESC)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_payment_invoices_status
    ON payment_invoices (status)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id BIGSERIAL PRIMARY KEY,
      invoice_id BIGINT NOT NULL REFERENCES payment_invoices(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      mode TEXT NOT NULL,
      provider_transaction_id TEXT NOT NULL,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL,
      raw_response JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_payment_transactions_invoice
    ON payment_transactions (invoice_id)
  `)
}

/** 보험 CRM 결제단 Phase 1 — promotion/subscription/payment/referral 확장 */
async function ensureInsuranceBillingPhase1Schema(executor) {
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS monthly_price INTEGER
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS monthly_vat INTEGER
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS monthly_total INTEGER
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS yearly_price INTEGER
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS yearly_vat INTEGER
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS yearly_total INTEGER
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'KRW'
  `)

  await executor.query(`
    INSERT INTO billing_plans (
      code, name, amount, supply_amount, vat_rate, apply_vat, cycle, is_active,
      monthly_price, monthly_vat, monthly_total, yearly_price, yearly_vat, yearly_total, currency,
      referral_discount_unit_supply_amount
    )
    VALUES (
      'insurance_basic', '보험 CRM 기본 요금제', 8800, 8000, 0.1, true, 'monthly', true,
      -- yearly_* 는 레거시 컬럼(계산 미사용). 연간 금액은 monthly_total × 10 에서 파생.
      8000, 800, 8800, 80000, 8000, 88000, 'KRW',
      -- 추천 1명당 할인 기본값은 신규 행 초기화에만 사용(ON CONFLICT 에서 갱신하지 않음)
      3000
    )
    -- 재시작 시 관리자 설정 금액 덮어쓰기 금지: 비어 있는 컬럼만 채운다.
    ON CONFLICT (code) DO UPDATE SET
      name = '보험 CRM 기본 요금제',
      is_active = true,
      monthly_total = COALESCE(billing_plans.monthly_total, billing_plans.amount, EXCLUDED.monthly_total),
      monthly_price = COALESCE(billing_plans.monthly_price, billing_plans.supply_amount, EXCLUDED.monthly_price),
      monthly_vat = COALESCE(
        billing_plans.monthly_vat,
        billing_plans.amount - billing_plans.supply_amount,
        EXCLUDED.monthly_vat
      ),
      yearly_price = COALESCE(billing_plans.yearly_price, EXCLUDED.yearly_price),
      yearly_vat = COALESCE(billing_plans.yearly_vat, EXCLUDED.yearly_vat),
      yearly_total = COALESCE(billing_plans.yearly_total, EXCLUDED.yearly_total),
      currency = COALESCE(billing_plans.currency, EXCLUDED.currency)
  `)

  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS tenant_id BIGINT
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS billing_cycle TEXT NOT NULL DEFAULT 'monthly'
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS promotion_code_id BIGINT
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS cancel_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS canceled_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS pending_billing_cycle TEXT
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    DROP CONSTRAINT IF EXISTS billing_subscriptions_pending_billing_cycle_check
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD CONSTRAINT billing_subscriptions_pending_billing_cycle_check
    CHECK (
      pending_billing_cycle IS NULL
      OR pending_billing_cycle IN ('monthly', 'yearly')
    )
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS billing_promotion_codes (
      id BIGSERIAL PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      free_months INTEGER,
      percent_off NUMERIC(5, 2),
      amount_off INTEGER,
      starts_at TIMESTAMPTZ,
      ends_at TIMESTAMPTZ,
      max_redemptions INTEGER,
      used_count INTEGER NOT NULL DEFAULT 0,
      per_user_limit INTEGER NOT NULL DEFAULT 1,
      applies_to_plan_code TEXT,
      applies_to_product TEXT NOT NULL DEFAULT 'insurance',
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT billing_promotion_codes_type_check CHECK (
        type IN ('free_months', 'percent_off', 'amount_off', 'full_discount')
      )
    )
  `)

  await executor.query(`
    ALTER TABLE billing_promotion_codes
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE billing_promotion_codes
    ADD COLUMN IF NOT EXISTS deleted_by TEXT REFERENCES users(id) ON DELETE SET NULL
  `)
  await executor.query(`
    ALTER TABLE billing_promotion_codes
    ADD COLUMN IF NOT EXISTS apply_scope TEXT NOT NULL DEFAULT 'all'
  `)
  await executor.query(`
    ALTER TABLE billing_promotion_codes
    ADD COLUMN IF NOT EXISTS admin_memo TEXT
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS billing_promotion_redemptions (
      id BIGSERIAL PRIMARY KEY,
      promotion_code_id BIGINT NOT NULL REFERENCES billing_promotion_codes(id) ON DELETE RESTRICT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tenant_id BIGINT,
      subscription_id BIGINT REFERENCES billing_subscriptions(id) ON DELETE SET NULL,
      redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      free_starts_at TIMESTAMPTZ,
      free_ends_at TIMESTAMPTZ,
      discount_snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_billing_promotion_redemptions_user
    ON billing_promotion_redemptions (user_id, redeemed_at DESC)
  `)

  // 같은 쿠폰 계정당 1회 — 기존 중복 데이터가 있으면 인덱스를 만들지 않고 경고만 남긴다(데이터 무변경).
  await executor.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_indexes WHERE indexname = 'uq_billing_promotion_redemptions_user_code'
      ) THEN
        IF EXISTS (
          SELECT 1 FROM billing_promotion_redemptions
          GROUP BY user_id, promotion_code_id HAVING COUNT(*) > 1
        ) THEN
          RAISE WARNING 'billing_promotion_redemptions has duplicate (user_id, promotion_code_id); unique index skipped';
        ELSE
          CREATE UNIQUE INDEX uq_billing_promotion_redemptions_user_code
          ON billing_promotion_redemptions (user_id, promotion_code_id);
        END IF;
      END IF;
    END $$;
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS billing_payments (
      id BIGSERIAL PRIMARY KEY,
      tenant_id BIGINT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subscription_id BIGINT REFERENCES billing_subscriptions(id) ON DELETE SET NULL,
      provider TEXT NOT NULL DEFAULT 'mock',
      provider_payment_key TEXT,
      amount INTEGER NOT NULL DEFAULT 0,
      vat_amount INTEGER NOT NULL DEFAULT 0,
      total_amount INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      paid_at TIMESTAMPTZ,
      failed_at TIMESTAMPTZ,
      failure_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT billing_payments_status_check CHECK (status IN ('pending', 'paid', 'failed', 'canceled'))
    )
  `)
  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS plan_code TEXT
  `)
  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS billing_cycle TEXT
  `)
  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS promotion_code TEXT
  `)
  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS referral_code TEXT
  `)
  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS canceled_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS cancel_reason TEXT
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_billing_payments_status_created
    ON billing_payments (status, created_at DESC)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS billing_referrals (
      id BIGSERIAL PRIMARY KEY,
      referrer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referred_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      referred_tenant_id BIGINT,
      referral_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      qualified_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      CONSTRAINT billing_referrals_status_check CHECK (status IN ('pending', 'active_paid', 'ended', 'invalid'))
    )
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS billing_referral_discounts (
      id BIGSERIAL PRIMARY KEY,
      referrer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subscription_id BIGINT REFERENCES billing_subscriptions(id) ON DELETE SET NULL,
      billing_period TEXT NOT NULL,
      active_paid_referral_count INTEGER NOT NULL DEFAULT 0,
      discount_amount INTEGER NOT NULL DEFAULT 0,
      applied_payment_id BIGINT REFERENCES billing_payments(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS billing_events (
      id BIGSERIAL PRIMARY KEY,
      tenant_id BIGINT,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      event_type TEXT NOT NULL,
      payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_billing_events_user_created
    ON billing_events (user_id, created_at DESC)
  `)

  await executor.query(`
    INSERT INTO billing_promotion_codes (
      code, name, type, free_months, applies_to_product, applies_to_plan_code, is_active
    )
    VALUES (
      'YJASSET-FREE-3M', '영진에셋 3개월 무료', 'free_months', 3, 'insurance', 'insurance_basic', true
    )
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      type = EXCLUDED.type,
      free_months = EXCLUDED.free_months,
      applies_to_product = EXCLUDED.applies_to_product,
      applies_to_plan_code = EXCLUDED.applies_to_plan_code,
      is_active = EXCLUDED.is_active,
      updated_at = NOW()
  `)

  await executor.query(`
    INSERT INTO billing_promotion_codes (
      code, name, type, free_months, applies_to_product, applies_to_plan_code, is_active
    )
    VALUES (
      'SYA6KABE', '3개월 이용 프로모션', 'free_months', 3, 'insurance', 'insurance_basic', true
    )
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      type = EXCLUDED.type,
      free_months = EXCLUDED.free_months,
      applies_to_product = EXCLUDED.applies_to_product,
      applies_to_plan_code = EXCLUDED.applies_to_plan_code,
      is_active = EXCLUDED.is_active,
      updated_at = NOW()
  `)

  await executor.query(`
    INSERT INTO billing_subscriptions (user_id, tenant_id, plan_code, status, billing_cycle, created_at, updated_at)
    SELECT
      u.id,
      (
        SELECT um.tenant_id FROM user_memberships um
        WHERE um.user_id = u.id ORDER BY um.id ASC LIMIT 1
      ),
      'insurance_basic',
      'legacy_active',
      'monthly',
      NOW(),
      NOW()
    FROM users u
    WHERE u.is_deleted = false
      AND u.role = 'USER'
      AND NOT EXISTS (SELECT 1 FROM billing_subscriptions bs WHERE bs.user_id = u.id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS billing_payment_credentials (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL DEFAULT 'toss',
      provider_customer_key TEXT NOT NULL,
      billing_key_ciphertext TEXT,
      card_company TEXT,
      card_number_masked TEXT,
      card_type TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      registered_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT billing_payment_credentials_status_check CHECK (status IN ('pending', 'active', 'revoked'))
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_billing_payment_credentials_status
    ON billing_payment_credentials (status)
  `)
  await executor.query(`
    ALTER TABLE billing_payment_credentials
    ADD COLUMN IF NOT EXISTS issued_mode TEXT
  `)
  await executor.query(`
    UPDATE billing_payment_credentials
    SET issued_mode = 'virtual'
    WHERE issued_mode IS NULL
      AND billing_key_ciphertext IS NOT NULL
      AND billing_key_ciphertext <> ''
  `)

  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS order_id TEXT
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_payments_order_id_unique
    ON billing_payments (order_id)
    WHERE order_id IS NOT NULL
  `)
  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS provider_error_code TEXT
  `)
  // 동일 user에 pending 상태 결제가 동시에 2건 이상 생성되는 TOCTOU race 방지.
  // INSERT 레벨에서 DB가 중복을 강제 차단한다.
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_payments_one_pending_per_user
    ON billing_payments (user_id)
    WHERE status = 'pending'
  `)
  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS payment_source TEXT
  `)
  await executor.query(`
    ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS renewal_period_key TEXT
  `)
  // 같은 구독 + 같은 결제주기에는 pending/paid 가 1건만 존재해야 한다.
  // failed 는 재시도를 위해 unique 에서 제외한다.
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_payments_renewal_period_unique
    ON billing_payments (subscription_id, renewal_period_key)
    WHERE renewal_period_key IS NOT NULL
      AND status IN ('pending', 'paid')
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS renewal_retry_count INTEGER NOT NULL DEFAULT 0
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS last_renewal_failed_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE billing_subscriptions
    ADD COLUMN IF NOT EXISTS next_renewal_retry_at TIMESTAMPTZ
  `)
}

/** GA 초대 고객 등록(/customer/register) — 제출 세션(httpOnly cookie) 및 최초 제출 시각(3시간 수정 창구) */
async function ensurePublicCustomerInviteSessionsSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS public_customer_invite_sessions (
      id BIGSERIAL PRIMARY KEY,
      secret_token TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      ref_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      first_submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      registered_count INTEGER NOT NULL DEFAULT 1
    )
  `)
  await executor.query(`
    ALTER TABLE public_customer_invite_sessions
    ADD COLUMN IF NOT EXISTS registered_count INTEGER NOT NULL DEFAULT 1
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_public_customer_invite_sessions_customer
    ON public_customer_invite_sessions(customer_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_public_customer_invite_sessions_ref_ga
    ON public_customer_invite_sessions(ref_user_id, ga_id)
  `)
}

/**
 * 구독 상태 기반 접근 제어 (docs/refactor-plans/subscription-access-control.md §3)
 *
 * - users: plan / started_at / expires_at 3개 컬럼만 추가. "의도 상태"만 저장하고 "유효 상태"는 런타임 계산.
 * - subscription_change_logs: 관리자 변경 이력 감사.
 * - app_settings: 정책 활성화 스위치(`subscription.policy_active`, 기본 false) + TRIAL 기본 일수.
 *
 * policy_active=false 인 동안 `evaluateSubscription` 이 전원 ACTIVE 로 단락하므로, 이 마이그레이션만
 * 단독 배포해도 유저 영향이 없다. 과금 정책 활성화는 추후 관리자 UI 에서 플래그 토글로 수행한다.
 */
async function ensureSubscriptionSchema(executor) {
  await executor.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS subscription_plan TEXT NOT NULL DEFAULT 'FREE'
  `)
  await executor.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS subscription_started_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_subscription_plan_check
  `)
  await executor.query(`
    ALTER TABLE users
    ADD CONSTRAINT users_subscription_plan_check
    CHECK (subscription_plan IN ('FREE', 'TRIAL', 'PAID', 'EXPIRED'))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS users_subscription_plan_idx
    ON users (subscription_plan)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS users_subscription_expires_at_idx
    ON users (subscription_expires_at)
    WHERE subscription_expires_at IS NOT NULL
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS subscription_change_logs (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      changed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      prev_plan TEXT,
      next_plan TEXT,
      prev_expires_at TIMESTAMPTZ,
      next_expires_at TIMESTAMPTZ,
      reason TEXT NOT NULL,
      memo TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS sub_change_logs_user_id_idx
    ON subscription_change_logs (user_id, created_at DESC)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
    )
  `)
  await executor.query(`
    INSERT INTO app_settings (key, value_json)
    VALUES
      ('subscription.policy_active',       CAST('false' AS jsonb)),
      ('subscription.trial_default_days',  CAST('30'    AS jsonb))
    ON CONFLICT (key) DO NOTHING
  `)
}

/**
 * 공용 서명 SSOT 스키마.
 *
 * - 파일 원본은 R2에 저장하고, 이 테이블은 "현재 유효한 서명 id"의 단일 기준점으로 사용한다.
 * - 한 컨텍스트(ga/signer/customer/related)에서 active 는 1개만 허용한다.
 * - related_type/related_id 는 현 단계에서 nullable(임시 저장 허용).
 */
async function ensureSignatureSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS signature (
      id TEXT PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE CASCADE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      signer_type TEXT NOT NULL,
      signer_id TEXT NOT NULL,
      related_type TEXT,
      related_id TEXT,
      file_key TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active'
    )
  `)
  await executor.query(`
    ALTER TABLE signature DROP CONSTRAINT IF EXISTS signature_status_check
  `)
  await executor.query(`
    ALTER TABLE signature
    ADD CONSTRAINT signature_status_check
    CHECK (status IN ('active', 'replaced', 'deleted'))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_signature_ga_created
    ON signature (ga_id, created_at DESC)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_signature_context
    ON signature (ga_id, signer_type, signer_id, customer_id)
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_signature_active_context
    ON signature (
      ga_id,
      signer_type,
      signer_id,
      COALESCE(customer_id, 0),
      COALESCE(related_type, ''),
      COALESCE(related_id, '')
    )
    WHERE status = 'active'
  `)
}

/**
 * 좌표 기반 PDF 자동화 엔진 스키마.
 *
 * - `pdf_templates` : 원본 PDF(R2 객체키) + 메타.
 *     GA 범위(`ga_id NULL` = 전체 공용) / 문서 코드 / 활성 여부.
 *     UNIQUE(ga_id, code) 로 한 GA 안에서 같은 code 재등록을 막는다.
 *
 * - `pdf_template_fields` : 필드 정의 + 좌표 placements.
 *     `field_type` 은 Phase 1 에서 text/number/date/textarea 로 CHECK 제약.
 *     `placements` 는 JSONB 배열로 설계 → Phase 2 에서 radio/checkbox 옵션별 좌표를
 *     늘리더라도 스키마 그대로 쓸 수 있다.
 *     placement 요소: { page, x, y, width?, height?, fontSize?, align? }
 *     좌표 단위: PDF user space (원점 좌하단, pt).
 *
 * 확장 포인트:
 *   - Phase 2: `field_type` CHECK 확장(radio/checkbox/select) + placements 의 각 요소에
 *     `optionValue` 를 추가. 필드 1건 = 옵션 N개 → placements 요소 N개.
 *   - Phase 3: `pdf_render_jobs` 를 새 테이블로 분리해 발급 이력/R2 저장을 관리.
 *
 * 정책:
 *   - 이 마이그레이션만 단독 배포해도 기존 기능에 영향이 없다.
 *   - UI·API 가 아직 없으므로 테이블은 존재만 하고 트래픽은 0.
 */
export async function ensurePdfTemplateSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS pdf_templates (
      id SERIAL PRIMARY KEY,
      ga_id INTEGER REFERENCES ga_companies(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      storage_key TEXT NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 1,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS pdf_templates_ga_code_uk
    ON pdf_templates (COALESCE(ga_id, 0), code)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS pdf_templates_ga_active_idx
    ON pdf_templates (ga_id, is_active)
  `)
  await executor.query(`
    ALTER TABLE pdf_templates
    ADD COLUMN IF NOT EXISTS source_pdf_metadata JSONB
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS pdf_template_fields (
      id SERIAL PRIMARY KEY,
      template_id INTEGER NOT NULL REFERENCES pdf_templates(id) ON DELETE CASCADE,
      field_key TEXT NOT NULL,
      label TEXT NOT NULL,
      field_type TEXT NOT NULL,
      required BOOLEAN NOT NULL DEFAULT false,
      order_index INTEGER NOT NULL DEFAULT 0,
      customer_mapping TEXT,
      placements JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  /*
   * Phase 2: radio/checkbox 추가. CHECK 제약은 idempotent 하게 교체한다.
   * 현재 타입 정책은 text/textarea/checkbox/radio 이며,
   * 테스트/개발 데이터의 legacy 타입(number/date)은 text로 정규화한다.
   */
  await executor.query(`
    ALTER TABLE pdf_template_fields DROP CONSTRAINT IF EXISTS pdf_template_fields_type_check
  `)
  /* legacy 타입을 text로 통합한다. */
  await executor.query(`
    UPDATE pdf_template_fields
    SET field_type = 'text'
    WHERE field_type IN ('number', 'date')
  `)
  await executor.query(`
    ALTER TABLE pdf_template_fields
    ADD CONSTRAINT pdf_template_fields_type_check
    CHECK (field_type IN ('text', 'textarea', 'checkbox', 'radio', 'signature'))
  `)
  /*
   * radio 타입 필드는 선택지 목록(options)을 JSONB 로 저장한다.
   * 다른 타입에서는 NULL. IF NOT EXISTS 로 재실행에 안전.
   */
  await executor.query(`
    ALTER TABLE pdf_template_fields
    ADD COLUMN IF NOT EXISTS options JSONB
  `)
  await executor.query(`
    ALTER TABLE pdf_template_fields
    ADD COLUMN IF NOT EXISTS input_role TEXT NOT NULL DEFAULT 'customer'
  `)
  await executor.query(`
    UPDATE pdf_template_fields SET input_role = 'customer' WHERE field_type::text = 'signature'
  `)
  await executor.query(`
    ALTER TABLE pdf_template_fields DROP CONSTRAINT IF EXISTS pdf_template_fields_input_role_check
  `)
  await executor.query(`
    ALTER TABLE pdf_template_fields
    ADD CONSTRAINT pdf_template_fields_input_role_check
    CHECK (
      input_role IN ('customer', 'sender', 'disabled')
      AND (
        field_type::text <> 'signature' OR input_role = 'customer'
      )
    )
  `)

  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS pdf_template_fields_tpl_key_uk
    ON pdf_template_fields (template_id, field_key)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS pdf_template_fields_tpl_order_idx
    ON pdf_template_fields (template_id, order_index)
  `)
  await executor.query(`
    ALTER TABLE pdf_template_fields
    ADD COLUMN IF NOT EXISTS input_order INTEGER
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS pdf_template_fields_tpl_input_order_idx
    ON pdf_template_fields (template_id, input_order)
  `)

  /*
   * 발급 이력(pdf_issuances) — Phase 2 마무리.
   *
   * 설계 의도:
   *   - "이미 발급된 PDF 를 다시 볼 수 있어야" 한다는 컴플라이언스 요구를 충족.
   *     재생성(재스탬프) 으로도 같은 결과가 나오긴 하지만, 폰트·엔진 업데이트 이후
   *     바이트 불일치가 생길 수 있어 "그 시점 그대로" 보존하는 편이 안전하다.
   *   - 템플릿/사용자가 삭제돼도 이력은 남아야 하므로 FK 는 ON DELETE SET NULL.
   *     삭제된 대상을 식별하려고 template_code/template_title 스냅샷도 저장.
   *   - values_snapshot 은 "찍힌 값" 을 그대로 보존 — 감사(audit) 용. 민감 정보 암호화는
   *     후속 요구가 생기면 이 컬럼 교체로 이주(JSONB → bytea).
   *
   * 인덱스:
   *   - 사용자 내역 화면: (user_id, created_at DESC)
   *   - 템플릿별 관리자 조회: (template_id, created_at DESC)
   */
  await executor.query(`
    CREATE TABLE IF NOT EXISTS pdf_issuances (
      id BIGSERIAL PRIMARY KEY,
      template_id INTEGER REFERENCES pdf_templates(id) ON DELETE SET NULL,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      ga_id INTEGER REFERENCES ga_companies(id) ON DELETE SET NULL,
      template_code TEXT NOT NULL,
      template_title TEXT NOT NULL,
      storage_key TEXT NOT NULL,
      values_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      byte_length INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS pdf_issuances_user_created_idx
    ON pdf_issuances (user_id, created_at DESC)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS pdf_issuances_template_created_idx
    ON pdf_issuances (template_id, created_at DESC)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS pdf_issuances_ga_created_idx
    ON pdf_issuances (ga_id, created_at DESC)
  `)
  /*
   * 발급 이력 고객 귀속 — customer_id 만 필터/귀속 기준.
   * 과거 row 는 NULL 유지(이름·전화 backfill 금지). snapshot 은 표시용.
   */
  await executor.query(`
    ALTER TABLE pdf_issuances
    ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL
  `)
  await executor.query(`
    ALTER TABLE pdf_issuances
    ADD COLUMN IF NOT EXISTS customer_snapshot JSONB
  `)
  await executor.query(`
    ALTER TABLE pdf_issuances
    ADD COLUMN IF NOT EXISTS vehicle_snapshot JSONB
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS pdf_issuances_customer_created_idx
    ON pdf_issuances (customer_id, created_at DESC)
    WHERE customer_id IS NOT NULL
  `)
}

/**
 * 지정 휴대폰 인증(self_sms) + 계약서 발송 세션 + 문서 인스턴스 + 증빙.
 * - 고객 식별자는 기존 customers.id INTEGER 에 맞춘다 (지시문 TEXT 는 프로젝트 정합성 위해 INTEGER FK).
 * - PDF 좌표 원본은 pdf_templates/pdf_template_fields 를 재사용; contract_templates 에 pdf_template_id 로 연결.
 * - send_session ↔ identity_session 간 순환 참조는 애플리케이션 정합성으로 처리(TEXT, FK 없음).
 */
async function ensureContractSelfSmsSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS identity_verification_sessions (
      id TEXT PRIMARY KEY,
      send_session_id TEXT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      provider TEXT NOT NULL DEFAULT 'self_sms',
      level TEXT NOT NULL DEFAULT 'phone_possession',
      purpose TEXT NOT NULL DEFAULT 'contract_signature',
      status TEXT NOT NULL DEFAULT 'pending',
      target_phone_encrypted TEXT,
      target_phone_hash TEXT,
      target_phone_masked TEXT,
      otp_hash TEXT,
      otp_sent_at TIMESTAMPTZ,
      otp_expires_at TIMESTAMPTZ,
      otp_verified_at TIMESTAMPTZ,
      otp_attempt_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      ip_hash TEXT,
      user_agent TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_identity_sessions_send_session_id
    ON identity_verification_sessions(send_session_id)
  `)
  await executor.query(`
    ALTER TABLE identity_verification_sessions
    ADD COLUMN IF NOT EXISTS otp_send_count INTEGER NOT NULL DEFAULT 0
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_templates (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT,
      pdf_file_id TEXT,
      pdf_file_path TEXT,
      pdf_hash TEXT,
      page_count INTEGER,
      pdf_template_id INTEGER REFERENCES pdf_templates(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      version INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE contract_templates
    ADD COLUMN IF NOT EXISTS pdf_template_id INTEGER REFERENCES pdf_templates(id) ON DELETE SET NULL
  `)
  await executor.query(`
    ALTER TABLE contract_templates
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_templates_ga_status
    ON contract_templates(ga_id, status)
  `)

  /* 계약 템플릿 모드: 좌표형 PDF vs 무좌표 확인만(확장 예정). 기본은 기존 동작 유지. */
  await executor.query(`
    ALTER TABLE contract_templates
    ADD COLUMN IF NOT EXISTS template_mode TEXT NOT NULL DEFAULT 'coordinate_pdf'
  `)
  await executor.query(`
    UPDATE contract_templates
    SET template_mode = 'coordinate_pdf'
    WHERE template_mode IS NULL
       OR template_mode NOT IN ('coordinate_pdf', 'confirmation_only')
  `)
  await executor.query(`
    ALTER TABLE contract_templates DROP CONSTRAINT IF EXISTS contract_templates_template_mode_check
  `)
  await executor.query(`
    ALTER TABLE contract_templates
    ADD CONSTRAINT contract_templates_template_mode_check
    CHECK (template_mode IN ('coordinate_pdf', 'confirmation_only'))
  `)

  /* confirmation_only 용 관리자 정의 동적 필드(좌표/PDF 필드 설정 테이블과 분리). */
  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_template_confirmation_fields (
      id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL REFERENCES contract_templates(id) ON DELETE CASCADE,
      field_key TEXT NOT NULL,
      label TEXT NOT NULL,
      input_type TEXT NOT NULL,
      input_role TEXT NOT NULL DEFAULT 'sender',
      required BOOLEAN NOT NULL DEFAULT TRUE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      placeholder TEXT,
      help_text TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT contract_template_confirmation_fields_input_type_check
        CHECK (input_type IN ('text', 'textarea', 'number', 'date')),
      CONSTRAINT contract_template_confirmation_fields_input_role_check
        CHECK (input_role IN ('sender', 'customer')),
      CONSTRAINT contract_template_confirmation_fields_template_key_uniq
        UNIQUE (template_id, field_key)
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_template_confirmation_fields_template_id
    ON contract_template_confirmation_fields(template_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_template_confirmation_fields_sort
    ON contract_template_confirmation_fields(template_id, sort_order)
  `)
  await executor.query(`
    ALTER TABLE contract_template_confirmation_fields
    ADD COLUMN IF NOT EXISTS input_role TEXT
  `)
  await executor.query(`
    UPDATE contract_template_confirmation_fields
    SET input_role = 'sender'
    WHERE input_role IS NULL
       OR input_role NOT IN ('sender', 'customer')
  `)
  await executor.query(`
    ALTER TABLE contract_template_confirmation_fields
    ALTER COLUMN input_role SET DEFAULT 'sender'
  `)
  await executor.query(`
    ALTER TABLE contract_template_confirmation_fields
    ALTER COLUMN input_role SET NOT NULL
  `)
  await executor.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'contract_template_confirmation_fields_input_role_check'
      ) THEN
        ALTER TABLE contract_template_confirmation_fields
        ADD CONSTRAINT contract_template_confirmation_fields_input_role_check
          CHECK (input_role IN ('sender', 'customer'));
      END IF;
    END $$;
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_template_fields (
      id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL,
      field_key TEXT NOT NULL,
      field_label TEXT NOT NULL,
      field_type TEXT NOT NULL,
      page_no INTEGER NOT NULL,
      x DOUBLE PRECISION NOT NULL,
      y DOUBLE PRECISION NOT NULL,
      width DOUBLE PRECISION,
      height DOUBLE PRECISION,
      font_size INTEGER,
      required INTEGER NOT NULL DEFAULT 0,
      default_value TEXT,
      data_binding_key TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'contract_template_fields_template_id_fkey'
      ) THEN
        ALTER TABLE contract_template_fields
        ADD CONSTRAINT contract_template_fields_template_id_fkey
        FOREIGN KEY (template_id) REFERENCES contract_templates(id) ON DELETE CASCADE;
      END IF;
    END $$;
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_template_fields_template_id
    ON contract_template_fields(template_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_template_field_settings (
      template_id TEXT NOT NULL REFERENCES contract_templates(id) ON DELETE CASCADE,
      field_key TEXT NOT NULL,
      input_role TEXT NOT NULL,
      fixed_value TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (template_id, field_key),
      CONSTRAINT contract_template_field_settings_role_check
        CHECK (input_role IN ('customer', 'sender', 'fixed'))
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_template_field_settings_template_id
    ON contract_template_field_settings(template_id)
  `)
  /* 기존 계약 템플릿에 대해 PDF 필드 기준으로 설정 행 백필(이미 있으면 유지). */
  await executor.query(`
    INSERT INTO contract_template_field_settings (template_id, field_key, input_role, fixed_value, created_at, updated_at)
    SELECT ct.id, pf.field_key,
      CASE
        WHEN pf.field_type::text = 'signature' THEN 'customer'
        WHEN pf.input_role = 'disabled' THEN 'fixed'
        WHEN pf.input_role = 'sender' THEN 'sender'
        ELSE 'customer'
      END,
      CASE WHEN pf.input_role = 'disabled' THEN '' ELSE NULL END,
      NOW(), NOW()
    FROM contract_templates ct
    INNER JOIN pdf_template_fields pf ON pf.template_id = ct.pdf_template_id
    ON CONFLICT (template_id, field_key) DO NOTHING
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_packages (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      ga_id INTEGER REFERENCES ga_companies(id),
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE contract_packages
    ADD COLUMN IF NOT EXISTS ga_id INTEGER REFERENCES ga_companies(id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_packages_ga_status
    ON contract_packages(ga_id, status)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_package_items (
      id TEXT PRIMARY KEY,
      package_id TEXT NOT NULL REFERENCES contract_packages(id) ON DELETE CASCADE,
      template_id TEXT NOT NULL REFERENCES contract_templates(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      required INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_package_items_package_id
    ON contract_package_items(package_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_send_sessions (
      id TEXT PRIMARY KEY,
      package_id TEXT REFERENCES contract_packages(id) ON DELETE SET NULL,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      link_code TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      identity_session_id TEXT,
      target_phone_encrypted TEXT,
      target_phone_hash TEXT,
      target_phone_masked TEXT,
      sent_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      sent_at TIMESTAMPTZ,
      opened_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      expired_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_send_sessions_link_code
    ON contract_send_sessions(link_code)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_send_sessions_customer_id
    ON contract_send_sessions(customer_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_document_instances (
      id TEXT PRIMARY KEY,
      send_session_id TEXT NOT NULL REFERENCES contract_send_sessions(id) ON DELETE CASCADE,
      template_id TEXT NOT NULL REFERENCES contract_templates(id) ON DELETE RESTRICT,
      template_version INTEGER,
      title_snapshot TEXT,
      required INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      original_pdf_hash TEXT,
      filled_pdf_file_id TEXT,
      filled_pdf_hash TEXT,
      signed_pdf_file_id TEXT,
      signed_pdf_hash TEXT,
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_document_instances_send_session_id
    ON contract_document_instances(send_session_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_document_values (
      id TEXT PRIMARY KEY,
      document_instance_id TEXT NOT NULL REFERENCES contract_document_instances(id) ON DELETE CASCADE,
      field_id TEXT,
      field_key TEXT NOT NULL,
      field_type TEXT NOT NULL,
      value_text TEXT,
      value_file_id TEXT,
      value_hash TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_document_values_document_instance_id
    ON contract_document_values(document_instance_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_confirmation_items (
      id TEXT PRIMARY KEY,
      send_session_id TEXT NOT NULL REFERENCES contract_send_sessions(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      required BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_confirmation_items_send_session_id
    ON contract_confirmation_items(send_session_id)
  `)
  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_confirmation_item_values (
      id TEXT PRIMARY KEY,
      send_session_id TEXT NOT NULL REFERENCES contract_send_sessions(id) ON DELETE CASCADE,
      confirmation_item_id TEXT NOT NULL REFERENCES contract_confirmation_items(id) ON DELETE CASCADE,
      checked BOOLEAN NOT NULL DEFAULT false,
      checked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(send_session_id, confirmation_item_id)
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_confirmation_item_values_send_session_id
    ON contract_confirmation_item_values(send_session_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_send_session_attachments (
      id TEXT PRIMARY KEY,
      send_session_id TEXT NOT NULL REFERENCES contract_send_sessions(id) ON DELETE CASCADE,
      file_id BIGINT NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
      display_filename TEXT NOT NULL,
      mime_type TEXT,
      size_bytes BIGINT,
      content_hash TEXT NOT NULL,
      required BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER NOT NULL DEFAULT 0,
      viewed BOOLEAN NOT NULL DEFAULT false,
      viewed_at TIMESTAMPTZ,
      confirmed BOOLEAN NOT NULL DEFAULT false,
      confirmed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_send_session_attachments_session
    ON contract_send_session_attachments(send_session_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_contract_send_session_attachments_file
    ON contract_send_session_attachments(file_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS contract_send_session_confirmation_field_values (
      id TEXT PRIMARY KEY,
      send_session_id TEXT NOT NULL REFERENCES contract_send_sessions(id) ON DELETE CASCADE,
      template_id TEXT NOT NULL REFERENCES contract_templates(id) ON DELETE CASCADE,
      field_key TEXT NOT NULL,
      value_text TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(send_session_id, template_id, field_key)
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_csscfv_send_session
    ON contract_send_session_confirmation_field_values(send_session_id)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS signature_evidences (
      id TEXT PRIMARY KEY,
      send_session_id TEXT NOT NULL REFERENCES contract_send_sessions(id) ON DELETE CASCADE,
      document_instance_id TEXT REFERENCES contract_document_instances(id) ON DELETE SET NULL,
      identity_session_id TEXT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      provider TEXT NOT NULL DEFAULT 'self_sms',
      level TEXT NOT NULL DEFAULT 'phone_possession',
      target_phone_hash TEXT,
      document_hash TEXT,
      signature_image_hash TEXT,
      signed_pdf_hash TEXT,
      evidence_hash TEXT NOT NULL,
      ip_hash TEXT,
      user_agent TEXT,
      signed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_signature_evidences_send_session_id
    ON signature_evidences(send_session_id)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_signature_evidences_document_instance_id
    ON signature_evidences(document_instance_id)
  `)
  await executor.query(`
    ALTER TABLE signature_evidences
    ADD COLUMN IF NOT EXISTS otp_verified_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE signature_evidences
    ADD COLUMN IF NOT EXISTS values_hash TEXT
  `)
  await executor.query(`
    ALTER TABLE signature_evidences
    ADD COLUMN IF NOT EXISTS document_reference_hash TEXT
  `)
  await executor.query(`
    ALTER TABLE signature_evidences
    ADD COLUMN IF NOT EXISTS signature_file_id TEXT
  `)
  await executor.query(`
    ALTER TABLE signature_evidences
    ADD COLUMN IF NOT EXISTS signed_pdf_file_id TEXT
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_signature_evidences_document_instance_id
    ON signature_evidences(document_instance_id)
    WHERE document_instance_id IS NOT NULL
  `)
}

/**
 * 전역 공통 보험사 설계사이트 마스터 (GA/회사/팀/유저 FK 없음).
 * 최초 빈 테이블일 때만 시드 삽입; 매 부팅 시 업로드 경로를 제외하고 빈·외부 URL·구번들 로고만 보정합니다.
 */
/**
 * 카드 수납 보험사 표준화: insurer_sites(전역 카탈로그) FK 를 additive nullable 로 추가.
 * 원본 insurance_company 텍스트는 그대로 보존. 백필은 별도 스크립트(dry-run 우선)로만 수행.
 */
async function ensureCardPaymentInsurerLinkSchema(executor) {
  await executor.query(`
    ALTER TABLE customer_card_payment_contracts
    ADD COLUMN IF NOT EXISTS insurance_company_id INTEGER NULL
      REFERENCES insurer_sites(id) ON DELETE SET NULL
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS idx_customer_card_payment_contracts_insurer_site
    ON customer_card_payment_contracts(ga_id, insurance_company_id)
  `)
}

async function ensureInsurerSitesSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS insurer_sites (
      id SERIAL PRIMARY KEY,
      category TEXT NOT NULL CHECK (category IN ('non_life', 'life')),
      name TEXT NOT NULL,
      logo_path TEXT NOT NULL DEFAULT '',
      sales_url TEXT NOT NULL DEFAULT '',
      homepage_url TEXT NOT NULL DEFAULT '',
      disclosure_url TEXT NOT NULL DEFAULT '',
      claim_url TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS insurer_sites_active_cat_sort_idx
    ON insurer_sites (is_active, category, sort_order)
  `)

  const countRes = await executor.query(`SELECT COUNT(*)::int AS c FROM insurer_sites`)
  if (countRes.rows[0].c === 0) {
    for (const row of INSURER_SITES_SEED) {
      const logoPath = insurerSiteBundledLogoPath(row.logoFile)
      await executor.query(
        `
        INSERT INTO insurer_sites (
          category, name, logo_path, sales_url, homepage_url, disclosure_url, claim_url, sort_order, is_active
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
        `,
        [
          row.category,
          row.name,
          logoPath,
          row.salesUrl,
          row.homepageUrl,
          row.disclosureUrl ?? '',
          row.claimUrl,
          row.sortOrder,
        ],
      )
    }
    console.log('[initDb] insurer_sites 시드 완료:', INSURER_SITES_SEED.length)
  }

  await ensureMissingInsurerSitesFromSeed(executor)
  await backfillInsurerSiteBundledLogos(executor)
}

/**
 * 시드에만 있고 DB에 없는 보험사 행을 추가한다.
 * (테이블이 이미 채워진 뒤 시드에 회사가 추가된 경우 — 예: 하나생명)
 */
async function ensureMissingInsurerSitesFromSeed(executor) {
  let inserted = 0
  for (const row of INSURER_SITES_SEED) {
    const exists = await executor.query(`SELECT 1 FROM insurer_sites WHERE name = $1 LIMIT 1`, [row.name])
    if (exists.rows.length > 0) continue
    const logoPath = insurerSiteBundledLogoPath(row.logoFile)
    await executor.query(
      `
      INSERT INTO insurer_sites (
        category, name, logo_path, sales_url, homepage_url, disclosure_url, claim_url, sort_order, is_active
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
      `,
      [
        row.category,
        row.name,
        logoPath,
        row.salesUrl,
        row.homepageUrl,
        row.disclosureUrl ?? '',
        row.claimUrl,
        row.sortOrder,
      ],
    )
    inserted += 1
  }
  if (inserted > 0) {
    console.log('[initDb] insurer_sites 시드 누락 행 추가:', inserted)
  }
}

/**
 * 빈 값·외부 URL·구번들 /assets/insurers 만 보정. `/uploads/system/insurers/` 는 유지.
 */
async function backfillInsurerSiteBundledLogos(executor) {
  let touched = 0
  for (const row of INSURER_SITES_SEED) {
    const expected = insurerSiteBundledLogoPath(row.logoFile)
    const r = await executor.query(
      `
      UPDATE insurer_sites
      SET logo_path = $1, updated_at = NOW()
      WHERE name = $2
        AND NOT (logo_path LIKE '/uploads/system/insurers/%')
        AND (
          TRIM(COALESCE(logo_path, '')) = ''
          OR logo_path LIKE 'http://%'
          OR logo_path LIKE 'https://%'
          OR logo_path LIKE '//%'
          OR (
            logo_path LIKE '/assets/insurers/%'
            AND logo_path IS DISTINCT FROM $1
          )
        )
      `,
      [expected, row.name],
    )
    touched += r.rowCount ?? 0
  }
  if (touched > 0) {
    console.log('[initDb] insurer_sites 기본 로고 경로 보정 행 수:', touched)
  }
}

async function seedConsentTemplatesIfNeeded() {
  try {
    const { PDFDocument } = await import('pdf-lib')
    const { consentPutObject } = await import('./lib/consentStorage.js')
    const { DEFAULT_CONSENT_FIELD_LAYOUT, SEEDED_CONSENT_TEMPLATES } = await import(
      './consentSeedData.js'
    )

    const doc = await PDFDocument.create()
    doc.addPage([595.28, 841.89])
    const blank = Buffer.from(await doc.save())

    const gaRow = await pool.query(`SELECT id FROM ga_companies WHERE code = 'YJASSET' LIMIT 1`)
    const seedGaId = gaRow.rows[0]?.id
    if (seedGaId == null) {
      throw new Error('[initDb] consent 시드: YJASSET GA 없음')
    }

    for (const row of SEEDED_CONSENT_TEMPLATES) {
      const exists = await pool.query(
        `SELECT 1 FROM consent_templates WHERE ga_id = $1 AND insurance_company_id = $2 LIMIT 1`,
        [seedGaId, row.insuranceCompanyId],
      )
      if (exists.rows.length > 0) {
        continue
      }
      const key = `consent-templates/${row.id}.pdf`
      await consentPutObject(key, blank, 'application/pdf')
      await pool.query(
        `
        INSERT INTO consent_templates (id, ga_id, insurance_company_id, fax_number, fields, pdf_storage_key)
        VALUES ($1, $2, $3, $4, CAST($5 AS jsonb), $6)
        ON CONFLICT (ga_id, insurance_company_id)
        DO UPDATE SET updated_at = NOW()
        `,
        [row.id, seedGaId, row.insuranceCompanyId, '', JSON.stringify(DEFAULT_CONSENT_FIELD_LAYOUT), key],
      )
    }
    console.log('[initDb] consent_templates 시드 검사 완료')
  } catch (e) {
    console.error('[initDb] consent_templates 시드 실패:', e)
  }
}

const INSURANCE_CLAIM_COMPANY_TYPES = ['life', 'non_life', 'mutual', 'other']
const INSURANCE_CLAIM_DOCUMENT_TYPES = ['claim_form', 'consent_form', 'extra_form']
/** SSOT for insurance_claim_requests.status — legacy init must not re-add a narrower CHECK before case columns exist. */
const INSURANCE_CLAIM_REQUEST_STATUSES = [
  'draft',
  'signature_pending',
  'ready',
  'generated',
  'downloaded',
  'fax_ready',
  'fax_sent',
  'failed',
  'cancelled',
]

/**
 * 보험청구 전용 보험회사 마스터·문서·좌표 스키마.
 * 일반 pdf_templates 와 분리 — 관리자 청구관리 > 보험회사 설정 전용.
 */
export async function ensureInsuranceClaimCompanySchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS insurance_companies (
      id SERIAL PRIMARY KEY,
      company_name TEXT NOT NULL,
      company_type TEXT NOT NULL DEFAULT 'other',
      fax_number TEXT DEFAULT '',
      display_order INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT true,
      memo TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`ALTER TABLE insurance_companies DROP CONSTRAINT IF EXISTS insurance_companies_type_check`)
  await executor.query(`
    ALTER TABLE insurance_companies
    ADD CONSTRAINT insurance_companies_type_check
    CHECK (company_type IN ('life', 'non_life', 'mutual', 'other'))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS insurance_companies_type_order_idx
    ON insurance_companies (company_type, display_order, company_name)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS insurance_company_claim_documents (
      id SERIAL PRIMARY KEY,
      insurance_company_id INTEGER NOT NULL REFERENCES insurance_companies(id) ON DELETE CASCADE,
      document_type TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      file_name TEXT DEFAULT '',
      storage_key TEXT NOT NULL DEFAULT '',
      page_count INTEGER NOT NULL DEFAULT 0,
      source_pdf_metadata JSONB,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE insurance_company_claim_documents
    DROP CONSTRAINT IF EXISTS insurance_company_claim_documents_type_check
  `)
  await executor.query(`
    ALTER TABLE insurance_company_claim_documents
    ADD CONSTRAINT insurance_company_claim_documents_type_check
    CHECK (document_type IN ('claim_form', 'consent_form', 'extra_form'))
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS insurance_company_claim_documents_company_type_uk
    ON insurance_company_claim_documents (insurance_company_id, document_type)
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS insurance_company_claim_document_fields (
      id SERIAL PRIMARY KEY,
      document_id INTEGER NOT NULL REFERENCES insurance_company_claim_documents(id) ON DELETE CASCADE,
      field_key TEXT NOT NULL,
      label TEXT NOT NULL,
      field_type TEXT NOT NULL,
      data_mapping JSONB,
      options JSONB,
      placements JSONB NOT NULL DEFAULT '[]'::jsonb,
      order_index INTEGER NOT NULL DEFAULT 0,
      input_order INTEGER,
      required BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    ALTER TABLE insurance_company_claim_document_fields
    DROP CONSTRAINT IF EXISTS insurance_company_claim_document_fields_type_check
  `)
  await executor.query(`
    ALTER TABLE insurance_company_claim_document_fields
    ADD CONSTRAINT insurance_company_claim_document_fields_type_check
    CHECK (field_type IN ('text', 'textarea', 'checkbox', 'radio', 'signature'))
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS insurance_company_claim_document_fields_doc_key_uk
    ON insurance_company_claim_document_fields (document_id, field_key)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS insurance_company_claim_document_fields_doc_order_idx
    ON insurance_company_claim_document_fields (document_id, COALESCE(input_order, order_index))
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS insurance_claim_requests (
      id SERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE RESTRICT,
      customer_id INTEGER NULL REFERENCES customers(id) ON DELETE SET NULL,
      insurance_company_id INTEGER NOT NULL REFERENCES insurance_companies(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'draft',
      insured_snapshot JSONB NOT NULL,
      contractor_snapshot JSONB NULL,
      contractor_same_as_insured BOOLEAN NOT NULL DEFAULT true,
      claim_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      payment_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      signature_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      selected_customer_attachment_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      additional_attachment_metadata JSONB NOT NULL DEFAULT '[]'::jsonb,
      generated_document_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      source_claim_request_id INTEGER NULL REFERENCES insurance_claim_requests(id) ON DELETE SET NULL,
      created_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS ga_id INTEGER`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS customer_id INTEGER NULL`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS insurance_company_id INTEGER`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft'`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS insured_snapshot JSONB`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS contractor_snapshot JSONB`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS contractor_same_as_insured BOOLEAN NOT NULL DEFAULT true`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS claim_data JSONB NOT NULL DEFAULT '{}'::jsonb`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS payment_data JSONB NOT NULL DEFAULT '{}'::jsonb`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS signature_data JSONB NOT NULL DEFAULT '{}'::jsonb`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS selected_customer_attachment_ids JSONB NOT NULL DEFAULT '[]'::jsonb`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS additional_attachment_metadata JSONB NOT NULL DEFAULT '[]'::jsonb`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS generated_document_metadata JSONB NOT NULL DEFAULT '{}'::jsonb`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS source_claim_request_id INTEGER NULL`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS created_by TEXT NULL`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS deleted_by TEXT NULL`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
  await executor.query(`CREATE INDEX IF NOT EXISTS insurance_claim_requests_ga_created_idx ON insurance_claim_requests (ga_id, created_at DESC)`)
  await executor.query(`CREATE INDEX IF NOT EXISTS insurance_claim_requests_customer_created_idx ON insurance_claim_requests (customer_id, created_at DESC)`)
  await executor.query(`CREATE INDEX IF NOT EXISTS insurance_claim_requests_source_idx ON insurance_claim_requests (source_claim_request_id)`)

  await ensureUserIdColumnIsText(executor, {
    tableName: 'insurance_claim_requests',
    columnNames: ['created_by', 'deleted_by'],
  })

  await ensureOptionalUserForeignKey(executor, {
    tableName: 'insurance_claim_requests',
    columnName: 'created_by',
    constraintName: 'insurance_claim_requests_created_by_fkey',
    validateSeparately: true,
  })
  await ensureOptionalUserForeignKey(executor, {
    tableName: 'insurance_claim_requests',
    columnName: 'deleted_by',
    constraintName: 'insurance_claim_requests_deleted_by_fkey',
    validateSeparately: true,
  })

  await ensureFaxSchema(executor)
  if (process.env.LGFAX_SCHEMA_ENABLED === 'true') {
    await ensureLguplusFaxSchema(executor)
  }
  await executor.query(`
    CREATE TABLE IF NOT EXISTS insurance_claim_cases (
      id SERIAL PRIMARY KEY,
      ga_id INTEGER NOT NULL REFERENCES ga_companies(id) ON DELETE RESTRICT,
      customer_id INTEGER NULL REFERENCES customers(id) ON DELETE SET NULL,
      created_by TEXT NULL,
      entry_type TEXT NOT NULL DEFAULT 'new',
      source_case_id INTEGER NULL REFERENCES insurance_claim_cases(id) ON DELETE SET NULL,
      source_request_id INTEGER NULL REFERENCES insurance_claim_requests(id) ON DELETE SET NULL,
      customer_claim_request_id BIGINT NULL REFERENCES customer_claim_requests(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      common_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ NULL,
      deleted_by TEXT NULL
    )
  `)
  await executor.query(`
    ALTER TABLE insurance_claim_cases
    DROP CONSTRAINT IF EXISTS insurance_claim_cases_entry_type_check
  `)
  await executor.query(`
    ALTER TABLE insurance_claim_cases
    ADD CONSTRAINT insurance_claim_cases_entry_type_check
    CHECK (entry_type IN ('new', 'reclaim', 'customer_app'))
  `)
  await executor.query(`
    ALTER TABLE insurance_claim_cases
    DROP CONSTRAINT IF EXISTS insurance_claim_cases_status_check
  `)
  await executor.query(`
    ALTER TABLE insurance_claim_cases
    ADD CONSTRAINT insurance_claim_cases_status_check
    CHECK (status IN ('draft', 'signature_pending', 'ready', 'generated', 'cancelled'))
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS insurance_claim_cases_ga_created_idx
    ON insurance_claim_cases (ga_id, created_at DESC)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS insurance_claim_cases_customer_created_idx
    ON insurance_claim_cases (customer_id, created_at DESC)
  `)
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS insurance_claim_cases_customer_app_request_uk
    ON insurance_claim_cases (customer_claim_request_id)
    WHERE deleted_at IS NULL AND entry_type = 'customer_app' AND customer_claim_request_id IS NOT NULL
  `)

  await ensureUserIdColumnIsText(executor, {
    tableName: 'insurance_claim_cases',
    columnNames: ['created_by', 'deleted_by'],
  })
  await ensureOptionalUserForeignKey(executor, {
    tableName: 'insurance_claim_cases',
    columnName: 'created_by',
    constraintName: 'insurance_claim_cases_created_by_fkey',
    validateSeparately: true,
  })
  await ensureOptionalUserForeignKey(executor, {
    tableName: 'insurance_claim_cases',
    columnName: 'deleted_by',
    constraintName: 'insurance_claim_cases_deleted_by_fkey',
    validateSeparately: true,
  })

  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS case_id INTEGER NULL`)
  await executor.query(`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'insurance_claim_requests_case_id_fkey'
      ) THEN
        ALTER TABLE insurance_claim_requests
        ADD CONSTRAINT insurance_claim_requests_case_id_fkey
        FOREIGN KEY (case_id) REFERENCES insurance_claim_cases(id) ON DELETE SET NULL;
      END IF;
    END $$
  `)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS company_overrides JSONB NOT NULL DEFAULT '{}'::jsonb`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS signed_content_hash TEXT NULL`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS fax_number TEXT NULL`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS fax_number_source TEXT NULL`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS fax_confirmed_at TIMESTAMPTZ NULL`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS fax_status TEXT NOT NULL DEFAULT 'not_ready'`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS download_log JSONB NOT NULL DEFAULT '[]'::jsonb`)
  await executor.query(`ALTER TABLE insurance_claim_requests ADD COLUMN IF NOT EXISTS resend_of_request_id INTEGER NULL`)
  await executor.query(`CREATE INDEX IF NOT EXISTS insurance_claim_requests_case_id_idx ON insurance_claim_requests (case_id)`)
  await executor.query(`ALTER TABLE insurance_claim_requests DROP CONSTRAINT IF EXISTS insurance_claim_requests_status_check`)
  const claimRequestStatusInList = INSURANCE_CLAIM_REQUEST_STATUSES.map((s) => `'${s}'`).join(', ')
  await executor.query(`
    ALTER TABLE insurance_claim_requests
    ADD CONSTRAINT insurance_claim_requests_status_check
    CHECK (status IN (${claimRequestStatusInList}))
  `)
  await executor.query(`
    ALTER TABLE insurance_claim_requests
    DROP CONSTRAINT IF EXISTS insurance_claim_requests_fax_status_check
  `)
  await executor.query(`
    ALTER TABLE insurance_claim_requests
    ADD CONSTRAINT insurance_claim_requests_fax_status_check
    CHECK (fax_status IN ('not_ready', 'pending', 'sending', 'sent', 'failed'))
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS insurance_claim_sign_links (
      id SERIAL PRIMARY KEY,
      case_id INTEGER NOT NULL REFERENCES insurance_claim_cases(id) ON DELETE CASCADE,
      request_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      signer_role TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      verify_failures INTEGER NOT NULL DEFAULT 0,
      verified_at TIMESTAMPTZ NULL,
      completed_at TIMESTAMPTZ NULL,
      revoked_at TIMESTAMPTZ NULL,
      created_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS insurance_claim_sign_links_case_id_idx
    ON insurance_claim_sign_links (case_id)
  `)
  await ensureOptionalUserForeignKey(executor, {
    tableName: 'insurance_claim_sign_links',
    columnName: 'created_by',
    constraintName: 'insurance_claim_sign_links_created_by_fkey',
    validateSeparately: true,
  })
}

export { INSURANCE_CLAIM_COMPANY_TYPES, INSURANCE_CLAIM_DOCUMENT_TYPES }
