# Backup and Recovery Runbook — NORUS QUOTEFLOW

> **Purpose:** Protect tenant procurement data, quotation files, and schema integrity across staging and production through verified backups, tested rollbacks, and durable storage recovery.
> **Critical Rule:** Never execute DDL (`drizzle/0000`–`0004` or future migrations) against staging or production Cloud SQL without first taking and verifying a recent backup/snapshot (`--confirm-backup-id=<ID>`) and obtaining explicit change authorization.

---

## 1. Prerequisites & Responsible Roles

- **Prerequisites:** GCP Cloud SQL Admin / Backup Operator role (for `gcloud sql backups`), S3/R2 bucket versioning/lifecycle access, and migration CLI connectivity via Cloud SQL Auth Proxy or authorized bastion.
- **Responsible Roles:** Database / Infrastructure Owner (snapshots, PITR, migration/rollback execution) + Application On-Call Engineer (traffic pause, outbox inspection, `/api/health/ready` verification).

---

## 2. Backup Baseline Requirements

| Asset | Required Protection | Verification Method |
| :--- | :--- | :--- |
| **Cloud SQL PostgreSQL** | Automated daily backups + **7-day Point-in-Time Recovery (PITR)** enabled; on-demand backup (`gcloud sql backups create`) before every schema migration or release cutover | `gcloud sql instances describe <INSTANCE>` confirms `backupConfiguration.enabled=true` & `pointInTimeRecoveryEnabled=true`; list backups before migration |
| **Private S3 / R2 Bucket** | Bucket versioning enabled; soft-delete / lifecycle transition policy on non-current object versions (`>= 30 days`) | Verify bucket versioning status and confirm `storage_deletion_outbox` cleans deleted objects deliberately |
| **Secrets & Env Config** | Versioned in Google Secret Manager (retain `N-1` active versions briefly during rotation) | Inspect Secret Manager versions without printing secret values |

---

## 3. Pre-Migration Safe Execution Procedure (`server/migrationRunner.ts`)

`npm run db:migrate:schema` (`scripts/apply-pg-migrations.ts`) enforces target guards (`--target=staging` / `--target=production --confirm-production`), backup confirmation (`--confirm-backup-id=<BACKUP_ID>`), advisory lock `739104285109`, SHA-256 `public.schema_migrations` ledger checks, and read-only `--dry-run` planning:

1. **Take & Verify On-Demand Snapshot:**
   - Run `gcloud sql backups create --instance=<INSTANCE> --description="pre-migration-<YYYYMMDD>"` and wait for status `SUCCESSFUL`. Record the exact `<BACKUP_ID>`.
2. **Inspect Status & Run Non-Mutating Dry-Run Plan:**
   ```bash
   npm run db:migrate:schema -- --status --target=staging
   npm run db:migrate:schema -- --dry-run --target=staging
   ```
   - `--dry-run` inspects `public.schema_migrations` + structural database objects without writing DDL or ledger rows, previews read-only `0001` tenant-integrity checks (`drizzle/0001_tenant_integrity_preflight.sql`), and lists rollback limitations (`0000` irreversible; `0002`–`0004` destructive).
   - If upgrading an existing DB created before `schema_migrations` tracking where `0000` tables already exist cleanly, run `--baseline=0000 --target=staging --confirm-backup-id=<BACKUP_ID>` first.
3. **Apply Migrations Atomically (`0000`–`0004`):**
   ```bash
   # Staging:
   npm run db:migrate:schema -- --apply --target=staging --confirm-backup-id=<BACKUP_ID>
   # Production (requires explicit --confirm-production as well):
   npm run db:migrate:schema -- --apply --target=production --confirm-production --confirm-backup-id=<BACKUP_ID>
   ```
   - `--target=staging` automatically refuses execution if `SQL_HOST`, `SQL_DB_NAME`, `APP_URL`, `S3_BUCKET`, or `DEPLOY_ENV` contains production markers.
4. **Post-Migration Verification:**
   - Run `npm run db:migrate:schema -- --status --target=staging` to verify clean `applied` parity across `0000`–`0004` and zero blocking issues.
   - Confirm `GET /api/health/ready` returns `200` (`database.ok: true`).

---

## 4. Schema Rollback Procedure & Limitations (`0004` → `0003` → `0002` → `0001`)

> **Rollback Limitations & Data-Loss Warnings:**
> - **`0000` (`0000_illegal_major_mapleleaf`):** **Non-reversible baseline** — no automated rollback script exists; recovery requires snapshot/PITR restore.
> - **`0004` (`0004_supplier_archival_and_audit_index`):** **Destructive data loss** — drops `suppliers.is_active`, `suppliers.archived_at`, `suppliers_org_active_idx`, and `audit_logs_org_created_id_idx`, discarding supplier archival status.
> - **`0003` (`0003_storage_deletion_outbox`):** **Destructive data loss** — drops `storage_deletion_outbox` and all pending/failed retry entries.
> - **`0002` (`0002_usage_quotas_and_tokens`):** **Destructive data loss** — drops `organization_monthly_usage`, `ai_extraction_reservations`, `ai_token_usage_logs`, and `organizations.plan_tier` / override columns.
> - **`0001` (`0001_tenant_integrity`):** Drops SQL-layer composite tenant FKs and per-org unique supplier indexes (preserves row data, but removes DB-level cross-org enforcement until re-applied).
> **Export or verify backup BEFORE rolling back `0002`–`0004` if customer state must be preserved.**

1. **Drain / Halt Writes:** Route Cloud Run traffic to a maintenance page or scale down workers so new writes stop during DDL rollback.
2. **Execute Consolidated Rollback:**
   ```bash
   # Staging example:
   npm run db:migrate:schema -- --rollback-to=<0003|0002|0001|0000> --confirm-destructive-rollback --target=staging --confirm-backup-id=<BACKUP_ID>
   ```
   *(Or via manual `psql -v ON_ERROR_STOP=1` in strict reverse order: `drizzle/0004_supplier_archival_and_audit_index_rollback.sql` → `0003_storage_deletion_outbox_rollback.sql` → `0002_usage_quotas_and_tokens_rollback.sql` → `0001_tenant_integrity_rollback.sql`.)*
3. **Roll Back Application Revision:** Route `100%` Cloud Run traffic to the matching prior container revision.
4. **Verify Outcome:** Confirm `/api/health/ready` returns `200` and core login + RFQ reads succeed.

---

## 5. Point-in-Time Recovery (PITR) & Snapshot Restore Procedure

Use PITR only for accidental destructive data loss, corrupted writes, or failed recovery that schema rollback cannot undo cleanly:

1. **Identify Recovery Timestamp:** Determine the exact UTC timestamp immediately prior to the bad event using Cloud Logging (`X-Request-Id` / `audit_logs.created_at`).
2. **Clone to a New Instance First (Recommended Safe Recovery):**
   - Restore backup/PITR into a **new Cloud SQL clone instance** (`gcloud sql instances clone <SOURCE> <CLONE_NAME> --point-in-time=<RFC3339_UTC>`) rather than blindly overwriting the primary instance.
   - Verify recovered tables, `audit_logs`, `quotations`, and `stored_documents` keys on the clone.
3. **Reconcile Object Storage Consistency (`stored_documents` vs S3/R2):**
   - Inspect `storage_deletion_outbox` (`status IN ('pending', 'failed_permanent')`) to check whether any object deletions completed in S3/R2 after the PITR timestamp.
   - If bucket versioning is enabled, restore any needed non-current object versions matching recovered `stored_documents.storage_key` values.
4. **Cut Over Application:** Point `SQL_HOST` / Secret Manager to the verified restored instance, restart/redeploy Cloud Run, and run `/api/health/ready`.

---

## 6. Durable Storage Deletion Outbox Recovery (`0003`)

`storage_deletion_outbox` (`server/storageDeletionOutbox.ts`) ensures quotation/document deletions never silently leave orphaned S3/R2 objects when object storage returns transient `5xx`/`429` errors:

- **Retry Behavior:** `runScheduledMaintenance()` (via `MAINTENANCE_INTERVAL_MINUTES` or `npm run ops:maintenance`) processes due `pending` rows with exponential backoff (`60s` up to `60m`) up to `MAX_STORAGE_DELETE_ATTEMPTS = 10`.
- **Safety Guards Built In:** Refuses to delete keys outside `orgs/<organizationId>/` and refuses to delete any key still referenced in `stored_documents` (marks `failed_permanent` and logs `storage_deletion_permanent_failure`).
- **Operator Recovery for `failed_permanent` Rows:**
  1. Query `SELECT id, organization_id, stored_document_id, storage_key, attempt_count, last_error FROM storage_deletion_outbox WHERE status = 'failed_permanent';`
  2. Verify whether the referenced `stored_documents` row still exists or if the S3/R2 credentials/permissions caused the failure.
  3. After fixing underlying S3 permissions/connectivity, reset legitimate orphaned rows to retry safely (`UPDATE storage_deletion_outbox SET status = 'pending', attempt_count = 0, next_retry_at = NOW(), last_error = NULL WHERE id = '<OUTBOX_ID>';`) and run `npm run ops:maintenance`.

---

## 7. Staging Restore Drill (Mandatory Before Public Launch / Pilot Cutover)

- Before exiting controlled staging / opening paid commercial launch, execute at least one timed restore drill into a **disposable clone Cloud SQL instance** (`0000`–`0004` + PITR clone), verify document read integrity against staging S3 versioning, and record actual **RTO** and **RPO** timings in operational logs.
