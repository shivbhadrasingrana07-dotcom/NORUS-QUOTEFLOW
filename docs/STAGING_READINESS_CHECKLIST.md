# Staging Readiness Checklist — NORUS QUOTEFLOW

> **Scope:** Controlled staging cutover prior to onboarding Pilot Customers #1–#3.
> **Important:** Staging must be completely isolated from any future production environment (separate Cloud SQL instance/database, separate S3/R2 bucket, separate `SESSION_SECRET` and `RATE_LIMIT_HMAC_SECRET`, separate Firebase Authorized Domains entry). Never copy real customer production data into unisolated dev sandboxes, and never print or commit secret values into repository files or logs.

---

## 1. Prerequisites

- **Target branch:** Latest verified commit pushed to GitHub (`main` or release branch) with GitHub Actions `.github/workflows/ci.yml` passing both `verify` (PostgreSQL 16 migrations + rollbacks + `npm run lint` + `npm test` + `npm run build`) and `browser-e2e`.
- **GCP / Cloud Resources:** Provisioned staging Cloud Run service, Cloud SQL PostgreSQL **15+** instance (`postgres:16` recommended to match CI), Google Secret Manager access, private S3/Cloudflare R2 bucket, Resend account with verified DNS domain, and Firebase project `favorable-emblem-zxq1s` console access.
- **Explicit Pre-Change Authorization:** Confirm maintenance/change approval from the technical owner before touching any staging database or IAM binding.

## 2. Responsible Roles

| Role | Responsibilities |
| :--- | :--- |
| **Release / DevOps Engineer** | Cloud SQL snapshot, `psql` migration execution, Secret Manager & Cloud Run revision deployment, CSP progression, `/api/health/ready` checks |
| **Application Security / Auth Owner** | Secret generation (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`), Firebase Authorized Domains, Identity Toolkit IAM check, CORS & cookie audit |
| **Pilot Program Manager / Founder** | Post-deployment E2E smoke test, `org-kalyani-hydraulics` owner bootstrap verification, Pilot Customer #1 workspace readiness sign-off |

---

## 3. Staging Readiness Verification Steps

### Gate A — Pre-Migration Database Snapshot & Migration (`drizzle/0000`–`0003`)

> **CRITICAL:** `drizzle/meta/_journal.json` tracks only `0000_illegal_major_mapleleaf.sql`. Migrations `0001`, `0002`, and `0003` are additive manual `psql` scripts outside Drizzle's journal and MUST be run in strict order with `-v ON_ERROR_STOP=1`.

1. **Create on-demand Cloud SQL backup BEFORE running any DDL:**
   - Capture an on-demand backup (`gcloud sql backups create --instance=<STAGING_SQL_INSTANCE> --description="pre-task029-staging-cutover"`) and record the Backup ID and timestamp.
2. **Verify baseline schema (`0000`):**
   - On an empty staging database, apply `drizzle/0000_illegal_major_mapleleaf.sql`. On an already-populated database, confirm the 17 baseline tables exist before proceeding.
3. **Run Read-Only Preflight (`0001_tenant_integrity_preflight.sql`):**
   - Execute `psql ... -v ON_ERROR_STOP=1 -f drizzle/0001_tenant_integrity_preflight.sql`.
   - **Expected outcome:** Queries 1 and 2 return `0` duplicate supplier rows; Query 3 returns `0` across every `bad_*` column. (Query 4 is informational only.)
   - **Stop condition:** If any preflight count is `> 0`, STOP immediately; do not apply `0001_tenant_integrity.sql`.
4. **Apply `0001`–`0003` in order:**
   - Check `pg_constraint` first if re-running against an existing DB (`0001` constraint additions are not `IF NOT EXISTS`).
   - Run `drizzle/0001_tenant_integrity.sql` (`BEGIN;...COMMIT;`).
   - Run `drizzle/0002_usage_quotas_and_tokens.sql` (`BEGIN;...COMMIT;`).
   - Run `drizzle/0003_storage_deletion_outbox.sql` (`BEGIN;...COMMIT;`).
5. **Verify schema completeness (read-only query):**
   - Confirm all 21 expected tables exist (`users`, `organizations`, `organization_memberships`, `invitations`, `sessions`, `suppliers`, `catalog_items`, `price_history`, `rfqs`, `rfq_items`, `stored_documents`, `quotations`, `quotation_lines`, `awards`, `award_allocations`, `audit_logs`, `rate_limit_buckets`, `organization_monthly_usage`, `ai_extraction_reservations`, `ai_token_usage_logs`, `storage_deletion_outbox`) and all 4 indexes exist on `storage_deletion_outbox`.

### Gate B — Fail-Closed Environment & Secret Readiness

Confirm in staging Cloud Run / Secret Manager (without logging or echoing values):
- [ ] `NODE_ENV="production"`
- [ ] `DEMO_MODE` unset or `"false"` (never `"true"`)
- [ ] `SESSION_SECRET` (`>= 32` chars, non-placeholder, distinct from `RATE_LIMIT_HMAC_SECRET`)
- [ ] `RATE_LIMIT_HMAC_SECRET` (`>= 32` chars, non-placeholder, distinct from `SESSION_SECRET`)
- [ ] `APP_URL="https://<staging-domain>"` and `ALLOWED_ORIGINS="https://<staging-domain>"`
- [ ] `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` (non-placeholder; Cloud SQL Unix socket `/cloudsql/...` or TLS `SQL_SSL="true"` + `SQL_SSL_CA`)
- [ ] `STORAGE_PROVIDER="s3"`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (private bucket; public access blocked; bucket CORS allows `GET` from `APP_URL` if needed)
- [ ] `RESEND_API_KEY`, verified `EMAIL_FROM`, and `CONTACT_NOTIFICATION_EMAIL` (real team inbox, not `@example.com`)
- [ ] `GEMINI_API_KEY` (valid server-side secret, never `VITE_` prefixed)
- [ ] `FIREBASE_CHECK_REVOKED` unset or `"true"` (and Cloud Run runtime service account holds Firebase Auth / Identity Toolkit read permission on `favorable-emblem-zxq1s`)
- [ ] `TRUST_PROXY_HOPS` matching exact proxy hop depth (`1` behind Cloud Run LB; `2` if behind CDN + LB)
- [ ] `CSP_MODE="report-only"` for initial staging validation, advancing to `CSP_MODE="enforce"` once verified

### Gate C — Live Dependency & Workflow Smoke Verification

1. **Deploy revision at `0%` traffic (`--no-traffic`)** or to isolated staging service.
2. **Verify readiness endpoints:**
   - `GET /api/health` → HTTP `200`, `database: "postgresql"`, `storageProvider: "s3"`, `emailProvider: "resend"`, `geminiConfigured: true`, `googleAuthConfigured: true`.
   - `GET /api/health/ready` → HTTP `200`, `status: "ready"`, `checks.database.ok: true`, `checks.storage.ok: true`, `checks.email.mode: "resend"`, `checks.email.configured: true`, `checks.email.senderValid: true`.
   - `GET /api/auth/me` → `demoMode: false`, `authenticated: false`.
   - `GET /api/public/config` → `demoModeEnabled: false`, `contactEmailConfigured: true`, `emailProviderMode: "resend"`, `googleAuthEnabled: true`.
3. **Verify Firebase Google Sign-In Authorized Domains:**
   - Ensure staging hostname (`*.run.app` and/or custom staging domain) is registered in Firebase Console → Authentication → Settings → Authorized Domains.
   - Sign in using Google popup in staging browser; confirm zero `auth/unauthorized-domain` or Identity Toolkit permission errors.
4. **Verify Live Gemini Extraction & Token Telemetry (`RUN_LIVE_GEMINI_TESTS` / staging smoke test):**
   - Against an isolated test organization on staging (using **fictional sample RFQ + fictional vendor quote PDF/XLSX only**), run quotation upload → Gemini `gemini-4-hydrogen` extraction → arithmetic check → verification → landed-cost comparison → award → PDF/XLSX export.
   - Verify `stored_documents` created in private S3/R2 bucket, signed download link loads inline/securely, and `ai_token_usage_logs` + `organization_monthly_usage` record real token counts (`usage_available = true`, non-null prompt/candidates/total tokens).
   - Delete a test quotation and run `npm run ops:maintenance` (or inspect `storage_deletion_outbox`) to verify object cleanup without orphaned objects.
5. **Verify Email Flows (Transactional + Contact Lead Capture):**
   - Register a test user with a real controlled test mailbox → verify verification email arrives from `EMAIL_FROM` (`SPF`/`DKIM`/`DMARC` pass) → click verification link → confirm single-use token reuse returns `400`/`404`.
   - Test password reset email and organization invite email.
   - Submit `/contact` test inquiry → confirm arrival at `CONTACT_NOTIFICATION_EMAIL`.
6. **Verify CSP Enforcement:**
   - Inspect browser console in `CSP_MODE="report-only"` across `/`, `/pricing`, `/contact`, Google Sign-In popup, PDF preview (`blob:`/`s3`), and Excel export.
   - Switch `CSP_MODE="enforce"` and repeat the critical UI flow check; confirm zero CSP violations.
7. **Check `org-kalyani-hydraulics` Ownership Status:**
   - Run `npm run org:bootstrap-owner -- --inspect --org-id=org-kalyani-hydraulics` and confirm expected status (`activeOwnerCount: 0` until explicitly claimed by authorized owner, or `1` after authorized claim).

---

## 4. Rollback Considerations & Failure Handling

- **If `/api/health/ready` returns `503`:** Do NOT shift traffic. Inspect `checks.database` vs `checks.storage` and structured JSON logs (`X-Request-Id`). Keep previous revision at `100%` or keep staging isolated.
- **If `0001`–`0003` migration fails mid-script:** Because each file wraps statements in `BEGIN;...COMMIT;`, PostgreSQL rolls back failed statements atomically. If a post-migration application incompatibility appears, execute the corresponding `*_rollback.sql` scripts in reverse order (`0003` → `0002` → `0001`), or restore from the pre-migration Cloud SQL backup (see `docs/BACKUP_AND_RECOVERY_RUNBOOK.md`).
- **If Google Sign-In fails in staging:** Check `auth/unauthorized-domain` (Firebase Console) vs Identity Toolkit IAM error (`FIREBASE_CHECK_REVOKED=true` requiring `roles/firebaseauth.viewer` or Firebase Admin SDK project permissions on the Cloud Run service account). Never set `FIREBASE_CHECK_REVOKED=false` in production/staging `NODE_ENV=production`—server startup intentionally fails closed.

## 5. Security Precautions

- Never set `DEMO_MODE=true` when `NODE_ENV=production` (server boot fails closed).
- Never use placeholder secrets (`MY_*`, `YOUR_*`, `CHANGEME`, `••••`).
- Never send real customer/supplier confidential quotations through non-isolated environments or commit them to Git.
- Verify `ERROR_WEBHOOK_URL` receives redacted 500 alerts without exposing credentials or PII.
