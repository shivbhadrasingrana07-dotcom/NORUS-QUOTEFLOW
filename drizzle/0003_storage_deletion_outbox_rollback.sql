-- NORUS QUOTEFLOW Task 025 — Rollback for 0003_storage_deletion_outbox.sql

BEGIN;

DROP INDEX IF EXISTS storage_del_outbox_doc_uidx;
DROP INDEX IF EXISTS storage_del_outbox_org_status_idx;
DROP INDEX IF EXISTS storage_del_outbox_status_retry_idx;
DROP TABLE IF EXISTS storage_deletion_outbox;

COMMIT;
