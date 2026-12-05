# NORUS QUOTEFLOW — Production Deployment & Cutover Guide

**Preconditions (Mandatory Hard Stop If Unmet):**
1. **`CI_VERIFIED`:** Target `main` commit passed GitHub Actions `verify`, `browser-e2e`, and `prod-csp-pg-e2e` (`100%` green).
2. **`STAGING_VERIFIED`:** Staging environment passed `npm run staging:verify -- --mode=live-staging --enable-live-gemini --strict-gate` (`connectivityVerified: true`, `costVerified: true`, `CSP_MODE=enforce`) AND completed one timed Cloud SQL PITR clone restore drill.
3. **`LEGAL_READY` (Track A minimum):** `18+` adult signatory / corporate entity governance established (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`) and legal counsel approved pilot agreement & privacy/DPDPA notices (`docs/TRUST_AND_LEGAL_REVIEW.md`).

> **Never** re-use staging databases, buckets, secrets, or `APP_URL` in production.

---

## Step 1 — Provision Isolated Production Infrastructure

1. **Managed Cloud SQL PG16 (`quoteflow_prod`):**
   - Enable automated daily backups + **7-day (or 14/30-day) PITR**, high availability (regional recommended for GA), and deletion protection.
   - Bind production runtime SA `roles/cloudsql.client` (Cloud SQL Auth Proxy `/cloudsql/<PROJECT>:<REGION>:<PROD_INSTANCE>`) or strict CA-verified TLS (`SQL_SSL=true`, `SQL_SSL_CA`).
2. **Private Production Storage Bucket (`norus-quoteflow-prod-private`):**
   - Enforce **Block All Public Access**, enable **Object Versioning**, and apply lifecycle retention for non-current deleted versions (`>= 30 days`).
3. **Production Transactional Email (`Resend`):**
   - Verify primary domain DNS (`SPF`, `DKIM`, `DMARC`) and set `EMAIL_FROM="NORUS QUOTEFLOW <noreply@<prod-domain>>"` + monitored `CONTACT_NOTIFICATION_EMAIL`.
4. **Firebase Auth (`favorable-emblem-zxq1s`):**
   - Add `https://<prod-domain>` (custom domain + service domain) to Firebase Console **Authorized Domains**.
   - Verify production runtime SA holds Identity Toolkit read permission for `FIREBASE_CHECK_REVOKED=true`.
5. **Secret Manager & Production Env Bundle:**
   - Generate fresh production-only `SESSION_SECRET` (`>=32` chars) and distinct `RATE_LIMIT_HMAC_SECRET` (`>=32` chars).
   - Set `NODE_ENV="production"`, `DEPLOY_ENV="production"`, `DEMO_MODE="false"`, `CSP_MODE="enforce"`, `STORAGE_PROVIDER="s3"`, `APP_URL="https://<prod-domain>"`, `ALLOWED_ORIGINS="https://<prod-domain>"`, `COOKIE_SAMESITE="lax"`, `TRUST_PROXY_HOPS` (exact proxy hop count, typically `1`), `AI_EXTRACTION_ENABLED="true"`, `AI_MAX_TEXT_CHARS="120000"`, `AI_EXTRACTION_TIMEOUT_MS="45000"`, `AI_MONTHLY_TOKEN_BUDGET` (recommended initial ceiling), and `ERROR_WEBHOOK_URL` (`https://` alert webhook).

---

## Step 2 — Run Production Offline Config Preflight

```bash
npm run staging:preflight -- --env=production
```
Confirm exit `0` and **`summary.failed === 0`** (`summary.warned === 0` required for production).

---

## Step 3 — Pre-Migration Snapshot & Production Schema Cutover

1. Capture on-demand snapshot and verify `SUCCESSFUL`:
   ```bash
   gcloud sql backups create --instance=<PROD_SQL_INSTANCE> --description="prod-initial-cutover"
   ```
2. Inspect status & dry-run plan:
   ```bash
   npm run db:migrate:schema -- --status --target=production
   npm run db:migrate:schema -- --dry-run --target=production
   ```
3. Apply consolidated schema (`0000`–`0004`) with mandatory production confirmations:
   ```bash
   npm run db:migrate:schema -- \
     --apply \
     --target=production \
     --confirm-production \
     --confirm-backup-id=<PROD_BACKUP_ID>
   ```
4. Re-check `--status --target=production` to confirm all 5 migrations `applied` and `21` tables + composite indexes healthy.

---

## Step 4 — Deploy Production Revision (`0%` Canary) & Verify Health + Headers

1. Deploy the pinned release revision (same digest verified in staging) at **`0%` traffic** (`--no-traffic`).
2. Probe the revision URL directly:
   ```bash
   curl -i -sf https://<canary-revision-url>/api/health/ready
   ```
   Verify:
   - HTTP `200`, `checks.database.ok === true`, `checks.storage.ok === true`, `checks.email.configured === true`
   - Response headers include enforcing `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy`.
3. Shift traffic to **`100%`** once canary probes pass cleanly.

---

## Step 5 — Bootstrap Migrated Owner (`org-kalyani-hydraulics`)

If production migrated initial organizations cleanly via `0000` / JSON import:
```bash
npm run org:bootstrap-owner -- --inspect --org-id=org-kalyani-hydraulics --target=production
npm run org:bootstrap-owner -- \
  --issue-token \
  --org-id=org-kalyani-hydraulics \
  --confirm-org=org-kalyani-hydraulics \
  --target=production \
  --email="<authorized-founder-email>" \
  --ttl-hours=72 \
  --reveal-claim-url
```
Deliver the printed claim URL strictly over an encrypted out-of-band channel, confirm claim completion (`activeOwnerCount === 1`), and verify subsequent bootstrap attempts reject with `409`.

---

## Step 6 — Wire Alerting & Scheduled Maintenance

1. **Cloud Monitoring / Uptime Check:** Probe `GET https://<prod-domain>/api/health/ready` every 1 minute from 3 regions; alert immediately on non-`200` (`503`).
2. **`ERROR_WEBHOOK_URL`:** Verify redacted 500 error webhook delivery without secret leaks.
3. **Maintenance Cron:** Either keep `MAINTENANCE_INTERVAL_MINUTES="360"` (when `min-instances >= 1`) or set `MAINTENANCE_INTERVAL_MINUTES="0"` and schedule Cloud Scheduler every 6 hours to invoke `npm run ops:maintenance` (protected by `pg_try_advisory_lock`).
4. **AI Spend Safeguard Drill:** Confirm `GEMINI_API_KEY` GCP billing cap is active and note that setting `AI_EXTRACTION_ENABLED="false"` immediately halts paid Gemini calls (`503`) without downtime or redeploying secrets.
