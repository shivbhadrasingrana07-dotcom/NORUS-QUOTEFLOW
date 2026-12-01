# NORUS QUOTEFLOW — Test Coverage & Verification Matrix (Domain D)

**Audit Task:** Task 033 (Read-Only Independent Verification Audit)  
**Date:** 2026-12-01  
**Rule:** Only test results observed directly in Task 033 are marked `VERIFIED`. Skipped tests and prior reported CI runs are never counted as passed.

---

## 1. Observed Local Build & Verification Snapshot (Task 033)

| Check | Command Executed in Task 033 | Observed Outcome | Notes |
|---|---|---|---|
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | `VERIFIED PASS` (`0` errors) | Executed directly in Task 033 (`task-555`). |
| Node Test Runner | `npm test` (`tsx --test tests/*.test.ts`) | `PARTIAL — 83 PASS / 0 FAIL / 18 SKIP` (`101` total, `3` suites, `64,648 ms`) | `83` offline unit/route/security/export tests passed; **`18` skipped (`17` PG16 + `1` Live Gemini)** due to unconfigured disposable PG16 & `RUN_LIVE_GEMINI_TESTS`. |
| Production Frontend Build | `npm run build` (`vite build`) | `VERIFIED PASS` (`1979` modules, `2.05s`) | Emits Vite `__dirname` warning (`vite.config.ts:22`) and `> 500 kB` chunk warning (`index-BO8LR3hu.js` `1,414.70 kB`). |
| Dependency Security Audit | `npm audit --json` / `--omit=dev` | `VERIFIED OBSERVED` (`8` advisories: `4` high, `4` moderate, `0` critical) | `firebase/@grpc/grpc-js` (`high`, unused Firestore runtime import) and `drizzle-kit/@esbuild-kit` (`moderate`, CLI/dev-only). |
| Git Remote Parity | `git status -s && git log -n 8` | `BLOCKED` (`exit 128: fatal: not a git repository`) | Sandbox workspace is an exported snapshot without `.git`. Per `CHANGELOG.md` / `TESTING.md`, remote GitHub `main` is reported at Task 020 (`97755076...`, CI Run `#12`); **Tasks 021–032 are unpushed** (`REPORTED`). |

---

## 2. Complete Inventory of Test Files (`15` `.test.ts` + `3` Browser `.mjs`)

| Test File | Scope Covered | Local Task 033 Execution | Skipped Tests in File | CI Execution Status (`.github/workflows/ci.yml`) |
|---|---|---|---|---|
| `tests/apiAndDb.test.ts` | REST workspace/RFQ/quote/award APIs & PG transactions | `PARTIAL` | `4` PG16 integration tests (`lines 39, 297, 475, 696`) | Included in `npm test` (`verify` job with `postgres:16-alpine`) |
| `tests/authAndMultiTenancy.test.ts` | Signup, login, org switching, cross-tenant IDOR, RBAC | `PARTIAL` | `3` PG16 integration tests (`lines 28, 228, 379`) | Included in `npm test` |
| `tests/authSecurityTask021.test.ts` | Token TTL, one-time reuse, Google invite/unverified link | `PARTIAL` | `1` PG16 test (`line 688`) + unit tests passed | Included in `npm test` *(unpushed after Task 020)* |
| `tests/authSecurityTask023.test.ts` | First-owner bootstrap & direct claim token safety | `PARTIAL` | `1` PG16 test (`line 527`) + unit tests passed | Included in `npm test` *(unpushed after Task 020)* |
| `tests/demoWorkspace.test.ts` | `DEMO_MODE` seeded sample workspace workflows | `VERIFIED PASS` | `0` | Included in `npm test` |
| `tests/e2eWorkflow.test.ts` | End-to-end PG workflow (RFQ -> extract -> verify -> award) | `PARTIAL` | `1` PG16 test (`line 34`) | Included in `npm test` |
| `tests/exporters.test.ts` | Landscape A4 PDF & 4-sheet `<f>`-formula Excel export | `VERIFIED PASS` | `0` | Included in `npm test` |
| `tests/extractionValidation.test.ts` | Magic-byte, ZIP/XXE/macro/sandbox, JSON schema, live Gemini | `PARTIAL` | `1` Live Gemini smoke test (`line 286`, `RUN_LIVE_GEMINI_TESTS`) | Unit tests pass; **Live Gemini test always skipped in CI** (`no GEMINI_API_KEY` secret) |
| `tests/normalization.test.ts` | UOM conversion, ITC unwinding, pro-rata overhead, FOC, L1 rank | `VERIFIED PASS` | `0` | Included in `npm test` |
| `tests/objectStorageAndRateLimit.test.ts` | Local & S3 SigV4 storage, memory/PG rate limiter | `PARTIAL` | `1` PG16 `PostgresRateLimitStore` test (`line 198`) | Included in `npm test` |
| `tests/opsAndMonitoring.test.ts` | Maintenance cleanup, health/readiness, error hook redaction | `PARTIAL` | `4` PG16 tests (`lines 559, 646, 790, 1014`) | Included in `npm test` |
| `tests/publicWebsiteTask028.test.ts` | Public route SSR/SPA routing & `/api/public/contact` validation | `VERIFIED PASS` | `0` | Included in `npm test` *(unpushed after Task 020)* |
| `tests/stabilizationUnit.test.ts` | Production env fail-closed guards (`APP_URL`, `S3_REGION`, `SQL_PASSWORD`) | `VERIFIED PASS` | `0` | Included in `npm test` |
| `tests/task025PrePilotBlockers.test.ts` | Deletion outbox retries, `audit_logs` immutability, concurrency | `PARTIAL` | `1` PG16 test (`line 1224`) | Included in `npm test` *(unpushed after Task 020)* |
| `tests/usageQuotas.test.ts` | Monthly quota reservations, idempotency, token telemetry, concurrency | `PARTIAL` | `1` PG16 test (`line 1032`) | Included in `npm test` *(unpushed after Task 020)* |
| `tests/browserE2E.mjs` | Playwright Chromium workflow in `DEMO_MODE=true` | `NOT RUN IN TASK 033` | N/A | Executed in `browser-e2e` CI job *(against `DEMO_MODE`, not PG)* |
| `tests/browserAuthInvitationE2E.mjs` | Playwright Chromium login/signup/invite UI flow | `NOT RUN IN TASK 033` | N/A | Executed in `browser-e2e` CI job *(uses in-memory stub API routes, not real `server.ts` + PG)* |
| `tests/browserPublicWebsiteE2E.mjs` | Playwright Chromium public pages + mobile layout + contact form | `NOT RUN IN TASK 033` | N/A | **NOT WIRED INTO `.github/workflows/ci.yml`** |

---

## 3. Exact Catalog of All `18` Skipped Tests Observed in Task 033

1. `tests/apiAndDb.test.ts:39` — PG16 CRUD, transaction & award workflow test *(Skip: `TEST_DATABASE_URL` / `TEST_SQL_*` unset)*
2. `tests/apiAndDb.test.ts:297` — PG16 workspace/award state integrity test *(Skip: same)*
3. `tests/apiAndDb.test.ts:475` — PG16 document & quotation update/delete lock test *(Skip: same)*
4. `tests/apiAndDb.test.ts:696` — PG16 concurrent award / price memory test *(Skip: same)*
5. `tests/authAndMultiTenancy.test.ts:28` — PG16 signup/login/session tenancy test *(Skip: same)*
6. `tests/authAndMultiTenancy.test.ts:228` — PG16 cross-tenant IDOR & switch test *(Skip: same)*
7. `tests/authAndMultiTenancy.test.ts:379` — PG16 RBAC permission test *(Skip: same)*
8. `tests/opsAndMonitoring.test.ts:559` — PG16 readiness/pool check test *(Skip: same)*
9. `tests/opsAndMonitoring.test.ts:646` — PG16 maintenance expired session/token/invite cleanup *(Skip: same)*
10. `tests/opsAndMonitoring.test.ts:790` — PG16 maintenance orphaned document cleanup *(Skip: same)*
11. `tests/opsAndMonitoring.test.ts:1014` — PG16 maintenance reservation release *(Skip: same)*
12. `tests/usageQuotas.test.ts:1032` — PG16 atomic quotas, concurrency race protection, idempotency retries, storage reclaim & token logs *(Skip: same)*
13. `tests/task025PrePilotBlockers.test.ts:1224` — PG16 deletion outbox & pre-pilot persistence checks *(Skip: same)*
14. `tests/objectStorageAndRateLimit.test.ts:198` — PG16 `PostgresRateLimitStore` atomic bucket counter test *(Skip: same)*
15. `tests/authSecurityTask023.test.ts:527` — PG16 first-owner claim token & direct bootstrap test *(Skip: same)*
16. `tests/authSecurityTask021.test.ts:688` — PG16 token security (expiry, reuse blocking, Google unverified link guard) *(Skip: same)*
17. `tests/e2eWorkflow.test.ts:34` — PG16 full RFQ-to-Award API workflow test *(Skip: same)*
18. `tests/extractionValidation.test.ts:286` — **Live Gemini API extraction smoke test** (`gemini-4-hydrogen`) *(Skip: `RUN_LIVE_GEMINI_TESTS !== 'true'` / no `GEMINI_API_KEY`)*

---

## 4. Major QA & CI Gaps

1. **Unpushed Local Code (`Tasks 021–032`):** Because local commits after Task 020 (`97755076...`) are reported unpushed, GitHub Actions `CI Verification` (`postgres:16-alpine` + Chromium E2E) has **NOT executed on the Task 021–032 codebase** (`authSecurityTask021`, `authSecurityTask023`, `usageQuotas`, `task025PrePilotBlockers`, `publicWebsiteTask028`, `0002`/`0003` migrations).
2. **`tests/browserPublicWebsiteE2E.mjs` Omitted from CI:** Task 028's browser E2E script exists on disk, **but `.github/workflows/ci.yml` never invokes it**.
3. **No Real-Backend PG Browser E2E:** `browserE2E.mjs` tests `DEMO_MODE=true` memory state and `browserAuthInvitationE2E.mjs` intercepts `/api/*` with mocked JS handlers—no Playwright suite boots `server.ts` against `postgres:16-alpine` + `NODE_ENV=production` + `CSP_MODE=enforce`.
4. **Live Gemini Contract & Cost Verification Missing:** Zero test runs have ever hit live Gemini with `gemini-4-hydrogen` inside Task 033 to validate JSON schema compliance, latency, and real token pricing (`tokenCostVerified: false`).
