# NORUS QUOTEFLOW — TASK 041: Independent Baseline & Full-Stack Engineering Audit

**Audit Date:** 2026-12-04  
**Product:** NORUS QUOTEFLOW (B2B Pre-PO Procurement & Supplier Quotation Intelligence)  
**Verified Remote Baseline (`main`):** Commit `688ad11362a5ed5ee12e66ec0182b044766a6b11` (`feat: add staging verification and release gates`, `2026-12-04T05:05:59Z`)  
**Remote CI Evidence (`688ad113`):** GitHub Actions Run `#38` (`47271336481`) — `verify` (PostgreSQL 16 + unit/integration suites), `browser-e2e` (Demo + Auth/Invitation + Public Website Playwright suites), and `prod-csp-pg-e2e` (`NODE_ENV=production`, `CSP_MODE=enforce`, `STORAGE_PROVIDER=s3`, real PostgreSQL 16 Playwright verification) all completed with status `success`.  
**Local Workspace State:** `200/200` initial file parity verified against `688ad113`, plus local unpushed hardening/accessibility updates and `tests/task041HardeningAndA11y.test.ts` applied and verified locally.

---

## 1. Executive Summary

NORUS QUOTEFLOW has a substantially complete, multi-tenant full-stack procurement application architecture spanning React 19 + Vite (`src/`), an Express + TypeScript backend (`server.ts`, `server/`), Drizzle ORM PostgreSQL 16 schema and migration chain (`src/db/schema.ts`, `drizzle/0000`–`0004`), deterministic landed-cost and arithmetic verification engines, Gemini-backed multimodal extraction with explicit human math verification gates, and operational preflight/verification CLIs (`scripts/`).

During independent inspection of the `688ad113` baseline, six genuine engineering, runtime packaging, security-logging, and UI accessibility gaps were identified and fixed locally in the repository:

| ID | Area | Confirmed Finding in Baseline `688ad113` | Resolution Applied Locally |
| :--- | :--- | :--- | :--- |
| `T041-ENG-01` | Runtime Packaging | `package.json` `"start": "NODE_ENV=production tsx server.ts"` relied on `tsx` inside `devDependencies`, causing `npm ci --omit=dev && npm start` production container builds to fail. | Moved `"tsx": "^4.21.0"` from `devDependencies` to `dependencies` in `package.json`. |
| `T041-ENG-02` | Cloud Run Lifecycle | Direct HTTP startup in `server.ts` lacked Cloud Run / GFE idle keep-alive alignment (`keepAliveTimeout > 60s`) and lacked `SIGTERM`/`SIGINT` graceful shutdown draining `maintenanceTimer`, HTTP sockets, and `defaultPool`. | Configured `httpServer.keepAliveTimeout = 65_000`, `httpServer.headersTimeout = 66_000`, and `SIGTERM`/`SIGINT` graceful shutdown in `server.ts`. |
| `T041-SEC-01` | CORS Configuration | `createApp({ appUrl })` validated `options.appUrl` in production mode, but `getAllowedOrigins()` only read `process.env.APP_URL`, ignoring programmatic `options.appUrl`. | Updated `getAllowedOrigins(explicitAppUrl)` and `isOriginAllowed(...)` to honor `validatedProdAppUrl ?? options.appUrl`. |
| `T041-SEC-02` | Log Hygiene | Six error log paths in `server.ts` (`register_verification_email_failed`, `forgot_password_email_failed`, `storage_rollback_delete_failed`, `quota_reservation_release_failed`, and both `storage_post_delete_failed` branches) logged raw `err.message` without `redactSensitiveText(...)`. | Wrapped all six log sites with `redactSensitiveText(...)` and added automated log-redaction regression coverage. |
| `T041-UX-01` | React Resilience | Root application (`src/main.tsx` / `src/App.tsx`) lacked a React `ErrorBoundary`, leaving uncaught rendering exceptions as a blank white screen. | Created `src/components/ErrorBoundary.tsx` and wrapped both root `<App />` (`src/main.tsx`) and the authenticated workspace `<main>` pane (`src/App.tsx`). |
| `T041-A11Y-01` | Keyboard & ARIA | `RfqCreateModal`, `AuthView`, `OrganizationView`, `DashboardView`, `SecondaryViews`, and `ExtractionReviewPane` had missing dialog/Escape handling, missing `role="alert"` banners, unlabeled controls, and mouse-only clickable table rows. | Added `role="dialog"`/`Escape` handling, `role="alert"` error banners, `<label htmlFor>` / `aria-label` associations, and `tabIndex={0}` + `Enter`/`Space` keyboard row activation while preserving all Playwright selectors. |

**External/Non-Code Blockers Remaining:** Local disposable PostgreSQL 16 was not running in the sandbox environment (`20` PG16 integration subtests + `1` live Gemini smoke test skipped locally, though PG16 tests passed in CI Run `#38`). Live Cloud SQL, private S3/R2 object storage, verified Resend DNS/API, Firebase Console Authorized Domains, live `GEMINI_API_KEY` (`costVerified: false`), billing/MoR, and adult legal governance remain unprovisioned outside the repository.

---

## 2. Architecture & Codebase Inventory

| Layer | Key Modules Inspected | Verified Implementation Notes |
| :--- | :--- | :--- |
| **Database & Schema** | `src/db/schema.ts`, `src/db/index.ts`, `drizzle/0000`–`0004`, `server/migrationRunner.ts` | Multi-tenant PostgreSQL schema (`organizations`, `users`, `organization_members`, `user_sessions`, `verification_tokens`, `organization_invitations`, `owner_claim_tokens`, `suppliers`, `catalog_items`, `rfqs`, `rfq_items`, `quotations`, `quotation_lines`, `stored_documents`, `award_decisions`, `audit_logs`, `rate_limit_buckets`, `organization_usage`, `usage_reservations`, `gemini_usage_logs`, `storage_deletion_outbox`). Includes preflight & rollback scripts `0001`–`0004`. |
| **Core Backend API** | `server.ts`, `server/pgStore.ts`, `server/demoWorkspace.ts`, `server/rbac.ts` | Fail-closed production checks (`SESSION_SECRET`, distinct `RATE_LIMIT_HMAC_SECRET`, `APP_URL`, `STORAGE_PROVIDER=s3`, `RESEND_API_KEY`, `SQL_*`, `FIREBASE_CHECK_REVOKED=true`). Enforces CSRF, strict CORS, CSP report-only/enforce toggle, HSTS, COOP, and DB-backed + HMAC IP/account rate limiting. |
| **Extraction & Costing** | `server/geminiExtractor.ts`, `server/normalization.ts`, `server/spreadsheetWorker.mjs`, `server/fileSecurity.ts` | Strict magic-byte validation, zip-entry bounds, isolated child-process spreadsheet parser (`--max-old-space-size`, timeout), deterministic INR/multi-currency landed cost normalization, and arithmetic `Qty * Rate` mismatch gate blocking quote verification and award submission. |
| **Operations & Governance** | `server/targetGuard.ts`, `server/stagingPreflight.ts`, `server/stagingVerification.ts`, `server/monitoring.ts`, `server/maintenance.ts`, `server/ownerBootstrap.ts` | Target classification guards prevent accidental mutation of production DBs during staging/local work; advisory-locked maintenance job purges expired auth tokens, sessions, rate buckets, and storage outbox retries; synthetic vs live staging verification cleanly separates `connectivityVerified: false` from `STAGING_VERIFIED`. |
| **Frontend Workspace & Public Site** | `src/App.tsx`, `src/components/*`, `src/components/public/*`, `src/lib/*` | Separate `DEMO_MODE` (`DemoWorkspaceStore`) vs authenticated Postgres tenant workspaces, PDF (`jspdf` + `jspdf-autotable`) and multi-sheet Excel (`write-excel-file`) Comparative Statement exports, cursor-paginated audit logs with CSV/JSON exports, and 9 public/legal/pricing route components. |

---

## 3. Direct Local Verification Evidence (Post-Edit)

| Verification Command | Result | Exact Measured Output |
| :--- | :--- | :--- |
| `npm run lint` (`tsc --noEmit`) | **PASS** | `0` TypeScript errors across backend, frontend, scripts, and tests. |
| `npm run build` (`vite build`) | **PASS** | `1984` modules transformed in `2.05s`; bundle `dist/assets/index-29V3oTvz.js` (`1,497.39 kB` / `403.90 kB` gzip; Vite >500 kB chunk warning noted). |
| `npm test` Phase 1 (`17` files parallel) | **PASS** | `110` tests: `96` passed, `0` failed, `14` skipped (`13` `TEST_DATABASE_URL` absent + `1` `RUN_LIVE_GEMINI_TESTS` absent), `114,243.81 ms`. |
| `npm test` Phase 2 (`4` files serial) | **PASS** | `32` tests: `25` passed, `0` failed, `7` skipped (`TEST_DATABASE_URL` absent), `13,980.56 ms`. |
| Combined `npm test` (`21` `.test.ts` files) | **PASS** | `142` tests: `121` passed, `0` failed, `21` skipped locally. |
| `tests/browserE2E.mjs` (Chromium) | **PASS** | Demo flow, Vanguard math mismatch gate, Northstar quote lock, reject/revise/approve, PDF (`21,821` B `%PDF-`) & XLSX (`7,666` B `PK`) downloads, `0` console/page errors. |
| `tests/browserAuthInvitationE2E.mjs` (Chromium) | **PASS** | Registration email failure banner, invitation retry + raw-token non-disclosure, fallback navigation, `0` console/page errors. |
| `tests/browserPublicWebsiteE2E.mjs` (Chromium) | **PASS** | Public marketing/legal pages, `/contact` submission (`202 Accepted`), demo launch, `0` console/page errors. |
| `npx tsx scripts/staging-preflight.ts --env=staging --json` | **FAIL (Expected locally)** | `10` PASS, `6` WARNING, `6` FAIL (local shell lacks `NODE_ENV=production`, `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `STORAGE_PROVIDER=s3`, `RESEND_API_KEY`, `GEMINI_API_KEY`). |
| `npx tsx scripts/verify-staging.ts --mode=synthetic --json` | **PARTIAL (`RELEASE_BLOCKED`)** | All `7` synthetic checks (`synthetic_*` Areas A–F + `operational_test_cleanup`) **PASS** (`cleanupSummary: 1/1`); `6` offline config checks fail locally; `12` live checks `NOT_RUN`; `connectivityVerified: false`. |

---

## 4. Residual Application & Technical Debt Items (Non-Blocker / Tracked)

1. **Client Bundle Code-Splitting:** `dist/assets/index-*.js` is `1,497.39 kB` (`403.90 kB` gzip) because `jspdf`, `write-excel-file`, `firebase`, and all secondary views load eagerly. Non-blocking functionally (`loadEventMs = 1033 ms` locally), but recommended to split via `React.lazy()` and dynamic exporter imports before high-traffic mobile scale.
2. **Transitive Advisory Triage:** `npm audit --json` reports `10` transitive advisories (`6` high, `4` moderate, `0` critical): unused `@firebase/firestore` / `websocket-driver` (`firebase` dependency), CLI-only `esbuild` (`drizzle-kit` schema CLI), and `dompurify < 3.5.0` (`jspdf@4.2.1` transitive dependency; `doc.html()` is never invoked by `src/lib/exporters.ts`). Track upstream `jspdf` release or remove unused `firebase` Firestore packages cleanly post-pilot.
3. **Database Query-Backed Plan Seat Caps:** `organization_usage` enforces AI extraction count, token volume, and storage byte caps (`starter` tier defaults), whereas member seat limits listed in `PROPOSED` public pricing are not yet enforced server-side against `organization_members` count (required prior to self-serve commercial billing).
