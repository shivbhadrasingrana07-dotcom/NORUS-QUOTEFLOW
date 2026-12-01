# NORUS QUOTEFLOW — Production Readiness Gap Register (Domain E)

**Audit Task:** Task 033 (Read-Only Production & DevOps Audit)  
**Date:** 2026-12-01  
**Critical Principle:** Runbooks (`docs/STAGING_READINESS_CHECKLIST.md`, `PRODUCTION_CONFIGURATION_RUNBOOK.md`, `BACKUP_AND_RECOVERY_RUNBOOK.md`, `INCIDENT_RESPONSE_RUNBOOK.md`) document *instructions*, **NOT** verified live infrastructure. Every unprovisioned or unverified item below is flagged explicitly.

---

## 1. Summary Split: Code Tasks vs. Infrastructure / External-Credential Tasks

- **Application / CI Code Gaps (Can be engineered inside repo):**
  - Wire `tests/browserPublicWebsiteE2E.mjs` into `.github/workflows/ci.yml` (`P1`).
  - Add real-PG + production-CSP Playwright smoke step in CI (`P1`).
  - Add dedicated migration runner/verification script reconciling `_journal.json` vs `0001`–`0003` (`P1`).
  - Surface `GET /api/organization/usage` quota meter UI, missing RFQ/Supplier/Item CRUD, and paginated `/api/audit-logs` (`P1`/`P2`).
  - Code-split Vite bundle (`index-BO8LR3hu.js` is `1,414.70 kB`) and update `vite.config.ts` `__dirname` (`P3`).

- **External Infrastructure, Secrets & Operator Tasks (Cannot be completed inside AI Studio code sandbox alone):**
  - Custom domain + DNS + HTTPS TLS termination (`APP_URL`) (`P0`).
  - Managed Cloud SQL schema migration (`0001`–`0003`), owner bootstrap (`org-kalyani-hydraulics`), automated daily backups, `7`-day PITR enablement & restore drill (`P0`).
  - Private S3 / Cloudflare R2 bucket provisioning + CORS/IAM keys (`STORAGE_PROVIDER=s3`) (`P0`).
  - Resend domain DNS (`SPF`/`DKIM`/`DMARC`) + `RESEND_API_KEY` + `EMAIL_FROM` + `CONTACT_NOTIFICATION_EMAIL` (`P0`).
  - Firebase Console Authorized Domains + Service Account IAM (`FIREBASE_CHECK_REVOKED=true`) (`P0`).
  - Live `GEMINI_API_KEY` smoke execution (`RUN_LIVE_GEMINI_TESTS=true`) & token cost calibration (`P0`).
  - Distinct Secret Manager values (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`), `CSP_MODE=enforce`, `ERROR_WEBHOOK_URL`, and Cloud Scheduler cron for `npm run ops:maintenance` (`P0`/`P1`).

---

## 2. Production Readiness Gap Register (`P0`–`P3`)

| ID | Gap Title | Status | Priority | Work Type | Impact | Required Action & Verification |
|---|---|---|---|---|---|---|
| OPS-01 | Production Domain & TLS (`APP_URL`) Not Provisioned | `NOT STARTED` | `P0` | Infra / DNS | Production startup fails closed (`APP_URL=MY_APP_URL`); all password-reset/invite/verify links & public sitemap/canonical URLs require real domain. | Provision production & staging domains with TLS; set `APP_URL=https://<domain>`; verify `/api/health` + `/api/ready`. |
| OPS-02 | Managed Cloud SQL Migrations `0001`–`0003` & Owner Bootstrap Unverified | `BLOCKED` | `P0` | Infra / DB Ops | Missing `0002`–`0003` tables (`organization_monthly_usage`, `ai_extraction_reservations`, `ai_token_usage_logs`, `storage_deletion_outbox`) break production uploads/quotas/deletion; `org-kalyani-hydraulics` lacks active owner. | Run `0001_preflight`, `0001`–`0003` via `psql` against staging/prod Cloud SQL with backup first; run `npm run org:bootstrap-owner`. |
| OPS-03 | Private S3 / Cloudflare R2 Object Storage Unprovisioned | `NOT STARTED` | `P0` | Infra / Secrets | Production boot fails closed unless `STORAGE_PROVIDER=s3` with valid `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. | Provision private S3/R2 bucket (block public access); test upload, `300s` presigned GET, and deletion outbox purge end-to-end. |
| OPS-04 | Resend Transactional Email Domain & Contact Routing Unprovisioned | `NOT STARTED` | `P0` | Infra / DNS | Production boot fails closed without non-placeholder `RESEND_API_KEY` & `EMAIL_FROM`; verification/reset/invite & `/contact` emails cannot deliver. | Verify `SPF`/`DKIM`/`DMARC` in Resend, set `EMAIL_FROM` + `CONTACT_NOTIFICATION_EMAIL`, deliver real test email to external inbox. |
| OPS-05 | Firebase Auth Authorized Domains & Revocation IAM Unverified | `BLOCKED` | `P0` | Infra / Cloud IAM | Google Sign-In popups fail on unwhitelisted custom domains; `verifyIdToken(..., true)` requires valid Identity Toolkit permissions (`FIREBASE_CHECK_REVOKED=true`). | Add staging/prod domains to Firebase Auth Authorized Domains; test Google sign-in + account revocation in staging. |
| OPS-06 | Live Gemini Extraction & Model Availability Unverified (`gemini-4-hydrogen`) | `BLOCKED` | `P0` | External Cred / QA | `tests/extractionValidation.test.ts:283` has never run live against `gemini-4-hydrogen`; extraction accuracy, error modes, and COGS (`tokenCostVerified: false`) are unmeasured. | Run `RUN_LIVE_GEMINI_TESTS=true` with real `GEMINI_API_KEY` on sample PDF, image, XLSX, and email quotes; verify `usageMetadata` and update `UNIT_ECONOMICS_VALIDATION.md`. |
| OPS-07 | Automated Cloud SQL Backups, 7-Day PITR & Restore Drill Unexecuted | `NOT STARTED` | `P0` | Infra / DR | Zero tested recovery path for accidental deletion, bad migration, or corruption (`BACKUP_AND_RECOVERY_RUNBOOK.md` is unverified in practice). | Enable daily automated backups + `7`-day PITR on Cloud SQL; execute & document at least one restore drill into staging DB. |
| OPS-08 | Remote GitHub `main` Does Not Contain Tasks 021–032 (`CI Unverified`) | `BLOCKED` | `P1` | Operator Git Push | Remote GitHub Actions has only verified up to Task 020 (`Run #12`); Task 021–032 migrations, tests, and browser E2E remain unverified on `postgres:16-alpine`. | Push verified code once authorized; require green GitHub Actions `verify` + `browser-e2e` checks on `main`. |
| OPS-09 | `CSP_MODE=enforce` & Nonce Hardening Not Active in Production | `NOT STARTED` | `P1` | Infra Config + Code | `CSP_MODE` defaults to `'report-only'` in `server.ts` and retains `style-src 'self' 'unsafe-inline'`. | Deploy staging with `CSP_MODE=enforce`, verify zero console CSP violations across app + public site + PDF/Excel exports; later remove `'unsafe-inline'` if needed. |
| OPS-10 | Monitoring Alerts, `ERROR_WEBHOOK_URL` & Scheduled Maintenance Cron Missing | `NOT STARTED` | `P1` | Infra / Observability | `server/monitoring.ts` redacts errors, but `ERROR_WEBHOOK_URL` is unconfigured; `npm run ops:maintenance` is not scheduled, risking expired session/reservation buildup and stuck `storage_deletion_outbox` rows. | Configure Cloud Scheduler / cron (`npm run ops:maintenance` hourly/daily), wire `ERROR_WEBHOOK_URL`, and alert on `5xx`, `/api/ready` `503`, and `storage_deletion_outbox.status = 'failed_permanent'`. |
| OPS-11 | Separate Isolated Public `DEMO_MODE` Sandbox Host Missing | `NOT STARTED` | `P1` | Infra / Hosting | Public prospects cannot explore an interactive demo without authentication (`DEMO_MODE=true` blocked in prod). | Optionally deploy isolated `demo.<domain>` with synthetic seed data, reset schedule, and zero customer DB access (`no PII`). |
| OPS-12 | `browserPublicWebsiteE2E.mjs` & Real-PG Browser E2E Missing from CI | `NOT IMPLEMENTED` | `P1` | CI Code | Public website links/forms and real PG-backed browser login/upload journeys lack automated CI regression gates. | Add `node tests/browserPublicWebsiteE2E.mjs` and a `postgres:16-alpine` production-CSP browser smoke test to `.github/workflows/ci.yml`. |
| OPS-13 | `drizzle/meta/_journal.json` Drift vs Manual SQL Migrations `0001`–`0003` | `PARTIALLY VERIFIED` | `P1` | Code / DB Ops | Only `0000` is registered in Drizzle's `_journal.json`; manual `psql` ordering is required for `0001`–`0003`. | Create an idempotent `scripts/apply-pg-migrations.ts` (or recorded schema_migrations table check) used identically by CI and Cloud SQL deploy. |
| OPS-14 | Vite Bundle Size Warning (`1,414.70 kB` main chunk) & `__dirname` Deprecation | `VERIFIED` | `P3` | Code | Large initial JS payload slows first-paint on slower manufacturing plant connections. | Lazy-load `jspdf`, `write-excel-file`, and authenticated app routes separately from public landing routes; switch `vite.config.ts:22` to `import.meta.dirname`. |
