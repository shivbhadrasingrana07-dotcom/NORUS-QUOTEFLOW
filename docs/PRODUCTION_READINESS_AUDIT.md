# NORUS QUOTEFLOW — Production Readiness Audit

**Audit Baseline:** Remote `main` `deb4ee5499946985378a6252766b7aa18af27da3` (CI **Run `#43`**) + Final Production Readiness Code/Doc Updates  
**Product:** NORUS QUOTEFLOW (B2B Pre-PO Supplier Quotation Intelligence for Indian Manufacturing SMEs)  
**Overall Launch Decision:** **`NO-GO` FOR PUBLIC LAUNCH** *(Application code is **`CODE_READY` [`100%`]** and **`CI_VERIFIED`**; staging infrastructure, live Gemini calibration, production PITR/cutover, commercial billing, and `18+` adult legal governance remain external prerequisites.)*

---

## 1. Executive Audit Summary

NORUS QUOTEFLOW is architecturally complete as a multi-tenant full-stack TypeScript/React/Express/PostgreSQL platform (`21` relational tables across `drizzle/0000`–`0004`, consolidated SHA-256 `schema_migrations` runner, private S3/R2 document storage with outbox retry, dual `scrypt` + Firebase OAuth auth, isolated spreadsheet worker subprocess, server-side `@google/genai` extraction, deterministic arithmetic verification gate, and formula-backed Excel/PDF Comparative Statement exports).

During this final production-readiness audit, four concrete operational AI cost & stability safeguards were identified and closed at the application layer:
1. **Immediate AI Extraction Kill-Switch (`AI_EXTRACTION_ENABLED`):** Setting `AI_EXTRACTION_ENABLED="false"` halts live `POST /api/rfqs/:rfqId/quotes/extract` calls immediately with HTTP `503` **before** reserving quota or contacting Gemini, without stripping `GEMINI_API_KEY` from readiness checks or disrupting the offline demo preview.
2. **Pasted Quote Text Character Cap (`AI_MAX_TEXT_CHARS`):** Bounded between `1,000` and `1,000,000` characters (default `120,000`), enforced cleanly with HTTP `413` before quota reservation on both authenticated and demo extraction routes to prevent token-bomb payloads.
3. **Configurable Extraction Timeout (`AI_EXTRACTION_TIMEOUT_MS`):** Configurable bounded timeout (`5,000`–`120,000` ms, default `45,000` ms) in `extractQuotationWithTelemetry()`, preserving explicit caller overrides.
4. **Optional Per-Org Monthly Token Budget Guard (`AI_MONTHLY_TOKEN_BUDGET`):** When configured, enforces a hard UTC-month total token cap inside `PgDataStore.reserveExtractionAndStorageQuota()` and `InMemoryUsageQuotaCoordinator.reserve()` (`MONTHLY_TOKEN_BUDGET_EXCEEDED`, HTTP `429`).

---

## 2. Domain-by-Domain Readiness Verification

| Domain | Application Code & Tests | Runtime / External Prerequisites | Audit Verdict |
| :--- | :--- | :--- | :---: |
| **Authentication & Sessions** | `scrypt` (`N=16384`), timing-safe HMAC signatures, revocable SHA-256 Postgres `sessions` (max `10` active/user), atomic verification/reset/invite tokens, `FIREBASE_CHECK_REVOKED=true` prod fail-closed, `409` OAuth pre-hijack guard. | Firebase Authorized Domains (`*.run.app` + custom domain) and Cloud Run service account Identity Toolkit read permission (`roles/firebaseauth.viewer` or Firebase Admin SDK role). | **Code PASS / Infra Pending** |
| **Multi-Tenancy & RBAC** | Strict `organizationId` SQL scoping, composite tenant FKs (`0001`), 5-role RBAC (`owner`/`admin`/`buyer`/`approver`/`viewer`), `FOR UPDATE` last-owner protection, `org:bootstrap-owner` CLI. | Execute `npm run org:bootstrap-owner` in staging & production for ownerless migrated org `org-kalyani-hydraulics`. | **Code PASS / Infra Pending** |
| **Database Schema & Migrations** | `21` Drizzle PG tables, consolidated SHA-256 ledger (`public.schema_migrations`), advisory lock `739104285109`, non-mutating `--dry-run`, remote `--target` + `--confirm-backup-id` safety guards; verified in CI Run `#43` PG16. | Apply `0000`–`0004` against provisioned staging & production Cloud SQL PG16 with daily backups + 7-day PITR + clone restore timing drill. | **CI PG16 PASS / Live DB Pending** |
| **Document Ingestion & Storage** | Magic-byte checks, `25 MB` max upload, ZIP-bomb/nested-path/macro `415`/`422`, `128 MB / 5s` isolated `spreadsheetWorker.mjs`, S3 SigV4 (`15s`/`5s` timeouts), `storage_deletion_outbox` (`0003`), formula-escaped exports. | Provision separate staging and production S3/R2 buckets with 100% public access blocked, versioning enabled, and bucket CORS configured if needed. | **Code PASS / Bucket Pending** |
| **AI Extraction & Unit Economics** | Server-only `GEMINI_API_KEY`, transactional quota reservation/release (`60`/`250`/`800`), `Idempotency-Key`, token telemetry (`ai_token_usage_logs`), plus new `AI_EXTRACTION_ENABLED`, `AI_MAX_TEXT_CHARS`, `AI_EXTRACTION_TIMEOUT_MS`, and `AI_MONTHLY_TOKEN_BUDGET` guards. | Run `staging:verify --mode=live-staging --enable-live-gemini` to verify live model schema accuracy (`costVerified: true`) and capture real INR/document COGS across Indian SME PDFs/XLSXs. | **Code PASS / Live Calibration Pending** |
| **HTTP Security & Runtime** | `CSP_MODE=enforce` verified in CI `prod-csp-pg-e2e` Run `#43`, HSTS, COOP, CSRF double-submit, strict `APP_URL`/`ALLOWED_ORIGINS` CORS, `/24` & `/64` Postgres HMAC rate limiter, unified `redactSensitiveText()`, `65s` keep-alive + `SIGTERM` drain. | Configure Secret Manager, `CSP_MODE=enforce`, exact `TRUST_PROXY_HOPS`, `ERROR_WEBHOOK_URL`, `/api/health/ready` alerting, and `ops:maintenance` Cloud Scheduler cron. | **CI PG16 PASS / Runtime Pending** |
| **Commercial, Legal & Marketplace** | Honest public routes (`/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/security`) with zero false SOC 2 / ISO claims. | Adult (`18+`) signatory/entity governance, qualified counsel removal of `REVIEW DRAFT` banners, server-side seat (`3`/`10`/`25`) & multi-org (`1`/`1`/`3`) caps, MoR billing webhooks, custom domain, `90s` video + screenshots, pilot reviews. | **BLOCKED (Track A/B External)** |

---

## 3. Dependency Hygiene & Runtime Packaging

- **Runtime Entry & Build:** `tsx` is listed in `dependencies`, and `package.json` defines `build: vite build` and `start: NODE_ENV=production tsx server.ts`, supporting `npm ci --omit=dev` cleanly once `dist/` is built.
- **`xlsx` Removal Confirmed:** `xlsx@0.18.5` was replaced by `read-excel-file@9.3.20` and `write-excel-file@4.1.1` (`0` known advisories).
- **Advisory Triage (`0` Critical):** Remaining advisories sit in `@grpc/grpc-js` (bundled inside `firebase` client Firestore subtree; only `firebase/app` + `firebase/auth` are imported) and CLI-only `esbuild` via `drizzle-kit`. Never run speculative major upgrades on `firebase`, `drizzle-kit`, or `vite` right before cutover.

---

## 4. Open Engineering vs. External Items

- **Open P0/P1 Application Code Defects:** **`0` verified remaining.**
- **Mandatory External Pre-Launch Gates (Track A Pilot -> Track B Public Launch):**
  1. Synchronize local repo updates cleanly to `main` and verify green CI (`verify`, `browser-e2e`, `prod-csp-pg-e2e`).
  2. Establish `18+` adult signatory/corporate legal entity & replace `REVIEW DRAFT` legal notices (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`, `docs/TRUST_AND_LEGAL_REVIEW.md`).
  3. Provision isolated staging Cloud SQL, S3/R2, Resend DNS, Firebase domains/IAM, Secret Manager, and pass `staging:verify --mode=live-staging --enable-live-gemini --strict-gate` (`STAGING_VERIFIED` + `costVerified: true`).
  4. Execute PITR restore drill, provision isolated production environment, claim `org-kalyani-hydraulics`, complete `1–3` Track A pilots, and build Track B billing/seat caps before self-serve launch.
