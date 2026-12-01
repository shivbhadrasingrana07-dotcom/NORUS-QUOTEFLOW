-- NORUS QUOTEFLOW Task 035 — Rollback for 0004_supplier_archival_and_audit_index.sql

BEGIN;

DROP INDEX IF EXISTS audit_logs_org_created_id_idx;
DROP INDEX IF EXISTS suppliers_org_active_idx;
ALTER TABLE suppliers DROP COLUMN IF EXISTS archived_at;
ALTER TABLE suppliers DROP COLUMN IF EXISTS is_active;

COMMIT;
