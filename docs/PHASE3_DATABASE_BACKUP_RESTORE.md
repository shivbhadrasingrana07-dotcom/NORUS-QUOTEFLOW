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

## 3. Isolated Synthetic Restore Drill Plan (`GATE-14` — Currently **OPEN / UNVERIFIED**)

Execute cleanly against synthetic staging data before any customer pilot:
1. Seed synthetic baseline org, 2 suppliers, 1 RFQ, 1 extracted quotation (`stored_documents`), and 1 award allocation; record `T0` UTC.
2. Delete the synthetic quotation/RFQ at `T1 = T0 + 2 min`.
3. Clone to an isolated instance/branch at `T0`:
   ```bash
   gcloud sql instances clone <SOURCE_STAGING_INSTANCE> <DRILL_CLONE_INSTANCE> \
     --point-in-time="<T0_RFC3339_UTC>"
   ```
4. Run the Read-Only Verification Suite (Section 4) + `npm run db:migrate:schema -- --status --target=staging` against `<DRILL_CLONE_INSTANCE>` (and confirm non-current S3/R2 object version recovery if object was deleted).
5. Record measured **RPO** and **RTO**, then **delete `<DRILL_CLONE_INSTANCE>` immediately** (`gcloud sql instances delete`).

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
