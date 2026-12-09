# NORUS QUOTEFLOW — Phase 3 Database Backup, Recovery & Verification Plan

**Engine:** PostgreSQL 16 (21 Application Tables + `public.schema_migrations` Ledger)  
**Migration Baseline:** `drizzle/0000` through `drizzle/0004` (`server/migrationRunner.ts`, advisory lock `739104285109`)  

---

## 1. Recovery Objectives & Managed Backup Policy

| Environment / Architecture | RPO Target | RTO Target | Automated Backup Policy | Point-in-Time Recovery (PITR) |
| :--- | :---: | :---: | :--- | :--- |
| **Staging — Option A: Neon Free (`aws-ap-southeast-1`)** | `<= 6 hours` (history window) | `<= 30 min` (recreate/branch) | Continuous branch snapshots within free 6-hour history limit | **6 hours** on Free tier; **7 days** on Neon Launch (`$0.20/GB-mo`); **30 days** on Scale |
| **Staging / Pilot — Option B: Cloud SQL PG 16 (`db-f1-micro` / `db-g1-small`, Mumbai)** | **Near-zero WAL (`<= 5 min`)** | `<= 45 min` | Daily automated backup (02:00 IST / 20:30 UTC off-peak) + 7-day retention | **Enabled (7 days continuous WAL transaction log)** (`~$0.08/GB-mo`) |
| **Production — Cloud SQL PG 16 (Regional HA, Mumbai)** | **Near-zero WAL (`<= 5 min`)** | `<= 15–30 min` (HA failover `< 2 min`; PITR clone `<= 30 min`) | Daily automated backups, **14–30 days** retention + manual pre-migration snapshot + weekly cross-region backup copy (optional) | **Enabled (7–14+ days continuous WAL)**; Deletion Protection **ENABLED** |

> **Backup Reality Check:** Database backups alone are insufficient if private quotation files in R2/GCS are out of sync. Production buckets **must enable Object Versioning** (with a non-current version retention lifecycle rule of e.g. 30–60 days) so PITR database restores can align cleanly with `stored_documents.storage_key` pointers.

---

## 2. Pre-Migration Backup & Safe Rollout Discipline

Every schema migration on Staging or Production (`0000`–`0004` or future `0005+`) MUST follow this sequence:

1. **Block Overlapping Maintenance:** Confirm no active `ops:maintenance` job is mutating tables (and keep `MAINTENANCE_INTERVAL_MINUTES=0`).
2. **Capture Mandatory Manual On-Demand Backup / Snapshot Before Any DDL:**
   - **Cloud SQL:**
     ```bash
     gcloud sql backups create \
       --instance=<INSTANCE_NAME> \
       --description="pre-migrate-$(date -u +%Y%m%dT%H%M%SZ)"
     ```
   - **Neon:** Create an explicit named branch snapshot before running `--apply`.
3. **Run Read-Only Preflight & Dry-Run First:**
   ```bash
   # Uses TARGET_ENV guard to prevent accidental production targeting from staging scripts
   npm run db:migrate:schema -- --status --target=staging
   npm run db:migrate:schema -- --dry-run --target=staging
   ```
   *(For existing datasets upgrading past `0001`, `server/migrationRunner.ts` automatically executes `drizzle/0001_tenant_integrity_preflight.sql` inside the migration check to surface any cross-tenant orphan rows before enforcing composite FKs.)*
4. **Apply Migrations with Least-Privilege Separation:**
   - Pass privileged credentials via `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` solely for the migration job; keep runtime web containers on non-owner `SQL_USER`.
   ```bash
   npm run db:migrate:schema -- --apply --target=staging
   npm run db:migrate:schema -- --status --target=staging
   ```
5. **Confirm Zero Checksum Drift:** Every applied row in `public.schema_migrations` (`0000`..`0004`) must match the repository SHA-256 checksums (`healthy: true`).

---

## 3. Isolated Restore Drill Plan (Mandatory Before Pilot Customers)

Execute a **synthetic-data isolated restore drill** in staging before marking operational readiness complete (never restore over a live instance in place first):

1. **Seed Synthetic Baseline State:** Insert 1 synthetic test org, 2 suppliers, 1 RFQ with 3 items, 1 extracted quotation with `stored_documents` key, and 1 award allocation; record exact UTC timestamp `T0`.
2. **Simulate Logical Corruption / Accidental Deletion at `T1` (`T0 + 2 min`):** Delete the RFQ / quotation inside a synthetic test DB (or drop test records).
3. **Execute Isolated PITR Clone Restore:**
   - **Cloud SQL:** Clone to a **new temporary instance** targeting `T0`:
     ```bash
     gcloud sql instances clone <SOURCE_INSTANCE> <DRILL_CLONE_INSTANCE> \
       --point-in-time="<T0_ISO_UTC>"
     ```
   - **Neon:** Create a time-travel branch at `T0` via Neon console/CLI.
4. **Run Read-Only Verification Suite (Section 4) Against `<DRILL_CLONE_INSTANCE>`.**
5. **Measure & Record Metrics:** Record actual **RPO achieved** (rows intact as of `T0`) and **RTO elapsed** (command start -> `/api/health/ready` `200`).
6. **Teardown Drill Clone:** Delete `<DRILL_CLONE_INSTANCE>` immediately after verification to stop billing (`gcloud sql instances delete <DRILL_CLONE_INSTANCE>`).

---

## 4. Read-Only Post-Restore SQL Verification Suite

Run the following strictly read-only SQL checks against any restored clone or newly migrated staging DB:

```sql
-- 1. Verify Migration Ledger & Expected Sequence (0000..0004)
SELECT version, name, LEFT(checksum_sha256, 12) AS sha_prefix, applied_at, execution_ms
FROM public.schema_migrations
ORDER BY version;

-- 2. Verify All 22 Expected Tables Exist (21 App + schema_migrations)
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

-- 3. Verify Composite Tenant Integrity Constraints (0001) Are Validated
SELECT conname, conrelid::regclass AS table_name, convalidated
FROM pg_constraint
WHERE contype = 'f'
  AND connamespace = 'public'::regnamespace
  AND (conname LIKE '%_org_%_fk')
ORDER BY table_name, conname;

-- 4. Verify No Cross-Tenant Orphan Quotations or Outbox Backlog Spike
SELECT
  (SELECT COUNT(*) FROM public.quotations q JOIN public.rfqs r ON r.id = q.rfq_id WHERE q.organization_id <> r.organization_id) AS cross_org_quotes,
  (SELECT COUNT(*) FROM public.quotations q LEFT JOIN public.stored_documents d ON d.id = q.document_id WHERE q.document_id IS NOT NULL AND d.id IS NULL) AS dangling_doc_refs,
  (SELECT COUNT(*) FROM public.storage_deletion_outbox WHERE status IN ('pending', 'failed')) AS pending_outbox_deletions;

-- 5. Row Count Sanity Summary
SELECT relname AS table_name, n_live_tup AS approx_rows
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY relname;
```

**Pass Criteria:**
- All 5 migration versions (`0000`–`0004`) present.
- All 22 tables return `exists_flag = true`.
- All `0001` `_org_*_fk` foreign keys show `convalidated = true`.
- `cross_org_quotes = 0` and `dangling_doc_refs = 0`.

---

## 5. Rollback & Incident Recovery Playbooks

- **Scenario A — Bad Application Container Deployment (No Schema Change):**
  - Re-route 100% traffic to the prior healthy Cloud Run revision (`gcloud run services update-traffic ... --to-revisions=<PREV>=100`). Zero DB rollback needed.
- **Scenario B — Failed Migration Before Traffic Cutover:**
  - Because `0001`–`0004` run inside atomic transactions (and `0000` runs against empty DB), failed DDL rolls back cleanly. If rollback of an already-applied `0001..0004` step is strictly required in staging:
    - `npm run db:migrate:schema -- --rollback-to=0003 --confirm-destructive-rollback --target=staging` (executes `drizzle/0004_..._rollback.sql`), **only** after verifying data impact.
  - **Production Rule:** Never run `--rollback-to` on live customer data with destructive table drops; restore the pre-migration snapshot/clone or deploy a forward fix migration instead.
- **Scenario C — Storage Object Accidentally Deleted While DB Intact:**
  - Recover the prior non-current object version from R2/GCS Object Versioning matching `stored_documents.storage_key` and inspect `storage_deletion_outbox` for `completed` vs `failed` records.
