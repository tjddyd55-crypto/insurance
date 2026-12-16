export async function ensureFaxSchema(db) {
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS fax_settings(id int PRIMARY KEY CHECK(id=1), config jsonb NOT NULL DEFAULT '{}')`,
    `INSERT INTO fax_settings(id) VALUES(1) ON CONFLICT DO NOTHING`,
    `CREATE TABLE IF NOT EXISTS fax_audit(id bigserial PRIMARY KEY,actor text NOT NULL,action text NOT NULL,details jsonb NOT NULL,created_at timestamptz DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS fax_jobs(
 id uuid PRIMARY KEY,batch uuid NOT NULL,ga_id int NOT NULL,actor text NOT NULL,customer_id int NOT NULL,
 case_id int NOT NULL,request_id int NOT NULL,company_id int NOT NULL,company text NOT NULL,
 revision text NOT NULL,file_hash text NOT NULL,file_key text NOT NULL,pages int NOT NULL CHECK(pages>0),recipient text NOT NULL,
 provider text NOT NULL,provider_id text,scenario text NOT NULL,unit numeric(20,0) NOT NULL,attempt text NOT NULL,
 status text NOT NULL DEFAULT 'QUEUED',sent int NOT NULL DEFAULT 0,reason text,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),completed_at timestamptz,
 UNIQUE(request_id,revision,attempt))`,
    `CREATE INDEX IF NOT EXISTS fax_jobs_owner ON fax_jobs(ga_id,actor,case_id,created_at)`,
    `CREATE INDEX IF NOT EXISTS fax_jobs_pending ON fax_jobs(status,updated_at) WHERE completed_at IS NULL`,
    `CREATE TABLE IF NOT EXISTS fax_ledger(job uuid PRIMARY KEY REFERENCES fax_jobs(id),sent int NOT NULL,billable int NOT NULL,estimated numeric(24,0) NOT NULL,confirmed numeric(24,0),user_charge numeric(24,0) NOT NULL DEFAULT 0,created_at timestamptz DEFAULT now())`,
    `ALTER TABLE fax_jobs ADD COLUMN IF NOT EXISTS provider_status text`,
    `ALTER TABLE fax_jobs ADD COLUMN IF NOT EXISTS billing_status text DEFAULT 'UNCONFIRMED'`,
    `ALTER TABLE fax_jobs ADD COLUMN IF NOT EXISTS last_event_at timestamptz`,
    `ALTER TABLE fax_jobs ADD COLUMN IF NOT EXISTS retry_of uuid`,
    `ALTER TABLE fax_jobs ADD COLUMN IF NOT EXISTS auto_retry int NOT NULL DEFAULT 0`,
    `ALTER TABLE fax_jobs ADD COLUMN IF NOT EXISTS next_retry_at timestamptz`,
    `ALTER TABLE fax_jobs ADD COLUMN IF NOT EXISTS failure_notified_at timestamptz`,
    `CREATE INDEX IF NOT EXISTS fax_jobs_next_retry ON fax_jobs(next_retry_at) WHERE status='QUEUED' AND next_retry_at IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS fax_webhook_events(
 event_id text PRIMARY KEY,provider text NOT NULL,fax_id text NOT NULL,event_type text NOT NULL,
 occurred_at timestamptz,received_at timestamptz NOT NULL DEFAULT now())`,
  ])
    await db.query(sql)
}
