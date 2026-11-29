-- NORUS QUOTEFLOW Task 025 — Additive Durable Outbox for Post-Delete Object Storage Cleanup
-- Applied explicitly via psql / CI workflow (outside drizzle-kit's automatic _journal.json).
-- Not executed automatically by this task.

BEGIN;

CREATE TABLE IF NOT EXISTS storage_deletion_outbox (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  stored_document_id text NOT NULL,
  storage_provider text NOT NULL,
  storage_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempt_count integer NOT NULL DEFAULT 0,
  last_error text,
  next_retry_at timestamp with time zone NOT NULL DEFAULT now(),
  completed_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS storage_del_outbox_status_retry_idx
  ON storage_deletion_outbox (status, next_retry_at);

CREATE INDEX IF NOT EXISTS storage_del_outbox_org_status_idx
  ON storage_deletion_outbox (organization_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS storage_del_outbox_doc_uidx
  ON storage_deletion_outbox (organization_id, stored_document_id);

COMMIT;
