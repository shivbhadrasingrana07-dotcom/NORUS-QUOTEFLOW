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

## 2. Executive Readiness Score: **89 / 100** *(Phase 3B)* | **CONDITIONAL GO for synthetic staging**

*(Phase 3A scored `82/100`; Phase 3B resolved local code defects `E.2` CSP `frame-src`, `E.3` attachment download UX, `E.5` staging pool guards, `E.6` PgBouncer `-pooler` advisory-lock guards, `E.7` PITR restore drill runbook, and `E.8` null failure telemetry logging — verified locally with `6/6` Phase 3B tests and `133` total unit/integration passes. Live cloud cutover & paid pilots remain blocked pending external provisioning and `GATE-01..16`.)*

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

## 3. Detailed Technical Blocker Audit (`Phase 3B` Status Sync)

> Local code/runbook resolutions are verified in `docs/PHASE3B_TECHNICAL_BLOCKER_RESOLUTION.md` and `docs/PHASE3B_TEST_EVIDENCE.md`; items requiring live cloud IAM, bucket provisioning, or live drills remain open externally.

| # | Blocker / Edge Case | Phase 3B Implementation & Repository Evidence | Risk / Remaining External Action | Status |
| :-: | :--- | :--- | :--- | :---: |
| **E.1** | **R2 `.healthcheck` & Least-Privilege IAM** | `server/objectStorage.ts:431-462`: Fail-closed `403` check preserved with `.healthcheck` + `s3:GetObject` diagnostic guidance and clean response body cancellation. | Apply least-privilege IAM (without `ListBucket`) and seed empty `.healthcheck` object during bucket provisioning (`GATE-06`). | **Hardened / Live Probe Pending** |
| **E.2** | **Production CSP `frame-src` PDF Preview** | `server.ts:488-563`: `buildProductionCspPolicy()` now injects validated non-wildcard `s3Origin` into `frame-src`. | Verify live PDF `<iframe>` load in staging browser under `CSP_MODE=enforce` (`GATE-07`). | **Code Resolved** |
| **E.3** | **Bucket CORS & Signed Download Behavior** | `server/objectStorage.ts`, `server.ts`, `ExtractionReviewPane.tsx`: `?disposition=attachment` signed download support implemented; UI uses attachment signed URLs on download clicks. | Configure exact-origin `APP_URL` `GET`/`HEAD` CORS rule on staging bucket (`GATE-08`). | **Code Resolved / Bucket CORS Pending** |
| **E.4** | **Firebase Revocation-Check IAM** | `server/firebase-admin.ts:25-70`: `checkRevoked=true` enforced in production; `firebase-applet-config.json` verified. | Grant Cloud Run SA `roles/firebaseauth.viewer` & add staging domain to Authorized Domains (`GATE-09`). | **Verified Code / Console IAM Pending** |
| **E.5** | **DB Connection Limits vs Cloud Run Scaling** | `src/db/index.ts`, `server/stagingPreflight.ts`: Exported `CLOUD_SQL_TIER_LIMITS` + `evaluatePoolCapacityForTier()`; preflight warns when staging `SQL_POOL_MAX > 5`; `.env.example` updated. | Set `SQL_POOL_MAX="5"` and `max-instances<=3` on `db-f1-micro` / `db-g1-small` staging (`GATE-05`). | **Code Resolved** |
| **E.6** | **Maintenance Job Auth & Pooler Idempotency** | `src/db/index.ts`, `scripts/*.ts`, `server.ts`, `server/stagingPreflight.ts`: Fail-closed guards reject `-pooler` endpoints for advisory-locked migrations & maintenance. | Point Cloud Run Jobs (`db:migrate:apply`, `ops:maintenance`) at direct PG host or Cloud SQL Auth Proxy (`GATE-12`). | **Code Resolved** |
| **E.7** | **Backup & Restore Verification** | `docs/PHASE3_DATABASE_BACKUP_RESTORE.md` Sec 3 & 5: Complete reproducible synthetic-data PITR clone & versioned object drill runbook + sign-off template added. | Execute timed PITR restore drill on live staging before pilot promotion (`GATE-14`). | **Runbook Ready / Drill Unexecuted** |
| **E.8** | **Gemini Usage Telemetry & Retry Accounting** | `server/geminiExtractor.ts`, `server.ts:2898-2926`: `504`/`429`/retry exceptions explicitly emit `usageAvailable: false` (`null` tokens) via `ai_extraction_failed` without fabrication. | Execute `RUN_LIVE_GEMINI_TESTS=true` benchmark in staging to measure real per-quote cost (`GATE-13`). | **Code Resolved / Live Cost UNVERIFIED** |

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
