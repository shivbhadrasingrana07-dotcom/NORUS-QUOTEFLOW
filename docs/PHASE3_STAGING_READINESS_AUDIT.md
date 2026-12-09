# NORUS QUOTEFLOW — Phase 3 Staging Readiness Audit (Phase 3A Corrected)

**Audit Date:** 2026-12-09 (Phase 3A Read-Only Architecture Correction & Audit — Zero Provisioning)  
**Product:** NORUS QUOTEFLOW (AVORA B2B Procurement Quotation Intelligence SaaS for Indian Manufacturing SMEs)  
**Workspace Path:** `/app/applet`  

---

## 1. Repository State, Commit & CI Evidence Boundaries

| Verification Dimension | Verified Local Evidence | Unverified / Reported Boundary |
| :--- | :--- | :--- |
| **Git Repository Presence (`.git`)** | `.git` directory is **absent** in `/app/applet` (`NO_GIT_REPO`). | Live `git rev-parse HEAD` and remote GitHub Actions runs cannot be queried from this sandbox. |
| **Codebase & Packaging Baseline** | Pre-Phase-2 baseline recorded as `a999193c62a81a2cf05581ef1fa541070b2622b8`. All Phase 2 hardening, pool clamping, `Dockerfile` (`node:22-bookworm-slim`), and `.github/workflows/ci.yml` (`npm ci --include=dev`) updates are present on disk. | Remote GitHub Actions completion (`verify`, `browser-e2e`, `prod-csp-pg-e2e`, `docker-smoke`) is **owner-reported**. |
| **External Infrastructure & Gemini** | Zero external staging or production cloud infrastructure is provisioned. | Live DB/bucket connectivity, Firebase IAM revocation, DNS, backup PITR restore, and actual Gemini extraction cost remain **`UNVERIFIED`**. |

---

## 2. Executive Readiness Score: **82 / 100** (Engineering) | **NO-GO Today -> CONDITIONAL GO**

*(Phase 3A lowered engineering staging readiness from 86/100 to **82/100** after verifying in source code that inline PDF preview `<iframe src={signedUrl}>` collides with `buildProductionCspPolicy()` omitting `s3Origin` from `frame-src`, alongside Neon `-pooler` advisory lock incompatibility and Gemini retry/timeout telemetry blind spots.)*

| Domain | Weight | Score | Status | Code Evidence & Open Findings |
| :--- | :---: | :---: | :---: | :--- |
| 1. Container & Build Packaging | 10 | 9.5 | **PASS** | `Dockerfile`: multi-stage `node:22-bookworm-slim`, UID `1000` non-root, `--omit=dev`, `CMD ["node", "--import", "tsx", "server.ts"]`, `HEALTHCHECK` on `/api/health`. |
| 2. CI Pipeline & Supply Chain | 10 | 8.5 | **WARN** | `.github/workflows/ci.yml` runs `--include=dev`, PG 16 migration rollback/reapply, Playwright CSP E2E, `docker-smoke`. Track 4 high transitive `@grpc/grpc-js` advisories (`@firebase/firestore`, unused) + Vite `1.5 MB` single-chunk warning. |
| 3. Startup & Env Fail-Closed Guards | 10 | 10.0 | **PASS** | `server.ts`, `src/db/index.ts`, `server/stagingPreflight.ts` abort startup on `DEMO_MODE=true`, weak/shared secrets, `local` storage, or placeholder DB/S3/Resend values in `NODE_ENV=production`. |
| 4. Auth, Session & Firebase Revocation | 10 | 9.0 | **OPEN CFG** | `server/firebase-admin.ts:25-70` enforces `checkRevoked=true` in prod (`aud`/`iss` verified). Requires Cloud Run SA `roles/firebaseauth.viewer` IAM + Console Authorized Domains before staging auth passes. |
| 5. Database Migrations & Connection Limits | 10 | 8.5 | **WARN** | `drizzle/0000`–`0004` + `0001` preflight + advisory lock `739104285109`. **Phase 3A Finding:** `SQL_POOL_MAX` default `10` (`src/db/index.ts:91`) can exhaust `db-f1-micro` (`25` `max_connections`) at `>=3` Cloud Run instances; set `SQL_POOL_MAX=5` on small tiers & use dedicated-core Cloud SQL for pilots/prod. |
| 6. Private Storage & CSP PDF Preview | 10 | 5.5 | **BLOCKER** | `server/fileSecurity.ts` (25 MB, magic bytes, blocks `.svg/.html/.xlsm/.exe`) is strong. **2 Confirmed Gaps:** **(a)** `ExtractionReviewPane.tsx:599-600` loads presigned S3/R2 URL in `<iframe src>` while `server.ts:532` omits `s3Origin` from `frame-src` (prod CSP blocks PDF preview); **(b)** `objectStorage.ts:424-446` `.healthcheck` returns `403` instead of `404` if IAM omits `ListBucket`; cross-origin `<a download>` is ignored by browsers on `inline` URLs. |
| 7. AI Extraction Safety & Telemetry | 10 | 7.5 | **WARN** | `geminiExtractor.ts:32` (`gemini-4-hydrogen`), default `generativelanguage.googleapis.com` (no India residency; 55d Paid-Tier abuse retention), isolated `spreadsheetWorker.mjs`. **Gaps:** real token cost `UNVERIFIED`; `45s` timeouts/`429`/`503` retries log `usageAvailable: false` (`null`) even if upstream consumed input tokens. |
| 8. Scheduled Maintenance & Idempotency | 10 | 8.0 | **WARN** | `maintenance.ts:47,117` (`pg_try_advisory_lock(842910384721)`), `run-maintenance.ts`, `/api/ops/maintenance` (`404` default unless token set). **Phase 3A Finding:** session-level `pg_try_advisory_lock` is unsafe across Neon PgBouncer transaction-mode (`-pooler`); requires direct PG session endpoint or Cloud SQL. |
| 9. Observability, Health & Graceful Exit | 10 | 8.5 | **WARN** | `monitoring.ts` (`X-Request-Id`, `logEvent` secret redaction, 3s `ERROR_WEBHOOK_URL`), `server.ts:3387-3450` (`keepAliveTimeout=65s`, `SIGTERM` drain). Cloud Monitoring alert policies unprovisioned. |
| 10. Multi-Tenancy, RBAC & Outbox Safety | 10 | 9.0 | **PASS** | Composite `(organization_id, id)` FKs (`0001`), 5-role/14-perm RBAC (`server/rbac.ts`), org-scoped keys (`orgs/<org>/...`), `storage_deletion_outbox`, `sanitizeCsvCell`. |
| **TOTAL (Code & Architecture)** | **100** | **82.0** | **CONDITIONAL** | Synthetic staging allowed ONLY after resolving blockers `BLK-01..06` and passing the 16 Revised Staging Gates (`PHASE3_SECURITY_AND_DATA_FLOW.md`). |

---

## 3. Detailed Technical Blocker Audit (Section E Findings — All Currently **OPEN**)

> None of the 8 items below are marked resolved. Exact code evidence establishes their open status pending code fix, config change, or live staging execution.

| # | Blocker / Edge Case | Verified Repository Evidence | Risk / Impact | Status |
| :-: | :--- | :--- | :--- | :---: |
| **E.1** | **R2 `.healthcheck` & Least-Privilege IAM** | `server/objectStorage.ts:424-446` (`checkReadiness()`) executes signed `GET /.healthcheck` accepting only `res.ok` (`200`) or `404`. | Under strict object-only IAM without `ListBucket`, S3/R2 returns **`403 AccessDenied`** on non-existent `.healthcheck`, failing `/api/health/ready` with HTTP `503 degraded`. Must seed an empty `0`-byte `.healthcheck` object during bucket provisioning or verify `404` IAM behavior live. | **OPEN** |
| **E.2** | **Production CSP `frame-src` Blocks PDF Previews** | `server.ts:2844` passes `skipInlineDataUrl: true`; `ExtractionReviewPane.tsx:126,155,599-600` renders `<iframe src={resolvedDocumentUrl}>` using the presigned `S3_ENDPOINT` URL; `server.ts:521-547` (`buildProductionCspPolicy`) adds `s3Origin` to `img-src` and `connect-src`, **NOT** `frame-src` (`'self' blob: <firebase> accounts.google.com`). | **Confirmed Defect:** Under `NODE_ENV=production` + enforced CSP, inline PDF `<iframe>` previews **fail CSP enforcement**. Fix required before staging PDF sign-off: fetch signed URL via `connect-src` into an object `blob:` URL (matching `frame-src blob:`) OR add `s3Origin` to `frame-src`. | **OPEN (Code Fix Needed)** |
| **E.3** | **Bucket CORS & Signed URL Download Behavior** | `server/objectStorage.ts:249-250, 386-389` signs path-style URLs with `response-content-disposition=inline` (`300s` TTL); `ExtractionReviewPane.tsx:606-613` uses `<a href={resolvedDocumentUrl} download={name}>`. | (1) Fetching presigned URLs from browser JS (required for `blob:` PDF fix or inline preview verification) fails without bucket CORS allowing `GET`/`HEAD` from exact `APP_URL`; (2) Browsers ignore `<a download>` on cross-origin URLs, opening `inline` PDFs in-tab instead of saving to disk unless `blob:` or `?download=1` (`attachment`) is used. | **OPEN** |
| **E.4** | **Firebase Revocation-Check IAM** | `server/firebase-admin.ts:25-70`: `resolveFirebaseCheckRevoked()` forces `true` in production (`verifyIdToken(idToken, true)`). | Cloud Run SA fails token revocation checks without `roles/firebaseauth.viewer` (Identity Toolkit read permission) and staging hostname registered in Firebase Authorized Domains. | **OPEN** |
| **E.5** | **DB Connection Limits vs Cloud Run Scaling** | `src/db/index.ts:91-233`: `SQL_POOL_MAX` defaults to `10` (clamped `1..50`). Official Cloud SQL defaults: `db-f1-micro` = **`25`** connections, `db-g1-small` = **`50`**, `3.75 GiB` (`db-custom-1-3840`) = **`100`**. | At `max-instances=3` with default `SQL_POOL_MAX=10`, peak = `30` + maintenance CLI (`>25`), exhausting `db-f1-micro`. Enforce `SQL_POOL_MAX=5` for small/staging tiers (`max-instances <= 3`) and size dedicated-core `max_connections` (`>=100`) for pilots/prod. | **OPEN** |
| **E.6** | **Maintenance Job Auth & Pooler Idempotency** | `server/maintenance.ts:47,114-150` uses session lock `pg_try_advisory_lock(842910384721)`; `server.ts:3245-3284` gates `POST /api/ops/maintenance` (`404` when token unset, timing-safe SHA-256 Bearer check). | Session-level advisory locks work on Cloud SQL Auth Proxy sessions, **but are unsafe/unreliable on Neon PgBouncer transaction-mode (`-pooler`)** hosts. Maintenance jobs targeting Neon MUST use Neon's non-`-pooler` direct host. Preferred execution: IAM-triggered Cloud Run Job (`npm run ops:maintenance`). | **OPEN** |
| **E.7** | **Backup & Restore Verification** | `docs/DATABASE_BACKUP_AND_RECOVERY.md` & `docs/PHASE3_DATABASE_BACKUP_RESTORE.md` specify preflight + clone SQL checks; `scripts/apply-pg-migrations.ts` tracks `0000`–`0004`. | Zero live PITR clone restore drill or bucket Object Versioning recovery test has been executed yet (`UNVERIFIED`). | **OPEN** |
| **E.8** | **Gemini Usage Telemetry & Retry Accounting** | `server/geminiExtractor.ts:667-720, 926-939`; `server.ts:2835-2938`; `server/pgStore.ts:4256-4323, 4632-4663`. | Malformed JSON (`502`) preserves `tokenUsage` and writes to `ai_token_usage_logs`. **Gap:** Upstream timeouts (`45s`, HTTP `504`) and transient `429`/`503`/`ECONNRESET` retries (`AI_MAX_RETRIES=2`, up to `3` attempts) throw without `usageMetadata`, recording `usageAvailable: false` (`null`) locally even if upstream consumed input tokens. Also benchmark must verify whether `thoughtsTokenCount` is included inside `totalTokenCount` or disjoint. | **OPEN** |

---

## 4. Revised Consolidated Blocker Register (Staging & Pilot Cutover)

| Blocker ID | Severity | Description | Gate(s) Impacted |
| :---: | :---: | :--- | :---: |
| **BLK-01** | **Blocker** | External staging services (`Cloud Run`, `PostgreSQL`, `R2`/`GCS`, `Secret Manager`, `Resend DNS`, `Cloud Scheduler`) unprovisioned. | `GATE-01..16` |
| **BLK-02** | **Blocker (Code Fix)** | Production CSP `frame-src` blocks direct presigned S3/R2 `<iframe src>` PDF previews (`E.2`), plus cross-origin `download` & CORS verification (`E.3`). | `GATE-07`, `GATE-08` |
| **BLK-03** | **Blocker** | Firebase Console Authorized Domains + Cloud Run SA Identity Toolkit IAM (`E.4`) unconfigured. | `GATE-09` |
| **BLK-04** | **Blocker** | Least-privilege storage `.healthcheck` (`403` vs `404` on `E.1`) untested live against target bucket. | `GATE-06` |
| **BLK-05** | **Blocker (Pre-Pilot)** | Gemini `gemini-4-hydrogen` real token consumption, `thoughtsTokenCount` billing behavior, timeout/retry rates, and per-quote cost are **`UNVERIFIED`** (`E.8`). | `GATE-13` |
| **BLK-06** | **Blocker (Pre-Pilot)** | Isolated PITR clone restore drill (`E.7`) unexecuted; shared-core Cloud SQL excluded for customer pilots (`Phase 3A Sec A`). | `GATE-14` |
| **BLK-07** | **Medium (Pre-Pilot)** | Legal review required for **India DPDP Act 2023**, Cloudflare R2 lack of India residency (`auto`/`apac` hint only), and Gemini Developer API 55-day global abuse retention vs Vertex AI `asia-south1`. | `GATE-15` |
| **BLK-08** | **Low (Post-Staging)** | 4 transitive high `npm audit` advisories (`@grpc/grpc-js` under unused `@firebase/firestore`) & Vite `1.5 MB` single-bundle chunk warning. | Backlog |
