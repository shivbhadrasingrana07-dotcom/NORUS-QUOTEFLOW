# NORUS QUOTEFLOW — Controlled Staging Deployment Guide

**Purpose:** Step-by-step operator guide to provision an isolated staging environment (`DEPLOY_ENV=staging`), apply `0000`–`0004` safely, deploy the application cleanly, and earn the automated `STAGING_VERIFIED` release gate (`npm run staging:verify -- --mode=live-staging`).

> **Non-Negotiable Safety Rule:** Never share a database, S3/R2 bucket, `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, Firebase domain, or `APP_URL` between staging and production. Never upload confidential customer/supplier quotes into staging.

---

## Step 1 — Pre-Provisioning Verification (Local Clean Clone)

1. Confirm local checks on your clean release branch before pushing/building:
   ```bash
   npm ci --ignore-scripts
   npm run lint
   npm test
   npm run build
   ```
2. Verify remote GitHub Actions CI passes all three jobs (`verify`, `browser-e2e`, `prod-csp-pg-e2e`).

---

## Step 2 — Provision Isolated Staging Backing Services

1. **PostgreSQL 16 Instance (`quoteflow_staging`):**
   - Enable automated daily backups + **7-day Point-in-Time Recovery (PITR)**.
   - Grant staging Cloud Run service account `roles/cloudsql.client` (if using Cloud SQL Auth Proxy `/cloudsql/<PROJECT>:<REGION>:<STAGING_INSTANCE>`), or configure TLS CA verification (`SQL_SSL=true`, `SQL_SSL_CA`) if connecting via TCP.
2. **Private Object Storage Bucket (`norus-quoteflow-staging-private`):**
   - Enable **Block All Public Access** and **Bucket Versioning**.
   - Create scoped Read/Write/Delete credentials (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`).
   - Add bucket CORS rule allowing `GET` from `https://<staging-domain>` if browser PDF previews fetch presigned URLs directly.
3. **Transactional Email (`Resend`):**
   - Verify a staging sending subdomain (`mg-staging.<domain>`) with `SPF`, `DKIM`, and `DMARC`.
   - Configure `EMAIL_FROM="NORUS QUOTEFLOW Staging <noreply@mg-staging.<domain>>"`, an internal `CONTACT_NOTIFICATION_EMAIL`, and `APPROVED_TEST_EMAILS` (internal test mailboxes only).
4. **Google Gemini API (`GEMINI_API_KEY`):**
   - Create a staging-scoped key with explicit GCP spend/quota alerts and `AI_MONTHLY_TOKEN_BUDGET` safeguard configured.
5. **Firebase Auth (`favorable-emblem-zxq1s`):**
   - Add `https://<staging-domain>` to **Firebase Console -> Authentication -> Settings -> Authorized Domains**.
   - Grant the staging runtime service account Identity Toolkit permission (`roles/firebaseauth.viewer` or Firebase Admin SDK role) so `FIREBASE_CHECK_REVOKED=true` verifies token revocation without failing closed.
6. **Secret Manager & Staging Env Configuration:**
   - Generate two distinct `>=32`-char secrets (`openssl rand -hex 32`) for `SESSION_SECRET` and `RATE_LIMIT_HMAC_SECRET`.
   - Set `NODE_ENV="production"`, `DEPLOY_ENV="staging"`, `DEMO_MODE="false"`, `CSP_MODE="report-only"` initially (upgrade to `"enforce"` before Stage 5 verification), `STORAGE_PROVIDER="s3"`, `TRUST_PROXY_HOPS="1"`, `COOKIE_SAMESITE="lax"`.
   - Supply non-secret production guard variables (`PROD_APP_URL`, `PROD_SQL_HOST`, `PROD_SQL_DB_NAME`, `PROD_S3_BUCKET`) if production identifiers exist so `staging:preflight` blocks any collision.

---

## Step 3 — Run Offline Configuration & Isolation Preflight

Execute against the staging environment secret/env bundle (never logs secret values):
```bash
npm run staging:preflight -- --env=staging
```
Confirm exit code `0`, `summary.failed === 0`, and zero `isolation_staging_vs_prod` overlap warnings.

---

## Step 4 — Snapshot, Dry-Run, and Apply Schema Migrations (`0000`–`0004`)

1. Take an explicit pre-migration snapshot and record `<STAGING_BACKUP_ID>`:
   ```bash
   gcloud sql backups create --instance=<STAGING_SQL_INSTANCE> --description="pre-staging-cutover"
   ```
2. Run non-mutating inspection & dry-run plan:
   ```bash
   npm run db:migrate:schema -- --status --target=staging
   npm run db:migrate:schema -- --dry-run --target=staging
   ```
   *(If upgrading an existing DB created before `schema_migrations` tracking, verify `0000` completeness and run `--baseline=0000 --target=staging --confirm-backup-id=<STAGING_BACKUP_ID>` first.)*
3. Apply `0000`–`0004` atomically under advisory lock `739104285109`:
   ```bash
   npm run db:migrate:schema -- --apply --target=staging --confirm-backup-id=<STAGING_BACKUP_ID>
   ```
4. Confirm `npm run db:migrate:schema -- --status --target=staging` shows all 5 migrations `applied` and `21` tables present.
5. Inspect and optionally verify first-owner bootstrap for `org-kalyani-hydraulics`:
   ```bash
   npm run org:bootstrap-owner -- --inspect --org-id=org-kalyani-hydraulics --target=staging
   ```

---

## Step 5 — Deploy Revision (`0%` Canary) & Verify Health + Enforced CSP

1. Build & deploy the container/service (`npm run build && npm start` on `PORT=3000`) at `0%` traffic (`--no-traffic` or canary tag).
2. Verify readiness endpoints:
   ```bash
   curl -sf https://<staging-domain>/api/health
   curl -sf https://<staging-domain>/api/health/ready
   ```
   Confirm HTTP `200`, `checks.database.ok: true`, `checks.storage.ok: true`, `checks.email.mode: "resend"`, and `demoMode: false` on `/api/auth/me`.
3. Smoke-test login, Google Sign-In popup, PDF/XLSX upload, and Comparative Statement download under `CSP_MODE="report-only"`, then update to **`CSP_MODE="enforce"`** and re-verify zero browser console CSP violations.

---

## Step 6 — Run Automated Live Staging Verification & Generate Evidence

Execute the authorized evidence suite (synthetic sample files only; cleans up ephemeral test records afterward):
```bash
npm run staging:verify \
  --mode=live-staging \
  --confirm-live-staging \
  --operator-authorized \
  --target=staging \
  --staging-url="https://<staging-domain>" \
  --send-test-email \
  --test-email="<approved-internal-mailbox>" \
  --approved-test-recipients="<approved-internal-mailbox>" \
  --enable-live-gemini \
  --strict-gate \
  --json \
  --out=reports/staging-verification-evidence.json
```
Confirm:
- `releaseGate.status === "STAGING_VERIFIED"`
- `connectivityVerified === true`
- `costVerified === true` (record measured real token counts in `docs/UNIT_ECONOMICS_VALIDATION.md`)
- `cleanupSummary.failed === 0`

---

## Step 7 — Mandatory Pre-Production PITR Restore Drill

Before moving to production deployment, run one timed PITR clone restore drill against `<STAGING_SQL_INSTANCE>` (see `docs/DATABASE_BACKUP_AND_RECOVERY.md`), confirm recovered row integrity and document parity, and log actual **RTO** and **RPO** timings.
