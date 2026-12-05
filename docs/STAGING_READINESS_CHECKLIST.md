# Staging Readiness Checklist — NORUS QUOTEFLOW

> **Scope:** Controlled staging cutover (`Task 039`) prior to live AI calibration and onboarding Pilot Customers #1–#3.
> **Important:** Staging must be completely isolated from any future production environment (separate Cloud SQL instance/database, separate S3/R2 bucket, separate `SESSION_SECRET` and `RATE_LIMIT_HMAC_SECRET`, separate `APP_URL`, separate Firebase Authorized Domains entry). Never copy real customer production data into unisolated dev sandboxes, and never print or commit secret values into repository files or logs.

---

## 1. Prerequisites

- **Target branch:** Latest verified commit pushed to GitHub (`main`) with GitHub Actions `.github/workflows/ci.yml` passing all three jobs: `verify` (PostgreSQL 16 migrations + rollbacks + `npm run lint` + `npm test` + `npm run build`), `prod-csp-pg-e2e` (fresh PG16 + `NODE_ENV=production` + `CSP_MODE=enforce` Chromium smoke), and `browser-e2e`. *(Verified remote baseline: commit `deb4ee5499946985378a6252766b7aa18af27da3`, CI Run `#43`; sync local production-readiness updates first. Companion guide: `docs/STAGING_DEPLOYMENT_GUIDE.md`; evidence tracker: `docs/TASK_046_STAGING_VERIFICATION.md`.)*
- **GCP / Cloud Resources:** Provisioned staging Cloud Run service, Cloud SQL PostgreSQL **15+** instance (`postgres:16` recommended to match CI), Google Secret Manager access, private S3/Cloudflare R2 bucket, Resend account with verified DNS domain, and Firebase project `favorable-emblem-zxq1s` console access.
- **Explicit Pre-Change Authorization:** Confirm maintenance/change approval from the technical owner before touching any staging database or IAM binding.

## 2. Responsible Roles

| Role | Responsibilities |
| :--- | :--- |
| **Release / DevOps Engineer** | `npm run staging:preflight`, Cloud SQL snapshot, `db:migrate:schema -- --dry-run` / `--apply`, Secret Manager & Cloud Run revision deployment, CSP progression, `/api/health/ready` checks |
| **Application Security / Auth Owner** | Secret generation (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`), Firebase Authorized Domains, Identity Toolkit IAM check, CORS & cookie audit |
| **Pilot Program Manager / Founder** | Post-deployment E2E smoke test, `org-kalyani-hydraulics` owner bootstrap verification, Pilot Customer #1 workspace readiness sign-off |

---

## 3. Infrastructure & Provider Readiness Separation Matrix (Areas A–F)

| Area | 1. Implemented in Code | 2. Configuration Required | 3. External Provider Action Required | 4. Verification Evidence Still Missing |
| :--- | :--- | :--- | :--- | :--- |
| **A. Managed PostgreSQL / Cloud SQL** | `src/db/index.ts` (`validateProductionSqlConfig`, `buildPgSslConfig`), `server/migrationRunner.ts` (`0000`–`0004`, `0001` preflight, SHA-256 `schema_migrations`, advisory lock `739104285109`, `--dry-run`, rollback limits), `server/targetGuard.ts` | Non-placeholder `SQL_HOST` (`/cloudsql/...` or TLS host), `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_PORT`; `SQL_SSL="true"` + `SQL_SSL_CA` if TCP; `--target=staging --confirm-backup-id=<ID>` on mutations | Provision staging Cloud SQL PG16 instance/DB, enable daily backups + 7-day PITR, grant Cloud Run SA `roles/cloudsql.client`, capture on-demand snapshot | Live Cloud SQL `--status` / `--dry-run` / `--apply` output, backup ID, PITR clone restore drill timing |
| **B. Private S3 / R2 Storage** | `server/objectStorage.ts` (`S3CompatibleStorageProvider` AWS SigV4 + `15s`/`5s` timeouts; `NODE_ENV=production` fails closed if `STORAGE_PROVIDER !== 's3'`), `server/storageDeletionOutbox.ts` (`0003` retry) | `STORAGE_PROVIDER="s3"`, `S3_ENDPOINT` (`https://`), `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (dedicated staging bucket) | Create private bucket with 100% public access blocked, enable bucket versioning & lifecycle retention, generate least-privilege S3 keys, set CORS `GET` if browser previews fetch signed URLs | Live staging `PUT`/`GET`/SigV4 download + quotation-delete `storage_deletion_outbox` test & `/api/health/ready` `checks.storage.ok=true` |
| **C. Transactional Email (Resend)** | `server/emailService.ts` (`ResendEmailProvider` retries/timeouts/key redaction; `NODE_ENV=production` fails closed without key/sender), `server/publicContact.ts` | `RESEND_API_KEY`, verified `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL` (monitored staging/ops inbox, non-`@example.com`), `APP_URL` | Verify sending domain DNS (`SPF`, `DKIM`, `DMARC`) in Resend and generate scoped API key | Live verification, password-reset, invitation, and `/contact` email receipt confirming headers/links work end-to-end |
| **D. Firebase Authentication** | `src/lib/firebase.ts` (`Auth`-only scopes), `server/firebase-admin.ts` (`verifyFirebaseIdToken`, `aud`/`iss` checks, `FIREBASE_CHECK_REVOKED` prod fail-closed `true`), `409` OAuth pre-hijack guard | `FIREBASE_CHECK_REVOKED` unset or `"true"`, valid `firebase-applet-config.json` (`favorable-emblem-zxq1s`), `APP_URL` | Add staging hostname (`https://staging...` / `*.run.app`) to Firebase Auth → Authorized Domains; grant Cloud Run SA Identity Toolkit read permission (`roles/firebaseauth.viewer` or Firebase Admin SDK role) | Live browser Google Sign-In popup + `checkRevoked=true` token verification on deployed staging URL |
| **E. App Security & Isolation** | Fail-closed startup validation, `scrypt`, DB `nf_session` + CSRF, 5-role RBAC, rate limiters (`rate_limit_buckets`), strict CORS, `buildProductionCspPolicy()`, `redactSensitiveText`, `ownerBootstrap.ts` | `NODE_ENV="production"`, `DEMO_MODE` unset/`"false"`, distinct `>=32`-char `SESSION_SECRET` & `RATE_LIMIT_HMAC_SECRET`, `CSP_MODE="report-only"` -> `"enforce"`, `TRUST_PROXY_HOPS`, `COOKIE_SAMESITE="lax"`, `ALLOWED_ORIGINS` | Bind secrets in Secret Manager (`roles/secretmanager.secretAccessor`), configure HTTPS load balancer/custom domain TLS & verify exact proxy hop count | Staging response header audit (`CSP`, `HSTS`, `SameSite`, `COOP`), zero CSP violations in `report-only` & `enforce`, cross-tenant/rate-limit probe, `org-kalyani-hydraulics` claim check |
| **F. Monitoring, AI & Maintenance** | `/api/health`, `/api/health/ready`, `X-Request-Id` JSON logs, `ERROR_WEBHOOK_URL` hook, `server/geminiExtractor.ts`, `ai_token_usage_logs`, advisory-locked `npm run ops:maintenance` | `GEMINI_API_KEY` (server-side only), `ERROR_WEBHOOK_URL` (`https://`), `MAINTENANCE_INTERVAL_MINUTES="360"` (or `"0"` with Cloud Scheduler) | Create incoming alert webhook, configure Cloud Monitoring uptime alert on `/api/health/ready` (`503`), schedule `ops:maintenance` cron (if `0`), set GCP AI billing budget alerts | Live `ERROR_WEBHOOK_URL` redacted 500 delivery test, `/api/health/ready` uptime alert trigger check, live `RUN_LIVE_GEMINI_TESTS=true` calibration updating `UNIT_ECONOMICS_VALIDATION.md` |

---

## 4. Staging Readiness Verification Steps

### Gate 0 — Offline Configuration & Isolation Preflight
Before connecting to staging Cloud SQL or deploying a revision:
```bash
npm run staging:preflight -- --env=staging
# Optional machine-readable check (fails exit 1 on any FAIL):
npm run staging:preflight -- --env=staging --json
```
- Confirm `summary.failed === 0`, `connectivityVerified: false` is understood as config-only, and staging identifiers (`DEPLOY_ENV=staging`, `SQL_*`, `APP_URL`, `S3_BUCKET`) pass isolation checks (optionally supply `PROD_APP_URL`, `PROD_SQL_DB_NAME`, `PROD_S3_BUCKET` to assert zero accidental overlap).

### Gate A — Pre-Migration Database Snapshot & Consolidated Migration (`drizzle/0000`–`0004`)

> **CRITICAL:** Use the consolidated SHA-256 ledger runner (`npm run db:migrate:schema` / `scripts/apply-pg-migrations.ts`) to keep `public.schema_migrations`, `0000`–`0004`, and `0001` preflight checks synchronized under PostgreSQL advisory lock `739104285109`.

1. **Create on-demand Cloud SQL backup BEFORE running any DDL:**
   - Capture an on-demand backup (`gcloud sql backups create --instance=<STAGING_SQL_INSTANCE> --description="pre-staging-cutover"`) and record the verified Backup ID and timestamp.
2. **Inspect schema ledger & run non-mutating `--dry-run` plan:**
   ```bash
   npm run db:migrate:schema -- --status --target=staging
   npm run db:migrate:schema -- --dry-run --target=staging
   ```
   - Review `steps` (`0000`–`0004`), `preflightPreview` (runs read-only `0001` duplicate/cross-org checks if `0000` tables exist), and `rollbackLimitations` (`0000` irreversible; `0002`–`0004` rollbacks drop tables/columns).
   - If upgrading an existing database whose baseline `0000` tables already exist without a `schema_migrations` record, verify `0000` structural completeness and baseline with `--baseline=0000 --target=staging --confirm-backup-id=<BACKUP_ID>`.
3. **Apply Migrations Atomically (`0000`–`0004`):**
   ```bash
   npm run db:migrate:schema -- --apply --target=staging --confirm-backup-id=<BACKUP_ID>
   ```
   - Automatically enforces `--target=staging` + non-empty `--confirm-backup-id` (refuses production-labeled targets cleanly), runs `0001` preflight assertions, and records SHA-256 checksums in `public.schema_migrations`.
4. **Verify schema completeness (read-only status):**
   - Run `npm run db:migrate:schema -- --status --target=staging` and confirm all `21` application tables exist (`users`, `organizations`, `organization_memberships`, `invitations`, `sessions`, `suppliers`, `catalog_items`, `price_history`, `rfqs`, `rfq_items`, `stored_documents`, `quotations`, `quotation_lines`, `awards`, `award_allocations`, `audit_logs`, `rate_limit_buckets`, `organization_monthly_usage`, `ai_extraction_reservations`, `ai_token_usage_logs`, `storage_deletion_outbox`) plus `public.schema_migrations`, `suppliers_org_active_idx`, and `audit_logs_org_created_id_idx`.

### Gate B — Fail-Closed Environment & Secret Readiness

Verified via `npm run staging:preflight -- --env=staging` against Secret Manager bindings (without logging values):
- [ ] `NODE_ENV="production"` and `DEPLOY_ENV="staging"`
- [ ] `DEMO_MODE` unset or `"false"` (never `"true"`)
- [ ] `SESSION_SECRET` (`>= 32` chars, non-placeholder, distinct from `RATE_LIMIT_HMAC_SECRET`)
- [ ] `RATE_LIMIT_HMAC_SECRET` (`>= 32` chars, non-placeholder, distinct from `SESSION_SECRET`)
- [ ] `APP_URL="https://<staging-domain>"` and `ALLOWED_ORIGINS="https://<staging-domain>"`
- [ ] `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` (non-placeholder; Cloud SQL Unix socket `/cloudsql/...` or TLS `SQL_SSL="true"` + `SQL_SSL_CA`)
- [ ] `STORAGE_PROVIDER="s3"`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (private staging bucket; public access blocked; bucket CORS allows `GET` from `APP_URL` if needed)
- [ ] `RESEND_API_KEY`, verified `EMAIL_FROM`, and `CONTACT_NOTIFICATION_EMAIL` (real team inbox, not `@example.com`)
- [ ] `GEMINI_API_KEY` (valid server-side secret, never `VITE_` prefixed)
- [ ] `FIREBASE_CHECK_REVOKED` unset or `"true"` (and Cloud Run runtime SA holds Identity Toolkit read permission on `favorable-emblem-zxq1s`)
- [ ] `TRUST_PROXY_HOPS` matching exact proxy hop depth (`1` behind Cloud Run LB; `2` if behind CDN + LB)
- [ ] `COOKIE_SAMESITE="lax"` (unless embedded inside an authorized HTTPS iframe)
- [ ] `CSP_MODE="report-only"` for initial staging validation, advancing to `CSP_MODE="enforce"` once verified

### Gate C — Live Dependency & Workflow Smoke Verification

1. **Deploy revision at `0%` traffic (`--no-traffic`)** to the isolated staging service.
2. **Verify readiness endpoints:**
   - `GET /api/health` → HTTP `200`, `database: "postgresql"`, `storageProvider: "s3"`, `emailProvider: "resend"`, `geminiConfigured: true`, `googleAuthConfigured: true`.
   - `GET /api/health/ready` → HTTP `200`, `status: "ready"`, `checks.database.ok: true`, `checks.storage.ok: true`, `checks.email.mode: "resend"`, `checks.email.configured: true`, `checks.email.senderValid: true`.
   - `GET /api/auth/me` → `demoMode: false`, `authenticated: false`.
   - `GET /api/public/config` → `demoModeEnabled: false`, `contactEmailConfigured: true`, `emailProviderMode: "resend"`, `googleAuthEnabled: true`.
3. **Verify Firebase Google Sign-In Authorized Domains:**
   - Ensure staging hostname is registered in Firebase Console → Authentication → Settings → Authorized Domains.
   - Sign in using Google popup in staging browser; confirm zero `auth/unauthorized-domain` or Identity Toolkit permission errors.
4. **Verify Live Gemini Extraction & Token Telemetry (`RUN_LIVE_GEMINI_TESTS=true`):**
   - Against an isolated test organization on staging (using **fictional sample RFQ + fictional vendor quote PDF/XLSX only**), run quotation upload → Gemini `gemini-4-hydrogen` extraction → arithmetic check → verification → landed-cost comparison → award → PDF/XLSX export.
   - Verify `stored_documents` created in private S3/R2 bucket, signed download link loads securely, and `ai_token_usage_logs` + `organization_monthly_usage` record real token counts (`usage_available = true`, non-null prompt/candidates/total tokens).
   - Delete a test quotation and run `npm run ops:maintenance` to verify `storage_deletion_outbox` object cleanup without orphaned objects.
5. **Verify Email Flows (Transactional + Contact Lead Capture):**
   - Register a test user with a real controlled test mailbox → verify verification email arrives from `EMAIL_FROM` (`SPF`/`DKIM`/`DMARC` pass) → click verification link → confirm single-use token reuse returns `400`/`404`.
   - Test password reset email, organization invitation + retry flow, and `/contact` inquiry receipt at `CONTACT_NOTIFICATION_EMAIL`.
6. **Verify CSP Enforcement:**
   - Inspect browser console in `CSP_MODE="report-only"` across `/`, `/pricing`, `/contact`, Google Sign-In popup, PDF preview (`blob:`/`s3`), and Excel export.
   - Switch `CSP_MODE="enforce"` and repeat the critical UI flow check; confirm zero CSP violations.
7. **Check & Guard `org-kalyani-hydraulics` Ownership Bootstrap:**
   ```bash
   npm run org:bootstrap-owner -- --inspect --org-id=org-kalyani-hydraulics --target=staging
   ```
   - Confirm `activeOwnerCount: 0` until explicitly claimed by authorized founder.
   - To issue a single-use claim token safely (redacted by default; pass `--reveal-claim-url` only in an interactive private operator shell):
     ```bash
     npm run org:bootstrap-owner -- --issue-token --org-id=org-kalyani-hydraulics --confirm-org=org-kalyani-hydraulics --target=staging --email="<authorized-founder-email>" --ttl-hours=72 --reveal-claim-url
     ```
   - Deliver the one-time URL out-of-band (never log/ticket it), verify founder completes sign-up / verified Google Sign-In, then confirm `activeOwnerCount: 1` and `FIRST_OWNER_BOOTSTRAPPED` / `OWNER_CLAIM_TOKEN_ISSUED` audit entries.

### Gate D — Automated Integration Evidence & Release Gate (`npm run staging:verify`)

Run the evidence-based verification CLI against the isolated staging target (never production):
```bash
# Safe local pipeline check (synthetic doubles; never implies live readiness):
npm run staging:verify -- --mode=synthetic --json

# Authorized live staging verification (only reaches STAGING_VERIFIED if ALL mandatory checks PASS):
npm run staging:verify \
  --mode=live-staging \
  --confirm-live-staging \
  --operator-authorized \
  --target=staging \
  --staging-url="https://<staging-domain>" \
  --send-test-email --test-email="<approved-ops-mailbox>" --approved-test-recipients="<approved-ops-mailbox>" \
  --enable-live-gemini \
  --strict-gate \
  --json --out=reports/staging-verification-evidence.json
```
- Confirm `releaseGate.status === "STAGING_VERIFIED"`, all 5 readiness dimensions (`configurationReadiness`, `connectivityReadiness`, `workflowReadiness`, `securityReadiness`, `operationalReadiness`) report `verifiedLive: true` with `failed === 0`, `blocked === 0`, `notRun === 0`, and `cleanupSummary.failed === 0`.
- Remember: `STAGING_VERIFIED` validates the **isolated staging environment only** (`productionReadinessStatus: "NOT_AUTHORIZED_STAGING_ONLY"`) and never authorizes production launch without separate production cutover, backups, and legal governance.

---

## 5. Rollback Considerations & Failure Handling

- **If `/api/health/ready` returns `503`:** Do NOT shift traffic. Inspect `checks.database` vs `checks.storage` and structured JSON logs (`X-Request-Id`). Keep staging isolated or roll back traffic to previous healthy revision.
- **If `0001`–`0004` migration triggers post-apply incompatibility:** Notice `0002`–`0004` rollbacks drop tables/columns destructively (export/snapshot first!). Run `npm run db:migrate:schema -- --rollback-to=<0003|0002|0001|0000> --confirm-destructive-rollback --target=staging --confirm-backup-id=<BACKUP_ID>`, or restore from the pre-migration Cloud SQL backup (`docs/BACKUP_AND_RECOVERY_RUNBOOK.md`). Note `0000` is irreversible via script.
- **If Google Sign-In fails in staging:** Check `auth/unauthorized-domain` (Firebase Console) vs Identity Toolkit IAM error (`FIREBASE_CHECK_REVOKED=true` requiring `roles/firebaseauth.viewer` or Firebase Admin SDK project permissions on the Cloud Run service account). Never set `FIREBASE_CHECK_REVOKED=false` in `NODE_ENV=production`.

## 6. Security Precautions

- Never set `DEMO_MODE=true` when `NODE_ENV=production` (server boot and `staging:preflight` fail closed).
- Never use placeholder secrets (`MY_*`, `YOUR_*`, `CHANGEME`, `••••`).
- Never send real customer/supplier confidential quotations through non-isolated environments or commit them to Git.
- Verify `ERROR_WEBHOOK_URL` receives redacted 500 alerts without exposing credentials or PII.
