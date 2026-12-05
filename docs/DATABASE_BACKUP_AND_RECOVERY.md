# NORUS QUOTEFLOW — Database Backup, Migration & Recovery Guide

**Database Engine:** PostgreSQL 15+ / 16 (`21` application tables + `public.schema_migrations` ledger)  
**Migration Tooling:** `npm run db:migrate:schema` (`scripts/apply-pg-migrations.ts` + `server/migrationRunner.ts`)  
**Companion Runbook:** `docs/BACKUP_AND_RECOVERY_RUNBOOK.md`

---

## 1. Schema Migration & Ledger Architecture (`0000`–`0004`)

NORUS QUOTEFLOW uses an ordered, checksum-verified migration pipeline protected by PostgreSQL session advisory lock **`739104285109`**:
- **`0000_illegal_major_mapleleaf.sql`:** Core 17 relational tables (`users`, `organizations`, `organization_memberships`, `invitations`, `sessions`, `suppliers`, `catalog_items`, `price_history`, `rfqs`, `rfq_items`, `stored_documents`, `quotations`, `quotation_lines`, `awards`, `award_allocations`, `audit_logs`, `rate_limit_buckets`).
- **`0001_tenant_integrity.sql` + `_preflight.sql`:** Composite `(organization_id, id)` unique constraints and cross-table tenant foreign keys + normalized supplier name uniqueness.
- **`0002_usage_quotas_and_tokens.sql`:** Organization quota columns (`plan_tier`, overrides) + `organization_monthly_usage`, `ai_extraction_reservations`, `ai_token_usage_logs`.
- **`0003_storage_deletion_outbox.sql`:** `storage_deletion_outbox` for durable retry of private object storage deletes.
- **`0004_supplier_archival_and_audit_index.sql`:** `suppliers.is_active`, `suppliers.archived_at`, `suppliers_org_active_idx`, and composite keyset pagination index `audit_logs_org_created_id_idx`.

`server.ts` **never** runs schema DDL automatically on boot; every migration must be explicitly executed by an authorized operator.

---

## 2. Backup Baseline Requirements (Staging & Production)

| Store | Mandatory Protection | Retention Baseline | Verification Cadence |
| :--- | :--- | :--- | :--- |
| **Cloud SQL PG16** | Automated daily backups + **Point-in-Time Recovery (PITR)** + manual pre-migration snapshot (`gcloud sql backups create`) | **7 days** minimum (staging & initial prod); **14–30 days** recommended post-pilot | Pre-cutover + monthly timed clone restore test |
| **Private S3 / R2 Bucket** | **Bucket Versioning ON** + `Block All Public Access ON` | Non-current object versions retained **>= 30 days** | Quarterly recovery sample check against `stored_documents` |
| **Secret Manager** | Versioned secret history | Retain `N-1` version briefly during rotation | Verify before/after key rotation |

---

## 3. Safe Pre-Migration & Apply Protocol

1. **Snapshot First (Never Optional on Remote DBs):**
   ```bash
   gcloud sql backups create --instance=<SQL_INSTANCE> --description="pre-migrate-$(date -u +%Y%m%d%H%M)"
   ```
   Wait for `STATUS = SUCCESSFUL` and capture `<BACKUP_ID>`.
2. **Read-Only Status & Non-Mutating Dry-Run Plan:**
   ```bash
   npm run db:migrate:schema -- --status --target=<staging|production>
   npm run db:migrate:schema -- --dry-run --target=<staging|production>
   ```
   (`--dry-run` checks existing tables, `0001` duplicate/cross-org safety preflight rules, and checksum parity without writing DDL.)
3. **Apply Atomically:**
   - Staging: `npm run db:migrate:schema -- --apply --target=staging --confirm-backup-id=<BACKUP_ID>`
   - Production: `npm run db:migrate:schema -- --apply --target=production --confirm-production --confirm-backup-id=<BACKUP_ID>`
4. **Verify Post-Apply Parity:**
   Confirm `--status` shows all `5` versions `applied` cleanly with matching SHA-256 checksums.

---

## 4. Recovery Playbook (PITR Clone vs Schema Rollback)

### Scenario A — Corrupted Data / Accidental Deletion (Prefer PITR Clone)
1. Identify the exact UTC incident timestamp from Cloud Logging (`X-Request-Id`) and `audit_logs.created_at`.
2. Restore into a **new isolated Cloud SQL clone** (`gcloud sql instances clone <SOURCE> <CLONE> --point-in-time=<RFC3339_UTC>`).
3. Inspect recovered rows (`rfqs`, `quotations`, `awards`, `audit_logs`, `stored_documents`).
4. Cross-check `storage_deletion_outbox` for objects deleted between PITR timestamp and incident time; restore matching non-current S3/R2 object versions if needed.
5. Re-point `SQL_HOST` / Secret Manager, restart/deploy service, verify `/api/health/ready`, and re-enable traffic.

### Scenario B — Post-Migration Application Incompatibility (Schema Rollback)
Review destructive warnings first (`0002`–`0004` rollbacks drop tables/columns; `0000` is irreversible):
1. Route Cloud Run traffic to maintenance/zero writes.
2. Execute `npm run db:migrate:schema -- --rollback-to=<0003|0002|0001|0000> --confirm-destructive-rollback --target=<staging|production> --confirm-backup-id=<BACKUP_ID>` (add `--confirm-production` on production).
3. Shift traffic back to the matching previous application container revision and verify `/api/health/ready`.

---

## 5. Mandatory Restore Drill Evidence Checklist

Before opening external production customer traffic:
- [ ] Perform timed PITR clone restore in staging from an active backup.
- [ ] Confirm `npm run db:migrate:schema -- --status --target=staging` passes on clone.
- [ ] Verify signed document download succeeds from S3/R2 for sample `stored_documents` row.
- [ ] Record measured **RTO** (time from trigger to healthy `/api/health/ready`) and **RPO** (actual PITR timestamp granularity).
