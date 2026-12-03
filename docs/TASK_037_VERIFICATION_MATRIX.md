# NORUS QUOTEFLOW — Task 037 Verification Matrix

**Date:** 2026-12-02  
**Baseline:** Remote `main` @ `cc4ebc1d`  
**Status:** **`PARTIALLY COMPLETE`** *(All code, docs & local unit/HTTP/build/Playwright checks passed cleanly; real PG16 CI steps await authorized push because PostgreSQL/Docker is absent in the sandbox container.)*

---

## 1. Phase-by-Phase Implementation Matrix

| Phase | Scope | Files Created / Modified | Verification Status |
|---|---|---|---|
| **A. Streaming Audit Export** | True keyset `(createdAt DESC, id DESC)` `500`-row batched streaming CSV/JSON export, formula neutralization, pre-header `400`, disconnect abort, mid-stream failure handling | `server/pgStore.ts`, `server/demoWorkspace.ts`, `server.ts`, `tests/task037Hardening.test.ts` | **Unit / HTTP / Demo Passed** *(PG16 subtest skipped locally)* |
| **B. Email Resilience & Invite Retry** | `'sending'` -> `'pending'` / `'delivery_failed'` statuses, sanitized `502` errors without token exposure, `/retry` endpoint + inline retry UI | `src/types.ts`, `server/pgStore.ts`, `server/maintenance.ts`, `server.ts`, `src/components/OrganizationView.tsx`, `src/App.tsx`, `tests/task037Hardening.test.ts` | **Unit / HTTP / Build Passed** *(PG16 subtest skipped locally)* |
| **C. Route Rate Limiting** | Added PG & demo memory limiters across switch, invite accept, audit export, signed-url/content, org/workspace reads, sessions, and demo read/export routes | `server.ts`, `tests/task037Hardening.test.ts` | **HTTP `429` & Isolation Tests Passed** |
| **D. `deleteSupplier` Active-RFQ Guard** | Replaced silent `invitedSupplierIds` stripping with `FOR UPDATE` RFQ lock + `409 Conflict` citing RFQ number | `server/pgStore.ts`, `server/demoWorkspace.ts`, `tests/task037Hardening.test.ts` | **Demo Store Passed** *(PG16 subtest skipped locally)* |
| **E. Discount Validation & Negative Landed Guard** | `validateQuotationDiscounts`, `400`/`422` rejections, clear `isVerified` on negative excess, non-negative landed ranking/awards, `'INVALID'` Excel matrix status | `server/normalization.ts`, `server/pgStore.ts`, `server/demoWorkspace.ts`, `src/lib/ranking.ts`, `src/lib/awardValidation.ts`, `src/lib/exporters.ts`, `tests/normalization.test.ts`, `tests/task037Hardening.test.ts` | **Unit / Demo / Exporter / Normalization Passed** |
| **F. Consolidated PG Migration Runner** | Advisory-locked `server/migrationRunner.ts` + CLI `scripts/apply-pg-migrations.ts` (`db:migrate:schema`), SHA-256 `schema_migrations` ledger, `0001` preflight checks, rollback/re-apply, CI `verify` integration | `server/migrationRunner.ts`, `scripts/apply-pg-migrations.ts`, `package.json`, `.github/workflows/ci.yml`, `tests/migrationRunner.test.ts`, `scripts/run-tests.mjs` | **Fake-Pool Unit Suite (`5` subtests) & CLI `--help` Passed** *(PG16 live DDL skipped locally)* |
| **G. Real PG16 Production CSP CI Smoke** | Added `tests/browserProdCspPG16E2E.mjs` + `prod-csp-pg-e2e` job (`postgres:16-alpine`, `NODE_ENV=production`, `CSP_MODE=enforce`, mock S3, negative inline CSP test, full PG16 auth/RFQ flow); updated in **Task 037.1** with runtime `crypto.randomBytes(32)` generation for distinct `SESSION_SECRET` & `RATE_LIMIT_HMAC_SECRET` plus 4 selector/console fixes | `tests/browserProdCspPG16E2E.mjs`, `.github/workflows/ci.yml`, `tests/task037Hardening.test.ts` | **Fail-Closed Unit Test + Isolated Prod-CSP Chromium Smoke + DB Refusal Guard Passed** *(PG16 CI execution awaits push)* |
| **H & I. Tests & Docs** | Added comprehensive hardening & migration suites; updated `API_DOCUMENTATION.md`, `DATABASE_SCHEMA.md`, `SECURITY.md`, `TESTING.md`, `CONFIGURATION.md`, `PROJECT_STATUS.md`, `NEXT_TASK.md`, plus Task 037 & 037.1 reports | `tests/migrationRunner.test.ts`, `tests/task037Hardening.test.ts`, `docs/*.md` | **Complete & Synced** |

---

## 2. Observed Command & Check Ledger

| Check / Command | Environment | Exit / Outcome | Observed Details |
|---|---|---|---|
| `npm run lint` (`tsc --noEmit`) | Local Sandbox | **Exit `0`** | `0` TypeScript errors |
| `npm test` (`node scripts/run-tests.mjs`) | Local Sandbox (no PG16, no Gemini key) | **Exit `0`** | Phase 1 (`14` files): `91` tests (`3` suites), `77` pass, `0` fail, `14` skipped; Phase 2 (`4` serialized files): `32` tests, `25` pass, `0` fail, `7` skipped. **Combined: `123` subtests, `102` passed, `0` failed, `21` skipped (`20` PG16 + `1` live Gemini)** |
| `npm run build` (`vite build`) | Local Sandbox | **Exit `0`** | `1,983` modules compiled cleanly into `dist/` |
| `npx tsx scripts/apply-pg-migrations.ts --help` | Local Sandbox | **Exit `0`** | Printed CLI help usage cleanly |
| `node tests/browserE2E.mjs` | Playwright Chromium vs isolated `DEMO_MODE=true` server (`127.0.0.1:3099`) | **Exit `0` (`BROWSER_E2E_PASSED`)** | PDF (`21821` B) & XLSX (`7665` B) validated cleanly |
| `node tests/browserAuthInvitationE2E.mjs` | Playwright Chromium vs `dist/` | **Exit `0` (`AUTH_INVITATION_BROWSER_E2E_PASSED`)** | All 6 auth/invitation/retry UI checks passed |
| `node --import tsx tests/browserPublicWebsiteE2E.mjs` | Playwright Chromium vs `dist/` | **Exit `0` (`PUBLIC_WEBSITE_BROWSER_E2E_PASSED`)** | All canonical public routes verified cleanly |
| Isolated Production-Mode Enforced CSP Chromium Smoke | Playwright Chromium vs `createApp` (`NODE_ENV=production`, `CSP_MODE=enforce`, `DEMO_MODE=false`, `STORAGE_PROVIDER=s3` + mock S3, runtime `randomBytes(32)` secrets, spy store) | **Exit `0` (`LOCAL_ISOLATED_PROD_CSP_CHROMIUM_SMOKE_PASSED`)** | Verified `Content-Security-Policy` (no `Report-Only`, no `'unsafe-inline'` in `script-src`), HSTS, `/api/health/ready` (`s3`), public routes, inline-script negative control (`securitypolicyviolation` `enforce`), and full auth/supplier/RFQ UI flow with `0` unexpected CSP/console/page errors |
| `env -u TEST_DATABASE_URL -u TEST_SQL_HOST node --import tsx tests/browserProdCspPG16E2E.mjs` | Local Sandbox (no `TEST_SQL_*`) | **Clean Fail-Closed Refusal (`exit 1`)** | Exited cleanly refusing run without disposable `TEST_SQL_*` / `TEST_DATABASE_URL` |
| GitHub Actions `verify`, `browser-e2e`, `prod-csp-pg-e2e` | Remote CI (`postgres:16-alpine`) | **Pending Authorized Push** | Awaits push of Task 037 + 037.1 to execute live PG16 migrations, `20` PG16 tests, and Chromium `prod-csp-pg-e2e` |
