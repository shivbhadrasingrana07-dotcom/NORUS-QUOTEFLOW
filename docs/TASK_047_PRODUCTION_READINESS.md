# NORUS QUOTEFLOW — TASK 047: Production, Cutover & Disaster Recovery Readiness Report

**Audit Date:** 2026-12-04  
**Production Readiness Status:** `NO-GO (CODE_READY / INFRASTRUCTURE_UNPROVISIONED)`  
**Cutover Reference Runbooks:** `docs/PRODUCTION_CONFIGURATION_RUNBOOK.md`, `docs/BACKUP_AND_RECOVERY_RUNBOOK.md`, `docs/INCIDENT_RESPONSE_RUNBOOK.md`, `docs/PRODUCTION_READINESS_GAP_REGISTER.md`

---

## 1. Software Readiness for Cloud Run & Managed Cloud SQL

The codebase satisfies production container and operational safety requirements verified locally and in CI (`prod-csp-pg-e2e`):

| Production Requirement | Repo Status | Verification Notes |
| :--- | :--- | :--- |
| **Runtime Start Packaging** | **READY (Task 041)** | `tsx` moved to `dependencies`; `npm ci --omit=dev && npm start` executes cleanly after `npm run build`. |
| **Cloud Run HTTP Keep-Alive & Drain** | **READY (Task 041)** | `httpServer.keepAliveTimeout = 65_000` (>60s Cloud Run LB limit), `headersTimeout = 66_000`, `SIGTERM`/`SIGINT` drains maintenance interval, open sockets, and `defaultPool`. |
| **Production Fail-Closed Config** | **READY** | Enforces non-placeholder `SESSION_SECRET` (`>=32` chars), distinct `RATE_LIMIT_HMAC_SECRET` (`>=32` chars), HTTPS `APP_URL`, `STORAGE_PROVIDER=s3`, `RESEND_API_KEY`, `SQL_*`, `DEMO_MODE=false`, and `FIREBASE_CHECK_REVOKED=true`. |
| **Migration Runner & Rollback Safety** | **READY** | `server/migrationRunner.ts` + `scripts/apply-pg-migrations.ts` enforce target guards (`--target=production --confirm-production --confirm-backup-id=<ID>`), preflight orphan checks (`0001`), SHA-256 checksums, and explicit rollback scripts `0001`–`0004`. |
| **Readiness Probe & Error Alerting** | **READY** | `GET /api/health` (liveness) and `GET /api/health/ready` (DB `SELECT 1` + S3 probe -> `503` on failure) plus `ERROR_WEBHOOK_URL` redacted 500 push alerts (`server/monitoring.ts`). |
| **Scheduled Maintenance Safety** | **READY** | `runScheduledMaintenance` acquires PostgreSQL advisory lock (`pg_try_advisory_lock`) safely under multi-instance Cloud Run autoscaling, cleaning expired sessions/tokens/rate buckets and retrying `storage_deletion_outbox`. |

---

## 2. Unprovisioned Infrastructure & Disaster Recovery Blockers

Production deployment **must not proceed** until the following external operational gates are provisioned and evidenced:

1. **Managed Cloud SQL Backups & PITR Restore Drill:**
   - Enable automated daily backups + 7-day Point-in-Time Recovery (PITR) on both staging and production Cloud SQL instances.
   - Perform one documented restore drill to a temporary instance and validate row parity + `npm run db:migrate:schema -- --status` before production cutover.
2. **Private S3 / Cloudflare R2 Bucket Security:**
   - Provision dedicated production bucket (separate from staging), verify `Block All Public Access` is active, enable bucket versioning/retention, verify CORS policy, and test `storage_deletion_outbox` purge permissions.
3. **Secret Manager & Environment Isolation:**
   - Separate `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `SQL_*`, `S3_*`, `RESEND_API_KEY`, and `GEMINI_API_KEY` across staging and production (zero shared credentials).
4. **Resend Domain Authentication & Firebase IAM:**
   - Verify SPF, DKIM, and DMARC records in Resend for `EMAIL_FROM` domain; authorize production hostname in Firebase Console Authorized Domains; confirm Cloud Run service account holds `roles/firebaseauth.viewer` or Identity Toolkit permission required for `checkRevoked=true`.
5. **External Monitoring & Cron Fallback:**
   - Configure `ERROR_WEBHOOK_URL` (Slack/PagerDuty) + Cloud Monitoring uptime alerts on `GET /api/health/ready` (`503` alert) + Cloud Scheduler HTTP/job trigger for `npm run ops:maintenance` if Cloud Run scales instances to zero (`min-instances = 0`).
6. **CSP Enforcement Mode:**
   - Set `CSP_MODE=enforce` and explicit `ALLOWED_ORIGINS` + `COOKIE_SAMESITE=lax` (on dedicated custom domain).
