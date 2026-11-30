# NORUS QUOTEFLOW — Task 029 Executive Report

**Staging Readiness, Operational Trust & Controlled Customer Pilot Preparation**  
**Date:** 2026-11-30  
**Repository:** `NORUS-QUOTEFLOW` (`https://github.com/shivbhadrasingrana07-dotcom/NORUS-QUOTEFLOW`)  
**Scope:** Operational audit, database/migration/CI inspection, runbook engineering, 14-day assisted pilot preparation, AI unit-economics methodology, and legal/governance checklist.

---

## 1. Executive Verdict

### **`CONDITIONALLY READY FOR CONTROLLED PILOT`**

**Rationale:**  
The NORUS QUOTEFLOW application codebase is **engineering-ready** for an assisted pilot: dual authentication (`scrypt` + Firebase Google Sign-In), atomic verification/reset/invitation token handling, verified-email gating, multi-tenant SQL scoping, deterministic landed-cost math and arithmetic gates, `storage_deletion_outbox` (`0003`), fail-closed `NODE_ENV=production` guards, and the public commercial website (`/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, draft legal/trust routes) are all implemented and locally verified (`tsc --noEmit` 0 errors, `vite build` 1,979 modules, `83/101` tests passing with `18` external DB/live-Gemini skips).

However, **no external manufacturing customer may be onboarded to a live environment until the following conditional staging cutover and governance gates are executed and verified:**
1. Push verified Tasks 021–029 commits to GitHub and verify green `.github/workflows/ci.yml` execution on PostgreSQL 16 (`0000`–`0003` apply/rollback/reapply + full integration tests + Chromium E2E).
2. Provision isolated staging infrastructure (`NODE_ENV=production`, `DEMO_MODE=false`): Cloud SQL automated daily backups + 7-day PITR + on-demand snapshot, `0001_tenant_integrity_preflight.sql` + `0001`–`0003` migrations, private S3/R2 bucket (`STORAGE_PROVIDER=s3`), verified Resend DNS domain (`RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`), distinct `SESSION_SECRET` and `RATE_LIMIT_HMAC_SECRET`, `APP_URL`, `ERROR_WEBHOOK_URL`, Firebase Console Authorized Domains + Identity Toolkit IAM permission, and staging verification leading to `CSP_MODE=enforce`.
3. Execute `RUN_LIVE_GEMINI_TESTS=true` and synthetic multi-format extraction calibration against staging to verify `ai_token_usage_logs` and initial unit-cost observations.
4. Obtain adult legal business owner / guardian-managed signatory approval for the unpaid 14-day pilot participation & confidentiality terms (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`).

---

## 2. Technical Readiness Summary (Phase 1 Operational Audit)

> Strict classification distinguishing **implemented**, **configured**, **verified**, and **externally pending** controls based on current repository inspection (`server.ts`, `server/*.ts`, `src/db/index.ts`, `drizzle/*.sql`, `.github/workflows/ci.yml`, `firebase-applet-config.json`):

| # | Area Inspected | Classification | Evidence & Operational Note |
| :---: | :--- | :---: | :--- |
| **1** | **Staging vs Production Separation** | **`IMPLEMENTED BUT UNVERIFIED`** | Code enforces separate fail-closed guards (`NODE_ENV=production`, `APP_URL`, `ALLOWED_ORIGINS`, `SQL_*`, `S3_*`, `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`). Separate GCP staging vs. production projects/instances are not yet provisioned or observable from this sandbox. |
| **2** | **`NODE_ENV=production` & `DEMO_MODE=false` Startup Enforcement** | **`VERIFIED`** | `resolveDemoMode()` (`server.ts:190`) defaults demo OFF in `NODE_ENV=production` and throws on boot if `DEMO_MODE=true`; `tests/opsAndMonitoring.test.ts` and `tests/demoWorkspace.test.ts` verify startup failure behavior. |
| **3** | **PostgreSQL & Cloud SQL Connections (`SQL_*`, TLS/Proxy)** | **`IMPLEMENTED BUT UNVERIFIED`** | `src/db/index.ts` enforces non-placeholder `SQL_HOST`/`SQL_USER`/`SQL_PASSWORD`/`SQL_DB_NAME` in `NODE_ENV=production`, supports Cloud SQL Unix sockets (`/cloudsql/...`), and enforces `rejectUnauthorized: true` on TCP `SQL_SSL=true`. Live Cloud SQL instance connectivity was intentionally not probed from sandbox. |
| **4** | **Migrations `0000`–`0003`, Preflight & Rollbacks** | **`IMPLEMENTED BUT UNVERIFIED`** | All scripts exist in `drizzle/` (`0000`, `0001_preflight`, `0001`+rollback, `0002`+rollback, `0003`+rollback) and are wired into `.github/workflows/ci.yml`. `0001` passed prior CI Run `#12`; `0002` and `0003` await post-push remote CI PG16 run; none applied to managed Cloud SQL. |
| **5** | **Cloud SQL Automated Backups & 7-Day PITR** | **`NOT CONFIGURED`** *(Unverifiable from sandbox)* | Documented as mandatory pre-DDL gate in `docs/BACKUP_AND_RECOVERY_RUNBOOK.md`; GCP Cloud SQL instance backup/PITR status cannot be inspected or verified from local workspace. |
| **6** | **Private S3 / R2 Object Storage (`STORAGE_PROVIDER=s3`)** | **`NOT CONFIGURED`** *(Code `VERIFIED`)* | `createObjectStorageProvider()` (`server/objectStorage.ts:449`) fails closed in `NODE_ENV=production` unless `STORAGE_PROVIDER=s3` + valid `S3_*` credentials are provided; SigV4 signing, timeouts, and `storage_deletion_outbox` are unit-verified. Live R2/S3 bucket is not yet provisioned. |
| **7** | **Transactional Email (`RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`)** | **`NOT CONFIGURED`** *(Code `VERIFIED`)* | `createEmailProvider()` (`server/emailService.ts:168`) fails closed in `NODE_ENV=production` without valid `RESEND_API_KEY` + `EMAIL_FROM`; `server/publicContact.ts` supports `CONTACT_NOTIFICATION_EMAIL` and rejects placeholders. Live Resend API key & DNS `SPF`/`DKIM`/`DMARC` are not provisioned locally. |
| **8** | **Firebase Google Sign-In (`Authorized Domains` & IAM `FIREBASE_CHECK_REVOKED`)** | **`IMPLEMENTED BUT UNVERIFIED`** | `firebase-applet-config.json` configures `favorable-emblem-zxq1s` (`googleAuthEnabled: true`), and `resolveFirebaseCheckRevoked()` (`server/firebase-admin.ts:25`) defaults `true` and fails closed if disabled in `NODE_ENV=production`. Firebase Console Authorized Domains (`*.run.app`/custom domain) and Cloud Run service account Identity Toolkit IAM role require live GCP verification. |
| **9** | **Secrets (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `GEMINI_API_KEY`)** | **`NOT CONFIGURED`** *(Fail-closed guards `VERIFIED`)* | `getSigningSecret()`, `resolveRateLimitHmacSecret()`, and `getGeminiClient()` all reject missing/placeholder/identical secrets in `NODE_ENV=production`. Real staging/production Secret Manager secrets are external to repo. |
| **10** | **`APP_URL`, `ALLOWED_ORIGINS`, `COOKIE_SAMESITE` & `TRUST_PROXY_HOPS`** | **`NOT CONFIGURED`** *(Code `VERIFIED`)* | `resolveProductionAppUrl()`, `isOriginAllowed()`, `resolveCookieSameSite()`, and `resolveTrustProxySetting()` are implemented and unit-tested. Live canonical domain values await staging/prod deployment. |
| **11** | **`CSP_MODE=enforce` Readiness** | **`NOT CONFIGURED`** *(Code `VERIFIED`)* | `server.ts:411` defaults to `Content-Security-Policy-Report-Only` in `NODE_ENV=production` until `CSP_MODE=enforce` is set after staging validation (`buildProductionCspPolicy()` omits wildcards and `'unsafe-eval'`). |
| **12** | **Health Checks (`/api/health`, `/api/health/ready`), `ERROR_WEBHOOK_URL` & Logging** | **`IMPLEMENTED BUT UNVERIFIED`** *(Webhook `NOT CONFIGURED`)* | Correlation IDs (`X-Request-Id`), redacted JSON logs, `/api/health`, and `/api/health/ready` (`database`, `storage`, `email`, `gemini`, `googleAuth`) are unit-verified; `ERROR_WEBHOOK_URL` is unset and live Cloud Monitoring uptime checks are external. |
| **13** | **Scheduled Maintenance (`ops:maintenance` & `storage_deletion_outbox`)** | **`IMPLEMENTED BUT UNVERIFIED`** | `runScheduledMaintenance()` (`server/maintenance.ts`) uses PostgreSQL `pg_try_advisory_lock(842910384721)` and cleans sessions, invitations, expired tokens, rate buckets, orphan docs, `storage_deletion_outbox`, `.tmp` files, and expired AI reservations. Live PG16/Cloud Scheduler execution is external. |
| **14** | **`org-kalyani-hydraulics` Bootstrap Readiness** | **`NOT CONFIGURED`** *(CLI `VERIFIED`)* | `scripts/bootstrap-org-owner.ts` + `server/ownerBootstrap.ts` (`FOR UPDATE` locking, single-use claim token / direct promote, `409` duplicate guard) are implemented and unit-tested. Target DB still has `0` active owners until claimed by authorized email. |
| **15** | **Live Gemini Extraction & Token Telemetry (`ai_token_usage_logs`)** | **`BLOCKED`** *(Local key/live test unset)* | Schema (`0002`), reservation/commit/release logic (`usagePolicy.ts`), and `normalizeGeminiUsageMetadata()` (`geminiExtractor.ts`) are verified in unit tests; `RUN_LIVE_GEMINI_TESTS` is unset (`1` live test skipped; `tokenCostVerified: false`). |
| **16** | **Local Sandbox vs. Remote CI Verification Parity** | **`VERIFIED` *(Local Offline)* / `BLOCKED` *(Local PG16 & Live Gemini)*** | Local `tsc --noEmit`, `vite build`, `83` unit/HTTP/mocked-PG tests, and 3 Chromium E2E suites pass; local container lacks PG16 daemon (`17` PG tests skipped), and post-Task-021 remote GitHub Actions CI run awaits push. |

---

## 3. Database, Migration & CI Readiness Assessment (Phase 2)

- **Schema & Journal Architecture (`drizzle/`):**
  - `drizzle/meta/_journal.json` tracks **only** baseline `0000_illegal_major_mapleleaf.sql` (17 tables).
  - Additive hardening migrations `0001_tenant_integrity.sql`, `0002_usage_quotas_and_tokens.sql`, and `0003_storage_deletion_outbox.sql` (plus `0001_tenant_integrity_preflight.sql` and all three `*_rollback.sql` scripts) reside **outside** Drizzle's journal and MUST be executed explicitly in order via `psql -v ON_ERROR_STOP=1`.
- **PostgreSQL Version Compatibility:**
  - `0001_tenant_integrity.sql` uses column-list `ON DELETE SET NULL (<col>)` syntax introduced in **PostgreSQL 15+**, matching Cloud SQL PG 15/16+ and CI's `postgres:16-alpine` service.
- **Safety & Idempotency Analysis:**
  - `0001_tenant_integrity_preflight.sql` safely audits duplicate supplier names/GSTINs and 15 cross-organization parent/child joins read-only before applying `0001`.
  - `0001` (`BEGIN;...COMMIT;`) adds constraints without `IF NOT EXISTS` (intended for single clean application after preflight). `0002` and `0003` (`BEGIN;...COMMIT;`) use `IF NOT EXISTS` throughout.
  - All three rollbacks (`0003`, `0002`, `0001`) are transactional and cleanly drop their respective constraints/indexes/tables in reverse order. Note that rolling back `0002` or `0003` discards monthly usage/token logs or outbox retry rows, requiring an on-demand Cloud SQL backup first.
- **CI Workflow Verification (`.github/workflows/ci.yml`):**
  - `verify` job spins up `postgres:16-alpine`, runs `npm ci`, applies `0000` -> `0001_preflight` -> `0001` -> `0001_rollback` -> `0001` -> `0002` -> `0002_rollback` -> `0002` -> `0003` (verifies table + 4 indexes) -> `0003_rollback` (verifies dropped) -> `0003` -> verifies all **21 tables** and **4 outbox indexes**, then runs `npm run lint`, `npm test` (with `TEST_SQL_*` targeting PG16), and `npm run build`.
  - `browser-e2e` job runs `tests/browserE2E.mjs` and `tests/browserAuthInvitationE2E.mjs` under Chromium (`tests/browserPublicWebsiteE2E.mjs` is currently run locally; optionally can be added to CI in a subsequent step).
- **Confidence Level:** **High for CI/DDL correctness; Pending Live Execution** — confidence on managed Cloud SQL rises from *code-verified* to *operationally verified* once remote CI runs on the pushed branch and staging preflight/apply completes after an on-demand snapshot.

---

## 4. Operational Runbooks Created (Phase 3)

1. **`docs/STAGING_READINESS_CHECKLIST.md`** — Pre-migration snapshot & `0000`–`0003` gates, fail-closed env/secret checks, live `/api/health/ready`, Firebase Authorized Domains, Gemini telemetry smoke check, CSP report-only -> enforce graduation, and rollback/failure criteria.
2. **`docs/PRODUCTION_CONFIGURATION_RUNBOOK.md`** — Authoritative staging vs. production separation matrix, fail-closed startup table, Secret Manager practices, `TRUST_PROXY_HOPS` & CORS checks, and secret rotation impact notes.
3. **`docs/BACKUP_AND_RECOVERY_RUNBOOK.md`** — Daily backup + 7-day PITR baseline, pre-DDL snapshot gate, reverse-order schema rollback (`0003` -> `0002` -> `0001`), safe PITR clone-restore steps, `storage_deletion_outbox` recovery queries, and mandatory pre-launch restore drill.
4. **`docs/INCIDENT_RESPONSE_RUNBOOK.md`** — SEV-1..SEV-4 triage, `X-Request-Id` + `ERROR_WEBHOOK_URL` correlation, and specific playbooks for session/secret compromise (DB + Firebase `revokeRefreshTokens`), tenant anomaly checks, Gemini outages/reservation fairness, S3 errors, Resend failures, and malicious upload containment.
5. **`docs/CUSTOMER_PILOT_RUNBOOK.md`** — Pre-onboarding checklist (preserving `org-kalyani-hydraulics` isolation), Day 0–1 assisted onboarding, Day 2–13 daily monitoring, Day-7/14 check-in cadence, edge-case handling, and confidentiality rules.

---

## 5. Customer Pilot Readiness (Phase 4)

- **`docs/PILOT_PROGRAM.md`** — Defines the controlled, assisted **14-day pilot** for **1–3 manufacturing companies**, strict entry gates, Week-1 assisted vs. Week-2 independent workflow timeline, `$0`/`₹0` pilot commercial boundary, and strict prohibition against requesting confidential vendor quotes during cold outreach.
- **`docs/PILOT_ONBOARDING_GUIDE.md`** — Step-by-step guide covering workspace registration, email verification, currency/GST/VAT/UOM settings, 5-role RBAC invites, optional fictional sample RFQ walkthrough, and live RFQ verification/comparison/award exports.
- **`docs/PILOT_FEEDBACK_TEMPLATE.md`** — Structured Day-7 and Day-14 interview capture sheet linking observed DB/workflow data with qualitative pain-point and willingness-to-pay discovery.
- **`docs/PILOT_SUCCESS_METRICS.md`** — Tracks all **10 required pilot metrics** (RFQs processed, quotations received, manual correction frequency, comparison completion time, successful landed-cost comparisons, approval workflow usage, operational issues, weekly active usage, willingness to pay, and renewal/continued-use intent) plus clear Day-14 Pass / Iterate / Pause exit criteria.

---

## 6. Cost & Unit Economics Validation (Phase 5)

- **`docs/UNIT_ECONOMICS_VALIDATION.md`** — Clearly separates verified schema/telemetry instrumentation (`ai_token_usage_logs`, `organization_monthly_usage`, `GET /api/organization/usage` with `costVerified: false`) from unmeasured live realities (`RUN_LIVE_GEMINI_TESTS` not run; real supplier PDF token distributions and cloud invoices unknown).
- Documents the per-call and per-month Gemini cost formula on `gemini-4-hydrogen` (accounting for prompt, candidate, thinking, failed-attempt, and retry tokens), S3/R2 + Resend + Cloud Run + Cloud SQL infrastructure cost categories, hypothetical sensitivity tables (explicitly labeled unverified), and the exact Month-1 gross-margin calculation & staging calibration protocol.

---

## 7. Business, Legal & Governance Checklist (Phase 6)

- **`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`** — Non-legal-advice governance guide separating Stage A (controlled unpaid pilot) from Stage B (paid commercial launch), explicitly addressing:
  - Adult legal business owner / guardian-managed contractual authority (Indian Contract Act, 1872 Section 11) given founder under 18.
  - Chartered Accountant review for Indian GST, international SaaS export LUT/FEMA compliance, and business banking.
  - Legal counsel sign-off on Task 028's 4 `REVIEW DRAFT` website pages (`/privacy`, `/terms`, `/refund-policy`, `/security`) and DPDPA 2023 / GDPR data-processor commitments before removing draft notices or accepting paid subscriptions.
  - Legitimate adult KYB/KYC onboarding for payment gateways / Merchant-of-Record providers with strict zero-bypass of eligibility rules.

---

## 8. Low-Risk Improvements Applied (Phase 7)

Only one minimal, zero-risk documentation alignment edit was made outside the 13 new Task 029 files:
- **`docs/CONFIGURATION.md`:** Documented `CONTACT_NOTIFICATION_EMAIL` (present in `.env.example` and `server/publicContact.ts` since Task 028) and updated the stale line reference for `/api/health/ready` (`server.ts:762`). No application source code, database schemas, production configuration, or test logic were altered.

---

## 9. Verification Evidence (Freshly Observed After Final Edit)

| Check | Command | Outcome | Observed Result |
| :--- | :--- | :---: | :--- |
| **TypeScript Type Check** | `npm run lint` (`tsc --noEmit`) | **PASS** | `0` errors |
| **Unit, Demo & HTTP Integration Tests** | `npm test` (`tsx --test tests/*.test.ts`) | **PASS** | `101` total tests (`3` suites): `83` passed, `0` failed, `18` skipped (`17` disposable PostgreSQL tests + `1` live Gemini smoke test) |
| **Production Client Build** | `npm run build` (`vite build`) | **PASS** | `vite v8.3.8`, `1,979` modules transformed cleanly in `1.72s` (`dist/` generated) |
| **GitHub Actions PG16 CI & Live Cloud Services** | Remote `.github/workflows/ci.yml` / GCP | **PENDING EXTERNAL** | Not executed from sandbox (no local PG16 daemon, no git remote push authorized, no live Cloud SQL/S3/Resend/Gemini credentials configured) |

---

## 10. Top 5 Launch / Pilot Risks Remaining

1. **Unapplied Cloud SQL Migrations (`0001`–`0003`) & Pending Remote PG16 CI Execution:** Real PostgreSQL 16 verification of `0002` + `0003` and managed Cloud SQL execution (with backup/PITR verified) have not yet occurred.
2. **Unprovisioned External Production/Staging Dependencies:** Private S3/R2 bucket, Resend verified domain (`RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`), distinct secrets (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`), `APP_URL`, `ERROR_WEBHOOK_URL`, Firebase Authorized Domains + IAM role, and `CSP_MODE=enforce` are all external cutover prerequisites.
3. **Unmeasured Real-World AI Token COGS (`tokenCostVerified: false`):** Live `gemini-4-hydrogen` token counts on multi-page scanned manufacturing PDFs remain uncalibrated until staging telemetry runs complete.
4. **In-App Usage Visibility (`GET /api/organization/usage`):** Backend enforces extraction/storage caps (`429`), but `OrganizationView` / `SettingsView` does not yet render current quota consumption to end users.
5. **Legal & Adult Governance Sign-Off:** Draft trust/legal pages (`/privacy`, `/terms`, `/refund-policy`, `/security`) and pilot participation agreements require adult legal owner / guardian-managed entity review and professional legal/CA sign-off before external customer data processing or future billing.

---

## 11. Exact Step-by-Step Next Actions Before Pilot Customer #1

1. **Authorize Push & Confirm Remote CI:** Push verified repository state to GitHub and verify green `.github/workflows/ci.yml` (`verify` on PostgreSQL 16 + `browser-e2e`).
2. **Provision Isolated Staging Stack:** Set up staging Secret Manager secrets, private S3/R2 bucket, Resend domain DNS, `APP_URL`, `ERROR_WEBHOOK_URL`, Firebase Console Authorized Domains + Identity Toolkit IAM role, and Cloud SQL automated backups + 7-day PITR.
3. **Run Staging Backup & `0000`–`0003` Migrations:** Capture on-demand Cloud SQL backup, run `drizzle/0001_tenant_integrity_preflight.sql`, apply `0000`–`0003` via `psql -v ON_ERROR_STOP=1`, verify `org-kalyani-hydraulics` ownership status (`npm run org:bootstrap-owner -- --inspect`), and confirm `GET /api/health/ready` returns `200`.
4. **Calibrate Live Gemini Telemetry & Switch CSP to Enforce:** Run `RUN_LIVE_GEMINI_TESTS=true` and 5 fictional sample extractions on staging (`ai_token_usage_logs`), verify Google Sign-In + Resend + PDF/XLSX download + deletion outbox, and promote `CSP_MODE=enforce`.
5. **Complete Pilot Governance Sign-Off:** Obtain adult legal business owner / guardian-managed signatory approval on pilot participation/NDA/privacy notices (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`), then onboard **Pilot Customer #1** following `docs/CUSTOMER_PILOT_RUNBOOK.md` and `docs/PILOT_PROGRAM.md`.
