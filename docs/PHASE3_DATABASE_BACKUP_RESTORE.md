# NORUS QUOTEFLOW — Phase 3 Database Backup, Recovery & Verification Plan (Phase 3A Corrected)

**Engine:** PostgreSQL 16 (21 Application Tables + `public.schema_migrations` Ledger)  
**Migration Baseline:** `drizzle/0000`–`drizzle/0004` (`server/migrationRunner.ts`, advisory lock `739104285109`)  

---

## 1. Environment-Tiered Recovery Objectives & SLA Boundaries (Aligned with Phase 3A)

| Environment / Machine Class | Cloud SQL / Neon Tier | Uptime SLA | RPO Target | RTO Target | Backup & PITR Configuration |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Synthetic Staging** | **Neon Free** (`aws-ap-southeast-1`) | None | `<= 6 hours` | `<= 30 min` | 6-hour continuous restore history (`1 GB` cap); named manual snapshots prior to DDL. |
| **Parity Staging** *(Non-Customer)* | **Cloud SQL `db-f1-micro` / `db-g1-small`** (`asia-south1`) | **None (Shared-core excluded from SLA)** | `<= 5 min` WAL | `<= 45 min` | Daily automated backup (20:30 UTC / 02:00 IST) + 7-day PITR (`~$0.08/GB-mo`). |
| **Controlled Pilot (Zonal Dedicated Beta)** | **Cloud SQL `db-custom-1-3840` Zonal** (`asia-south1`) | **No Regional HA SLA** *(dedicated CPU)* | `<= 5 min` WAL | `<= 30–45 min` | Daily automated backups (7–14d retention) + continuous WAL PITR + pre-migration snapshots. |
| **SLA-Backed Paid Pilot & Production** | **Cloud SQL `db-custom-1-3840` / `2-7680`+ Regional HA** (`asia-south1`) | **99.95% SLA** *(Enterprise HA)* | **Near-zero (`<= 5 min` WAL)** | **< 2 min failover** / `<= 30 min` clone | Regional synchronous standby replica + 14–30d automated backups + PITR + Deletion Protection **ENABLED**. |

> **Object Storage Synchronization Requirement:** Database PITR restores cannot recover deleted files unless bucket **Object Versioning** is enabled (`R2` or `GCS asia-south1`) with non-current version retention `>= 30–60 days`.

---

## 2. Pre-Migration Backup & Direct-Session Lock Rules

1. **Advisory Lock & Pooler Rule (`E.6`):** Both `migrationRunner.ts` (`739104285109`) and `maintenance.ts` (`842910384721`) use PostgreSQL **session-level** advisory locks. When running against **Neon**, always pass the **direct (non-`-pooler`) hostname** to `db:migrate:schema` and `ops:maintenance` so PgBouncer transaction pooling does not drop/split session locks. Against **Cloud SQL Auth Proxy**, native PostgreSQL sessions support advisory locks directly.
2. **Mandatory Pre-Migration Snapshot:**
   ```bash
   gcloud sql backups create \
     --instance=<INSTANCE_NAME> \
     --description="pre-migrate-$(date -u +%Y%m%dT%H%M%SZ)"
   ```
3. **Read-Only Status & Dry-Run Before Apply:**
   ```bash
   npm run db:migrate:schema -- --status --target=staging
   npm run db:migrate:schema -- --dry-run --target=staging
   npm run db:migrate:schema -- --apply --target=staging --confirm-backup-id=<BACKUP_ID>
   ```
4. **Verify Connection Ceiling (`E.5`):** Confirm Cloud Run `max_instances * SQL_POOL_MAX + 10` does not exceed `80%` of target instance `max_connections` (`25` on `db-f1-micro`, `50` on `db-g1-small`, `100` on `db-custom-1-3840`).

---

## 3. Reproducible Synthetic-Data PITR Restore Drill Runbook (`Workstream 7 / E.7 / GATE-14`)

> **Execution Boundary:** Execute **ONLY** after staging infrastructure is provisioned with **synthetic non-customer data**. **Do NOT execute cloud provisioning or restore commands during local Phase 3B prep.**

### 3.1 Preconditions
1. Staging instance is populated strictly with **synthetic test fixtures** (zero real GSTINs, quotes, or customer emails).
2. Continuous PITR WAL logging (`gcloud sql instances patch --enable-point-in-time-recovery` or Neon restore history) is active for at least `15` minutes prior to drill start.
3. Private storage bucket (`R2` or `GCS asia-south1`) has **Object Versioning** enabled.
4. Operator holds `roles/cloudsql.editor` (staging project only) and a **direct (non-`-pooler`)** PostgreSQL diagnostic endpoint for running `npm run db:migrate:schema -- --status --target=staging`.
5. Target clone identifier (`<DRILL_CLONE_INSTANCE>`) includes `-pitr-drill-YYYYMMDD` and is strictly distinct from both staging primary and production instances (`docs/PHASE3_STAGING_READINESS_AUDIT.md`).

### 3.2 Step-by-Step PITR Restore Drill Procedure
1. **Record Baseline (`T0`) & Seed Synthetic Verification Marker:**
   - Capture UTC timestamp `T0=$(date -u +%Y-%m-%dT%H:%M:%SZ)` after verifying an existing synthetic org (`org-drill-synth`), 2 suppliers, 1 RFQ (`DRILL-RFQ-001`), 1 uploaded PDF (`stored_documents` + object key `orgs/...`), 1 extracted quotation (`DRILL-QUO-001`), and 1 award allocation.
   - Record row counts (`quotations`, `stored_documents`, `audit_logs`) and the synthetic object storage key + SHA-256 checksum.
2. **Wait & Simulate Logical Data Loss (`T1 = T0 + 2 min`):**
   - Wait `>= 120 seconds` so WAL advances cleanly beyond `T0`.
   - Record `T1=$(date -u +%Y-%m-%dT%H:%M:%SZ)` and simulate accidental operator/script deletion of `DRILL-QUO-001` (and process outbox deletion so the object becomes a non-current version in versioned object storage).
   - Confirm `DRILL-QUO-001` is absent on the staging primary DB (`COUNT(*) = 0`).
3. **Start Drill Clock (`T_drill_start`) & Restore to Isolated PITR Target:**
   - **Option A — Cloud SQL (`asia-south1`):**
     ```bash
     T_DRILL_START=$(date -u +%s)
     gcloud sql instances clone <SOURCE_STAGING_INSTANCE> <DRILL_CLONE_INSTANCE> \
       --point-in-time="${T0}"
     ```
   - **Option B — Neon Staging:** Create an isolated point-in-time restore branch at `${T0}` via Neon API/Console (`drill-pitr-${T0}`) and copy the **direct** (non-`-pooler`) endpoint.
4. **Restore Non-Current Object Version in Versioned Storage (Non-Destructive Verification):**
   - Verify the deleted object's non-current version ID (`VersionId` in R2 / generation ID in GCS) still exists and copy/restore it either into a scratch verification prefix or into a fresh drill verification test bucket matching the cloned DB's `stored_documents.storage_key`. Confirm SHA-256 matches Step 1.
5. **Run Read-Only Structural & Tenant Integrity Suite Against `<DRILL_CLONE_INSTANCE>`:**
   - Execute all SQL checks in **Section 4** (against direct endpoint, read-only).
   - Execute `npm run db:migrate:schema -- --status --target=staging` pointed at `<DRILL_CLONE_INSTANCE>` (`healthy: true`, `5` applied migrations).
6. **Application & Signed Document Recovery Validation:**
   - Verify recovered synthetic records exist on the restored DB:
     ```sql
     SELECT id, rfq_id, document_id, verification_status
     FROM public.quotations
     WHERE quote_reference = 'DRILL-QUO-001';
     ```
   - Point an isolated staging verification container (or temporary local tunnel with synthetic env) read-only at `<DRILL_CLONE_INSTANCE>` and verify:
     1. `GET /api/health/ready` returns HTTP `200` (`status: "ready"`, `database: "ok"`, `storage: "ok"`).
     2. Fetching `GET /api/documents/<docId>/signed-url` and performing signed `GET` returns the PDF payload whose SHA-256 matches Step 1 (`T0`).
   - Record `T_app_ready=$(date -u +%s)`.

### 3.3 RPO & RTO Measurement & Pass Thresholds
- **Measured RPO:** `RPO_actual = (T0_target_restore_ts - last_committed_tx_before_T0)` — confirm `DRILL-QUO-001` and all synthetic rows committed prior to `T0` are recovered with **0 missing parent/child links** (`<= 5 min` WAL target for Cloud SQL; `<= 6h` for Neon Free).
- **Measured RTO:** `RTO_actual_min = (T_app_ready - T_drill_start) / 60` — must meet tier SLA/SLO ceiling (`<= 30–45 min` for Zonal/Staging clone; `< 2 min` automatic failover for Regional HA).

### 3.4 Mandatory Cleanup After Drill Sign-Off
1. Confirm `<DRILL_CLONE_INSTANCE>` matches no active service environment variables.
2. Destroy isolated clone immediately so idle billing stops:
   ```bash
   gcloud sql instances delete <DRILL_CLONE_INSTANCE> --quiet
   ```
   *(Or delete the Neon PITR drill branch + any temporary drill verification object copy).*

---

## 4. Read-Only Post-Restore SQL Verification Suite

```sql
-- 1. Verify Migration Ledger (0000..0004)
SELECT version, name, LEFT(checksum_sha256, 12) AS sha_prefix, applied_at, execution_ms
FROM public.schema_migrations
ORDER BY version;

-- 2. Verify All 22 Expected Tables Exist
SELECT expected.tbl_name, (to_regclass('public.' || expected.tbl_name) IS NOT NULL) AS exists_flag
FROM (VALUES
  ('schema_migrations'), ('users'), ('organizations'), ('organization_memberships'),
  ('invitations'), ('sessions'), ('suppliers'), ('catalog_items'), ('price_history'),
  ('rfqs'), ('rfq_items'), ('stored_documents'), ('quotations'), ('quotation_lines'),
  ('awards'), ('award_allocations'), ('audit_logs'), ('rate_limit_buckets'),
  ('organization_monthly_usage'), ('ai_extraction_reservations'),
  ('ai_token_usage_logs'), ('storage_deletion_outbox')
) AS expected(tbl_name)
ORDER BY expected.tbl_name;

-- 3. Verify Composite Tenant FKs (0001) Are Validated
SELECT conname, conrelid::regclass AS table_name, convalidated
FROM pg_constraint
WHERE contype = 'f'
  AND connamespace = 'public'::regnamespace
  AND conname LIKE '%_org_%_fk'
ORDER BY table_name, conname;

-- 4. Verify Zero Cross-Tenant Orphans or Unresolved Dangling Document Refs
SELECT
  (SELECT COUNT(*) FROM public.quotations q JOIN public.rfqs r ON r.id = q.rfq_id WHERE q.organization_id <> r.organization_id) AS cross_org_quotes,
  (SELECT COUNT(*) FROM public.quotations q LEFT JOIN public.stored_documents d ON d.id = q.document_id WHERE q.document_id IS NOT NULL AND d.id IS NULL) AS dangling_doc_refs,
  (SELECT COUNT(*) FROM public.storage_deletion_outbox WHERE status IN ('pending', 'failed')) AS pending_outbox_deletions;
```

**Pass Criteria:** `5` applied migrations (`0000`–`0004`), `22` existing tables, all `_org_*_fk` constraints `convalidated = true`, `cross_org_quotes = 0`, and `dangling_doc_refs = 0`.

---

## 5. Drill Sign-Off Evidence Template (Complete Before Pilot Promotion)

| Field | Recorded Drill Value |
| :--- | :--- |
| **Drill Date (UTC)** | `YYYY-MM-DDTHH:MM:SSZ` *(Pending live staging provisioning)* |
| **Operator** | `<operator_name>` |
| **Source Instance / Storage Tier** | `<staging_instance_id>` / `<R2_or_GCS_bucket>` |
| **Baseline Timestamp (`T0`) & Loss Timestamp (`T1`)** | `T0=...` / `T1=...` |
| **Clone / Branch Identifier** | `<DRILL_CLONE_INSTANCE>` |
| **SQL Integrity Suite (`Sec 4`)** | `PASS / FAIL` (`5` migrations, `22` tables, `0` orphans) |
| **Versioned Object SHA-256 Recovery Check** | `PASS / FAIL` |
| **Signed URL `/api/health/ready` + PDF Fetch Check** | `PASS / FAIL` |
| **Measured RPO / Measured RTO** | `___ sec` / `___ min` |
| **Drill Clone Deleted Cleanup Confirmed** | `YES / NO` |
| **Gate Decision (`GATE-14`)** | **`OPEN` *(Execute on provisioned synthetic staging)*** |

