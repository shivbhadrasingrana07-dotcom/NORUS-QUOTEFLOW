-- NORUS QUOTEFLOW Task 035 — Additive Supplier Archival Columns & Keyset Audit Index
-- Applied explicitly via psql / CI workflow (outside drizzle-kit's automatic _journal.json).

BEGIN;

ALTER TABLE suppliers
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

ALTER TABLE suppliers
  ADD COLUMN IF NOT EXISTS archived_at text;

CREATE INDEX IF NOT EXISTS suppliers_org_active_idx
  ON suppliers (organization_id, is_active);

CREATE INDEX IF NOT EXISTS audit_logs_org_created_id_idx
  ON audit_logs (organization_id, created_at DESC, id DESC);

COMMIT;
