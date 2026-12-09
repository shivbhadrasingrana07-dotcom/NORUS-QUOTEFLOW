# NORUS QUOTEFLOW — Phase 3 Staging Readiness Audit

**Audit Date:** 2026-12-09 (Audit & Blueprint Phase — Read-Only, No External Provisioning)  
**Product:** NORUS QUOTEFLOW (Procurement Quotation Intelligence SaaS for Indian Manufacturing SMEs)  
**Workspace Path:** `/app/applet`  

---

## 1. Repository State, Commit & CI Evidence Boundaries

| Verification Dimension | Verified Local Evidence | Unverified / Reported Boundary |
| :--- | :--- | :--- |
| **Git Repository Presence (`.git`)** | `.git` directory is **absent** in the local `/app/applet` sandbox (`NO_GIT_REPO`). | Live local `git rev-parse HEAD` and `git status` cannot be executed inside this sandbox. |
| **Baseline & Phase 2 Code State** | Pre-Phase-2 baseline recorded in handoff notes as `a999193c62a81a2cf05581ef1fa541070b2622b8`. All Phase 2 hardening, pool/budget caps, `Dockerfile`, and `.github/workflows/ci.yml` fixes (`npm ci --include=dev`, `node:22-bookworm-slim`, `CSP_MODE=enforce`, `COOKIE_SAMESITE=lax`, `reports/phase2-handoff/`) are present on disk. | Remote GitHub HEAD commit SHA and live GitHub Actions Run status could not be queried from `/app/applet` (reported green by repository owner for `verify`, `browser-e2e`, `prod-csp-pg-e2e`, and `docker-smoke`). |
| **External Cloud Environments** | Zero staging or production cloud resources provisioned (`Cloud Run`, `Cloud SQL`, `Neon`, `R2`/`GCS`, `Secret Manager`, `Resend`, `Cloud Scheduler` are unprovisioned). | Live network connectivity, DNS propagation, IAM token revocation permissions, and actual Gemini extraction token costs remain **`UNVERIFIED`** pending staging deployment. |

---

## 2. Executive Readiness Score: **86 / 100** (Engineering) | **NO-GO Today -> CONDITIONAL GO**

- **Code & Packaging Readiness (86 / 100):** Application security controls, PostgreSQL schema/migration discipline, multi-stage Docker packaging, fail-closed startup guards, cost/token kill-switches, and graceful `SIGTERM` shutdown are production-grade.
- **Cloud Provisioning & Live Verification Readiness (0 / 100 today):** No external cloud infrastructure is provisioned yet; therefore immediate staging cutover is **`NO-GO` today** and **`CONDITIONAL GO`** strictly once the blocking items in Section 4 are executed.

| Domain | Weight | Score | Status | Primary Evidence |
| :--- | :---: | :---: | :---: | :--- |
| 1. Container & Build Packaging | 10 | 9.5 | **PASS** | `Dockerfile` (`node:22-bookworm-slim`, 2-stage, UID `1000` non-root, `--omit=dev`, `CMD ["node", "--import", "tsx", "server.ts"]`, `HEALTHCHECK` on `/api/health`) |
| 2. CI Pipeline & Supply Chain | 10 | 8.5 | **WARN** | `.github/workflows/ci.yml` (`npm ci --include=dev`, PG 16 migration rollback+reapply, Playwright CSP E2E, `docker-smoke`); 4 high transitive `@grpc/grpc-js` advisories in `package-lock.json` |
| 3. Startup & Env Fail-Closed Guards | 10 | 10.0 | **PASS** | `server.ts`, `src/db/index.ts`, `server/stagingPreflight.ts` reject `DEMO_MODE=true`, weak/shared secrets, local storage, or placeholder DB/Resend/S3 config in `NODE_ENV=production` |
| 4. Auth, Session & Firebase Revocation | 10 | 9.5 | **PASS** | `server/firebase-admin.ts` (`resolveFirebaseCheckRevoked()` enforces `true` in prod, verifies `aud`/`iss` vs `firebase-applet-config.json`), Postgres `sessions`, CSRF timing-safe check |
| 5. Database Schema, Migrations & Pool | 10 | 9.5 | **PASS** | `drizzle/0000`–`0004` with `0001_tenant_integrity_preflight.sql`, SHA-256 ledger (`schema_migrations`), advisory lock `739104285109`, PgBouncer `-pooler` compatibility, `max` clamped `1..50` |
| 6. Private Storage & Upload Security | 10 | 7.0 | **GAPS** | `server/fileSecurity.ts` (25 MB limit, magic bytes, blocks `.svg/.html/.xlsm/.exe`). **2 Staging Gaps:** (a) S3 `403` vs `404` on `/api/health/ready` if IAM lacks `ListBucket`; (b) `buildProductionCspPolicy()` omits `s3Origin` from `frame-src` |
| 7. AI Extraction Safety & Cost Controls | 10 | 8.0 | **WARN** | `server/geminiExtractor.ts` + `server/usagePolicy.ts` (`gemini-4-hydrogen`, isolated `spreadsheetWorker.mjs`, kill-switch, token/page/retry/budget caps). **Gap:** Real PDF token cost `UNVERIFIED` |
| 8. Scheduled Maintenance & Outbox | 10 | 8.5 | **WARN** | `server/maintenance.ts` (`842910384721`), `scripts/run-maintenance.ts`, `storage_deletion_outbox`, `/api/ops/maintenance`. **Gap:** Cloud Scheduler + Cloud Run Job not yet provisioned |
| 9. Observability, Health & Graceful Exit | 10 | 8.5 | **WARN** | `server/monitoring.ts` (`X-Request-Id`, `logEvent` secret redaction, 3s `ERROR_WEBHOOK_URL`), `server.ts:3387-3450` (`keepAliveTimeout=65s`, `SIGTERM` drain). **Gap:** Cloud Monitoring alert policies unprovisioned |
| 10. Multi-Tenancy, RBAC & Data Safety | 10 | 9.0 | **PASS** | Composite tenant FKs (`0001`), 5-role / 14-permission RBAC (`server/rbac.ts`), org-prefixed S3 keys (`orgs/<org>/docs/<doc>/<file>`), `sanitizeCsvCell` formula escaping, outbox DB-ref check |
| **TOTAL (Code & Architecture)** | **100** | **86.0** | **CONDITIONAL** | Ready for controlled staging provisioning once external prerequisites & 2 storage/CSP verifications are completed |

---

## 3. Detailed 14-Domain Audit Findings

### 3.1 Dockerfile & Packaging (`Dockerfile`, `.dockerignore`)
- **Verified Strength:** Multi-stage `node:22-bookworm-slim` build (`build` runs `npm ci --include=dev --ignore-scripts && npm run build`; `runtime` installs production-only via `npm ci --omit=dev --ignore-scripts && npm cache clean --force`). Copies only `dist/`, `server/`, `server.ts`, `tsconfig.json`, `src/types.ts`, `src/db/`, `src/lib/`, `drizzle/`, `scripts/`, `public/`, `firebase-applet-config.json`, `metadata.json`.
- **Execution & Healthcheck:** Drops root to `USER node` (UID `1000`), exposes `3000`, uses direct `CMD ["node", "--import", "tsx", "server.ts"]` (receives `SIGTERM` cleanly as PID 1 without `npm` shell wrapping), and probes `http://127.0.0.1:${PORT}/api/health`.
- **Minor Observation:** `drizzle/` and `scripts/` are present in runtime so the image can execute `node --import tsx scripts/apply-pg-migrations.ts --apply` and `scripts/run-maintenance.ts` cleanly as Cloud Run Jobs using the exact tested image digest.

### 3.2 Dependencies, Supply Chain & Frontend Bundle (`package.json`, `package-lock.json`)
- **Build vs Runtime Separation:** `vite`, `@vitejs/plugin-react`, `tailwindcss`, `typescript`, `esbuild`, and `drizzle-kit` sit cleanly in `devDependencies`. Runtime uses `@google/genai`, `express`, `drizzle-orm`, `pg`, `firebase-admin`, `multer`, `read-excel-file`, `write-excel-file`, `jspdf`, `tsx`.
- **Advisory Debt (Non-Blocking for Staging, Track for Hygiene):** Prior audit recorded 4 high transitive advisories in `@firebase/firestore` -> `@grpc/grpc-js ~1.9.0`. The application does **not** use Firestore (`postgresql` + `firebase/auth` only). Avoid `npm audit fix --force` downgrades; evaluate modular `firebase/auth` import cleanup or package update in a dedicated maintenance PR.
- **Bundle Warning:** Vite builds a single large `>500 kB` chunk (`~1.5 MB` minified, due to `jspdf`/`jspdf-autotable` and dashboard views). Non-blocking for staging functionality; dynamic code-splitting can trim first-load latency post-staging.

### 3.3 Startup Configuration & Fail-Closed Production Guards (`server.ts`, `server/stagingPreflight.ts`)
- When `NODE_ENV=production`:
  - `DEMO_MODE=true` **throws and aborts boot** (`resolveDemoMode` in `server.ts:438-455`).
  - Missing or placeholder `APP_URL`, `SESSION_SECRET` (`<32` chars), `RATE_LIMIT_HMAC_SECRET` (`<32` chars or identical to `SESSION_SECRET`), `SQL_*` credentials, `STORAGE_PROVIDER !== 's3'`, or missing `RESEND_API_KEY` / invalid `EMAIL_FROM` **aborts startup cleanly**.
  - `CSP_MODE` defaults to `'enforce'` even when unset (`resolveCspMode`), eliminating accidental report-only staging/prod deployments.
  - `COOKIE_SAMESITE` defaults to `'Lax'` with `Secure` + `HttpOnly` (`resolveCookieSameSite`), avoiding accidental `SameSite=None` exposure.

### 3.4 Authentication & Firebase (`server/firebase-admin.ts`, `server/pgStore.ts`)
- **Verified:** `resolveFirebaseCheckRevoked()` enforces `checkRevoked=true` in production and throws if `FIREBASE_CHECK_REVOKED='false'` is explicitly configured.
- **Staging Action Required:**
  1. Cloud Run runtime service account needs **Firebase Authentication Viewer / Identity Toolkit Read** IAM permission so `verifyIdToken(idToken, true)` can call `getUser` revocation checks.
  2. Exact staging origin (e.g., `https://staging.<domain>`) must be added to **Firebase Console → Authentication → Settings → Authorized domains** (without this, Google Sign-In popup/redirect fails in browser).
  3. Cookie signing/rotation works transparently via opaque Postgres-backed session IDs in `sessions`, keyed behind `SESSION_SECRET` HMAC for signed tokens.

### 3.5 Database Schema, Migrations & Pooling (`src/db/index.ts`, `server/migrationRunner.ts`, `drizzle/`)
- **Schema Completeness:** 21 application tables + `public.schema_migrations` (`0000`–`0004`), multi-tenant composite FKs (`0001_tenant_integrity.sql` + preflight audit script), AI reservation & monthly token ledgers (`0002`), durable deletion outbox (`0003`), supplier archival & composite audit log index (`0004`).
- **Pool Safety:** `resolvePgPoolConfig()` defaults to `max=10` (values `>50` clamp with warning to `50`), `idleTimeoutMillis=30000`, `connectionTimeoutMillis=15000`, `query_timeout=30000`, `statement_timeout=30000`. Automatically detects `-pooler.` / `SQL_PG_BOUNCER=true` to omit startup `statement_timeout` rejected by Neon/PgBouncer transaction pooling.
- **Note on Existing Docs Drift:** Legacy `docs/DEPLOYMENT_ARCHITECTURE.md:92` references `node:22-alpine` (outdated; `Dockerfile` already uses `node:22-bookworm-slim`). Phase 3 documents supersede stale architecture details without altering Phase 2 code.

### 3.6 Private Object Storage & Browser PDF Rendering (`server/objectStorage.ts`, `server/fileSecurity.ts`, `server.ts`)
- **Strengths:** 25 MB upload limit (`multer`), extension blocklist (`.exe/.html/.svg/.xlsm/.zip`), strict magic-byte validation (`fileSecurity.ts`), AWS SigV4 presigned GET URLs (`30..3600`s TTL, default `300`s), `orgs/<org>/docs/<doc>/<file>` prefix scoping, path-style URL construction (`endpoint.origin/bucket/key`).
- **Two Concrete Staging Findings to Verify/Resolve Before Launch:**
  1. **S3 `/api/health/ready` IAM `403` vs `404` Nuance (`server/objectStorage.ts:424-446`):** `S3CompatibleStorageProvider.checkReadiness()` sends signed `GET /.healthcheck` and treats HTTP `200` or `404` as healthy. On AWS S3/R2, if the scoped IAM user lacks `s3:ListBucket`, requesting a missing object returns **`403 AccessDenied` instead of `404 NoSuchKey`**, causing `/api/health/ready` to return HTTP `503 degraded`! **Staging Fix Options:** Either seed a 0-byte `.healthcheck` object in the bucket OR grant `ListBucket` scoped to the bucket OR adjust IAM accordingly and verify via `/api/health/ready`.
  2. **CSP `frame-src` vs Direct Presigned S3/R2 PDF Preview (`server.ts:521-547`):** `buildProductionCspPolicy()` adds `s3Origin` to `img-src` and `connect-src`, **not** `frame-src` (`frame-src 'self' blob: <firebase> https://accounts.google.com`). Presigned R2/S3 URLs carry `response-content-disposition=inline`. If the UI renders direct S3/R2 URLs inside an `<iframe src="...">`, enforced CSP will block it unless either fetched via `fetch()` (`connect-src`) into a `blob:` URL, opened in a new tab, or `s3Origin` is included in `frame-src` alongside bucket CORS `GET` from `APP_URL`. This **must be tested live in Staging Gate #5**.

### 3.7 Gemini AI Extraction & Cost Controls (`server/geminiExtractor.ts`, `server/usagePolicy.ts`)
- Model pinned to `gemini-4-hydrogen` (`GEMINI_EXTRACTION_MODEL`, line `32`); spreadsheets parsed inside an isolated child process (`spreadsheetWorker.mjs`) with stripped environment secrets (`env: { NODE_OPTIONS: '' }`), timeout, and heap limit.
- Safety controls: `AI_EXTRACTION_ENABLED` kill-switch (`503`), `AI_MAX_TEXT_CHARS=120000`, `AI_MAX_PDF_PAGES=25`, `AI_MAX_OUTPUT_TOKENS=8192`, `AI_MAX_RETRIES=2`, `AI_EXTRACTION_TIMEOUT_MS=45000`, atomic reservation (`ai_extraction_reservations`), and optional `AI_MONTHLY_TOKEN_BUDGET`.
- **Staging Gap:** Live Gemini cost per Indian manufacturing PDF/Excel quotation has **never been measured against real/synthetic non-mocked PDFs** (`costVerified: false` in `usagePolicy.ts:795`).

### 3.8 Background Maintenance (`server/maintenance.ts`, `scripts/run-maintenance.ts`)
- Advisory-locked (`pg_try_advisory_lock(842910384721)`) batch (`500`) cleanup covers expired sessions, expired invitations, expired verification/reset tokens, expired rate-limit buckets, orphaned documents (`>1h`), `storage_deletion_outbox` retries (up to 10 attempts with exponential backoff), and expired AI reservations.
- Cloud Run scale-to-zero suspends `setInterval` timers cleanly, so **production/staging MUST set `MAINTENANCE_INTERVAL_MINUTES=0`** and invoke either a Cloud Run Job (`npm run ops:maintenance`) or authenticated `POST /api/ops/maintenance` (`MAINTENANCE_WEBHOOK_TOKEN >= 32` chars, SHA-256 timing-safe verify) on a Cloud Scheduler `0 */6 * * *` cron.

### 3.9 Health, Monitoring & Graceful Shutdown (`server/monitoring.ts`, `server.ts`)
- `/api/health` (fast liveness for container/startup probes) and `/api/health/ready` (`SELECT 1` DB latency + S3 readiness probe -> `200`/`503`).
- Structured JSON logs via `logEvent()` with `X-Request-Id` correlation and regex/key redaction; `ERROR_WEBHOOK_URL` sends redacted 500 error alerts with a 3s timeout.
- `httpServer.keepAliveTimeout = 65_000` and `headersTimeout = 66_000` avoid GFE/Cloud Run LB `502` races. `SIGTERM`/`SIGINT` triggers `closeIdleConnections()`, HTTP server drain, `defaultPool.end()`, and a 10s force-exit safety timer.

---

## 4. Prioritized Blocking & Pre-Cutover Issue Register

| ID | Severity | Issue Description | Current Status | Resolution Owner / Gate |
| :---: | :---: | :--- | :--- | :--- |
| **BLK-01** | **Blocker** | External staging resources unprovisioned (PostgreSQL 16 DB, R2/GCS private bucket, Secret Manager secrets, Resend domain DNS, Cloud Run service, Cloud Scheduler). | Open | Infra / Account Owner before staging deploy |
| **BLK-02** | **Blocker** | Firebase Console Authorized Domains (`staging.<domain>`) and Cloud Run SA Identity Toolkit IAM permission (`checkRevoked=true`) unconfigured. | Open | Firebase Project Admin before live auth smoke |
| **BLK-03** | **Blocker** | Actual Gemini (`gemini-4-hydrogen`) token consumption and per-quotation extraction cost (`USD`/`INR`) on realistic Indian manufacturing quotes are **UNVERIFIED**. | Open | Run `docs/PHASE3_GEMINI_COST_BENCHMARK.md` in staging |
| **BLK-04** | **High** | `.healthcheck` readiness (`403` vs `404` on S3/R2 when `ListBucket` omitted) and R2 bucket CORS + CSP `frame-src`/`blob:` interaction for inline PDF previews are untested live. | Open | Staging Gate (`PHASE3_SECURITY_AND_DATA_FLOW.md`) |
| **BLK-05** | **Medium** | `npm audit` flags 4 high transitive advisories in unused `@grpc/grpc-js` (`@firebase/firestore`), and Vite emits `>500 kB` single-bundle chunk warning (`~1.5 MB`). | Accepted for staging / track post-staging | Backlog PR after staging verification |
| **BLK-06** | **Medium** | Legal/privacy review needed for DPDP Act 2023 & cross-border subprocessors (Gemini API, Cloudflare R2 global vs GCS `asia-south1`, Resend US). | Pending Counsel | Qualified Indian legal counsel prior to customer onboarding |
| **BLK-07** | **Low** | Legacy `docs/DEPLOYMENT_ARCHITECTURE.md:92` still states `node:22-alpine`. Phase 3 blueprint supersedes it. | Superseded by Phase 3 docs | Clean up legacy doc in follow-up doc sync |
