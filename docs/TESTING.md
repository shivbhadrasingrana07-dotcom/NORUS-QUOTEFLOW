# Testing Guide

NORUS QUOTEFLOW uses Node.js's built-in test runner (`node:test` + `node:assert/strict`) executed via a two-phase wrapper (`scripts/run-tests.mjs` -> `tsx --test`), plus headless Chromium browser automation in `tests/browserE2E.mjs`, `tests/browserAuthInvitationE2E.mjs`, `tests/browserPublicWebsiteE2E.mjs`, and `tests/browserProdCspPG16E2E.mjs`.

## Running Tests & Operational Verification

### Full Verification Suite
```bash
npm ci
npm run lint
npm test
npm run build
```
**Two-Phase Test Execution (`scripts/run-tests.mjs`):**
- **Phase 1 (Parallel Isolated Suites):** Runs the `15` isolated unit, HTTP, normalization, exporter, hardening, public-website, staging-preflight, and per-org database test suites concurrently.
- **Phase 2 (Serialized Shared-DB Maintenance Suites):** Runs `tests/migrationRunner.test.ts`, `tests/opsAndMonitoring.test.ts`, `tests/usageQuotas.test.ts`, and `tests/task025PrePilotBlockers.test.ts` serially (`--test-concurrency=1`) so consolidated migration rollback/re-apply tests and global `runScheduledMaintenance` tests against shared `quoteflow_test` do not collide.

**Disposable Test Database Guard (`tests/_helpers.ts`):** All PostgreSQL integration tests refuse Unix socket/`/cloudsql/` hosts, managed Cloud SQL (`cloud_sql_development_database`), production/staging names (`prod`, `production`, `staging`, `postgres`), and live `SQL_HOST`+`SQL_DB_NAME` overlap (except `NODE_ENV=test` local CI loopback hosts `127.0.0.1`/`localhost`/`::1`/`postgres` targeting `*_test`/`*-test` databases). Live database tests run **only** when `TEST_DATABASE_URL` or `TEST_SQL_*` points to a disposable PostgreSQL test database; when unset, PG-dependent tests skip explicitly while unit and demo isolation tests execute normally. In CI (`.github/workflows/ci.yml`), the `verify` job spins up `postgres:16-alpine` (`quoteflow_test`) and runs `npm run db:migrate:schema -- --apply`, idempotency re-apply, `--rollback-to=0000 --confirm-destructive-rollback`, re-apply, `schema_migrations` + 21-table SQL verification, and `npm test`; a follow-up `prod-csp-pg-e2e` job provisions a fresh `postgres:16-alpine` instance, runs `npm run db:migrate:schema -- --apply`, starts `NODE_ENV=production` + `CSP_MODE=enforce` + `DEMO_MODE=false` + mock S3, and executes `tests/browserProdCspPG16E2E.mjs` in Chromium.

### Headless Browser E2E (`browserE2E.mjs`, `browserAuthInvitationE2E.mjs`, & `browserPublicWebsiteE2E.mjs`)
Executed automatically in CI's isolated `browser-e2e` job (`DEMO_MODE=true`, `DISABLE_HMR=true`, zero database credentials):
```bash
npm install --no-save playwright && npx playwright install --with-deps chromium
DEMO_MODE=true NODE_ENV=development DISABLE_HMR=true npx tsx server.ts &
node tests/browserE2E.mjs
npm run build && node tests/browserAuthInvitationE2E.mjs && node --import tsx tests/browserPublicWebsiteE2E.mjs
```

### Operational & Staging Cutover & Verification CLI Checks
```bash
npm run staging:preflight -- --env=staging
npm run staging:verify -- --mode=synthetic --json
npm run staging:verify -- --mode=offline --json
npm run db:migrate:schema -- --status --target=staging
npm run db:migrate:schema -- --dry-run --target=staging
npm run org:bootstrap-owner -- --inspect --org-id=org-kalyani-hydraulics --target=staging
npm run ops:maintenance
```

### Live Gemini API Smoke Check (Optional)
One test in `tests/extractionValidation.test.ts` (`Live Gemini API extraction smoke test (requires RUN_LIVE_GEMINI_TESTS=true and GEMINI_API_KEY)`) is skipped unless **both** `RUN_LIVE_GEMINI_TESTS=true` and a non-placeholder `GEMINI_API_KEY` are set:
```bash
RUN_LIVE_GEMINI_TESTS=true GEMINI_API_KEY="your-key" npm test
```

## Latest Verification Scope (Final Release Execution Closure)
- **REMOTE CI BASELINE (`main`):**
  - **Run `#42` (`be52524191690aeb55a352cac99fe3ff059d6bcf`, `47484187916`):** **`verify`, `browser-e2e`, and `prod-csp-pg-e2e` all completed with `success`.** (Prior Run `#41` on `14572360` and Run `#40` on `b834a38d` also passed all 3 jobs.)
- **VERIFIED LOCALLY (Synchronized `be525241` + `bun.lock` Patched & Lockfile Test Guard):**
  - `npm ci --ignore-scripts` & `npm ci --ignore-scripts --dry-run`: Passed (`0` exit code; `package-lock.json` & `node_modules` aligned with `dompurify@3.5.1` and `websocket-driver@0.8.3`). `bun update dompurify websocket-driver` aligned `bun.lock` cleanly (`bun audit`: `3` transitive entries, `0` critical).
  - `npm run lint` (`tsc --noEmit`): Passed with `0` errors.
  - `NODE_ENV=test SESSION_SECRET=... npm test`: **`143` total subtests** across `21` `.test.ts` files (Phase 1: `17` files, `111` tests [`97` pass, `0` fail, `14` skip]; Phase 2: `4` serialized files, `32` tests [`25` pass, `0` fail, `7` skip] = **`122` passing, `0` failing, `21` skipped** via `scripts/run-tests.mjs`):
    - **`20` skipped — `Requires PostgreSQL`:** Explicit guard refusing managed Cloud SQL without disposable `TEST_DATABASE_URL` / `TEST_SQL_*` (`apiAndDb.test.ts` `4`, `authAndMultiTenancy.test.ts` `3`, `authSecurityTask021.test.ts` `1`, `authSecurityTask023.test.ts` `1`, `e2eWorkflow.test.ts` `1`, `migrationRunner.test.ts` `1`, `objectStorageAndRateLimit.test.ts` `1`, `opsAndMonitoring.test.ts` `4`, `task025PrePilotBlockers.test.ts` `1`, `task035P1Completion.test.ts` `1`, `task037Hardening.test.ts` `1`, `usageQuotas.test.ts` `1`). All `20` PG16 integration tests executed and passed remotely in CI Run `#42`.
    - **`1` skipped — `Requires Gemini`:** `Live Gemini API extraction smoke test` in `tests/extractionValidation.test.ts` *(skipped both locally and in CI)*.
  - `npm run build` (`vite build`): Succeeded (`1,984` modules transformed cleanly into `dist/`).
  - **Staging Verification & Cutover CLI Checks:** `staging:preflight` exits `1` (`10` pass, `6` warn, `6` fail); unconfigured `--mode=offline --json` exits `1` (`RELEASE_BLOCKED`, `highestStage: CODE_READY`, `connectivityVerified: false`); `--mode=synthetic --json` exits `0` (`18` pass, `6` config fail, `12` live not-run, `6` warn, `releaseGate.status: RELEASE_BLOCKED`, `costVerified: false`, `cleanupSummary: 1/1`, zero secret leakage).
  - **Browser E2E & Enforced CSP Coverage:** All three Playwright Chromium jobs (`browserE2E.mjs`, `browserAuthInvitationE2E.mjs`, `browserPublicWebsiteE2E.mjs`) plus PG16 production-mode enforced CSP (`browserProdCspPG16E2E.mjs`) **passed remotely in CI Run `#42` (`be525241`)**. Locally in this container, Chromium binaries are not pre-installed, and `tests/browserProdCspPG16E2E.mjs` cleanly refuses execution without disposable PG16.
- **BLOCKED / SKIPPED in Current Container (Requires External Live Keys / External Infra):**
  - Local disposable PostgreSQL 16 (`20` skipped PG subtests locally — passed in CI Run `#42`), live Gemini API (`1` skipped test in `tests/extractionValidation.test.ts`; `costVerified: false`), local Chromium binary (passed in CI Run `#42` `browser-e2e` & `prod-csp-pg-e2e`), and live staging cloud service connectivity probes (Cloud SQL, S3/R2 bucket, Resend DNS/API, Firebase Authorized Domains/IAM, `ERROR_WEBHOOK_URL`). Managed Cloud SQL and production services were intentionally never connected or mutated.

### `xlsx@0.18.5` Replacement Regression Gate (Verified in Task 013)
All four regression gates passed after uninstalling `xlsx@0.18.5`:
1. **Excel Export Formula & Layout Parity (`tests/exporters.test.ts`):** `Summary` (`MAX`/`MIN`), `Line_Matrix` (`IF(ISNUMBER(...))` + split award rows) verified directly in unzipped OOXML `<f>` elements via `fflate`, `Exceptions`, `Audit_Log`, and `sanitizeSpreadsheetCell` formula-injection escaping pass cleanly alongside `read-excel-file/node` round-trip validation.
2. **OOXML `.xlsx` Ingestion Parity (`tests/extractionValidation.test.ts`):** Multi-sheet `.xlsx` cell coordinate extraction, date/boolean/blank formatting, prototype-key sheet safety (`toString`), XXE/external-entity immunity (`saxen`), ZIP container pre-scan, and `128 MB / 5s` worker bounds verified.
3. **Delimited `.csv` / `.tsv` / UTF-8 Text `.xls` Parity (`tests/extractionValidation.test.ts`, `tests/demoWorkspace.test.ts`):** `parseDelimitedTextToRows` handles CSV, TSV, and UTF-8 text-table `.xls` uploads (`201 Created`).
4. **Legacy Binary OLE2 `.xls` Policy Coverage (`tests/extractionValidation.test.ts`, `tests/demoWorkspace.test.ts`):** `inspectOle2Container()` rejects malformed OLE2 (`422`), embedded VBA macros (`415`), and returns structured `415` guidance on binary OLE2 `.xls`.

## Test Coverage Breakdown

| Test File | Scope Covered |
| :--- | :--- |
| `tests/stabilizationUnit.test.ts` | Task 007–014 unit suite: `validateAwardSubmission`, Kahan `sumExactQuantities`, `DemoWorkspaceStore`, PostgreSQL TLS/CSP/SameSite/trust-proxy, legacy migration rollback, `isGoogleAuthConfigured()`, maintenance advisory lock, and customer empty states |
| `tests/demoWorkspace.test.ts` | Demo & HTTP suite: `/api/auth/me`, `/api/demo-workspace` isolation & zero real-tenant leakage, protected routes `401`, `/api/demo/switch-persona` `410`, duplicate supplier `409`, spoofed upload & VBA macro `.xlsx` `415`, math gate `422`->`200`, `withdrawAward`, offline Gemini isolation, and `DEMO_MODE` prod fail-closed guard |
| `tests/publicWebsiteTask028.test.ts` | Task 028 public website unit, SSR route matching, `<title>`/`<meta>` metadata, `/api/public/config`, and `/api/public/contact` honeypot, validation, rate-limit, and Resend/dev-outbox honesty tests |
| `tests/task035P1Completion.test.ts` | Task 035 unit, HTTP route, SSR, and Disposable PG suite *(PG block skipped when PG unset)*: `UsageQuotaPanel` / `DashboardView` quota thresholds & `legacy` safety; RFQ/Supplier/Catalog Item `GET`/`PATCH`/`DELETE`, archival/reactivation, duplicate/dependency `409` locks, RBAC `403`, cross-org `404`, and `CATALOG_ITEM_*` audit logs; keyset `(createdAt DESC, id DESC)` tie-breaker pagination across `340+` rows, filtering, and formula-injection CSV neutralization (`sanitizeCsvCell` / `buildAuditLogsCsv`) |
| `tests/browserE2E.mjs` | Headless Chromium Playwright E2E in `DEMO_MODE`: Command Center landing, Comparison Matrix cost basis toggles, math mismatch fix + verification, L1 award -> withdraw -> revise -> approve, and `%PDF-`/`PK` download validation |
| `tests/browserAuthInvitationE2E.mjs` | Headless Chromium Playwright E2E against built `dist/` + ephemeral local auth server: registration/invitation failure visibility, `Retry Invitation`, `Continue to Workspace`, and workspace navigation regression check |
| `tests/browserPublicWebsiteE2E.mjs` | Headless Chromium Playwright E2E against built `dist/` + ephemeral public server: verifies all canonical public routes (`/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/security`) at desktop `1440x900` & mobile `390x844` with zero horizontal overflow, review-draft disclosures, demo launch gate, and contact submission |
| `tests/authAndMultiTenancy.test.ts` | *(Requires disposable PG)* Auth lifecycle, CSRF `403`, CORS `403`, rate limit `429`, org creation/switching, last-owner `409`, cross-tenant isolation, and private object deletion cleanup |
| `tests/e2eWorkflow.test.ts` | *(Requires disposable PG)* 20-step End-to-End Business Workflow + cross-tenant isolation across roles, extraction, math gate, split award, price memory, exports, and session revocation |
| `tests/opsAndMonitoring.test.ts` | Unit: `ResendEmailProvider` & `verifyFirebaseIdToken`; Disposable PG *(Phase 2 serialized)*: expired/reused tokens, `ownerBootstrap.ts`, `runScheduledMaintenance`, `/api/health/ready`, `X-Request-Id`, and `ErrorTrackerHook` |
| `tests/apiAndDb.test.ts` | *(Requires disposable PG)* PostgreSQL workflow, snapshot immutability, `withdrawAward`, `RFQ-YYYY-XXXX` >= 9000 sequence, idempotent legacy migration, and concurrent `FOR UPDATE` serialization |
| `tests/objectStorageAndRateLimit.test.ts` | Unit: `LocalPrivateStorageProvider`, `S3CompatibleStorageProvider`, and `MemoryRateLimitStore`; Disposable PG: `PostgresRateLimitStore` |
| `tests/normalization.test.ts` | Qty × rate, discounts, tax-inclusive unwinding, creditable vs. non-creditable tax, FX, pro-rata overhead & FOC, global discount clamping, audit tolerance, `rankQuotations`, and `computeEvaluatedSavings` |
| `tests/extractionValidation.test.ts` | `colIndexToLetter`, `sanitizeFilename`, magic-byte checks, native CSV parser, ZIP bomb/VBA bounds, isolated worker execution, `parseAndValidateAiJson`, and `extractQuotationWithGemini` |
| `tests/exporters.test.ts` | `sanitizeSpreadsheetCell`, 4-sheet Excel comparative statement workbook with live formulas & `Exceptions` (`Insufficient Quantity`, etc.), verified L1 parity, split-award rows, and landscape A4 PDF generation |
| `tests/usageQuotas.test.ts` | Unit + Concurrency + Disposable PG *(Phase 2 serialized)*: `PLAN_POLICIES`, `InMemoryUsageQuotaCoordinator`, `Idempotency-Key`, failed reservation release, delete storage reclaim, `usageMetadata` telemetry, `GET /api/organization/usage`, and `ai_token_usage_logs` |
| `tests/authSecurityTask021.test.ts` | Task 021 unit, HTTP & Disposable PG *(PG skipped when unset)*: `requireVerifiedEmail`, RBAC & demo isolation, HMAC-keyed IP-prefix email rate limits, `Retry-After`, and non-enumeration |
| `tests/authSecurityTask023.test.ts` | Task 023 unit, concurrency, HTTP & Disposable PG *(PG skipped when unset)*: atomic `verifyEmailByToken`/`resetPasswordByToken`, IPv4 `/24` & IPv6 `/64` prefixing, `RATE_LIMIT_HMAC_SECRET`, `FIREBASE_CHECK_REVOKED`, and unverified extraction guard |
| `tests/task025PrePilotBlockers.test.ts` | Task 025 unit, transactional PG mock, HTTP, SSR & Disposable PG *(Phase 2 serialized)*: Google `409` pre-hijack guard, resilient email errors, concurrent single-winner invitation redemption, `storage_deletion_outbox`, and retry UX |
| `tests/migrationRunner.test.ts` | Consolidated PG migration runner unit & gated PG16 suite *(Phase 2 serialized)*: manifest order/SHA-256 checks, `schema_migrations` ledger, idempotency, advisory lock contention, partial/checksum drift blocking, `--baseline`, `0001` preflight blockers, and rollback/re-apply |
| `tests/task037Hardening.test.ts` | Task 037 hardening unit, HTTP & gated PG16 suite: streaming `audit-logs/export` (`>1000` rows, CSV formula neutralization, disconnect abort, mid-stream failure, `400` format), `resend-verification` & invite `502` / `delivery_failed` / `/retry`, rate-limit `429` + bucket isolation, `deleteSupplier` active-RFQ `409` guard, and excess discount validation + `INVALID` matrix labels |
| `tests/task039StagingReadiness.test.ts` | Task 039 cutover safeguards unit & CLI subprocess suite: `classifySqlTarget` & `assertTargetEnvironmentGuard` staging/production/backup safety guards, `runStagingPreflight` complete/unconfigured/prod-collision/redaction/HTTP checks, non-mutating `planMigrations()` dry-run planner, `ownerBootstrap` CLI URL redaction & HTTPS enforcement, and `--help` / exit `1` CLI checks |
| `tests/task040StagingVerification.test.ts` | Task 040 verification & release evidence suite (`8/8` passing): `redactSensitiveText` PG URI + `extraEnv` scrubbing, offline/synthetic verification across Areas A–F (`syntheticOnly: true` / `connectivityVerified: false`), `ResendEmailProvider.verifyConnectivity()` + `isApprovedTestEmailRecipient` allowlist guard, `runGeminiQualityEvaluation` clean vs. defect detection + `costVerified` honesty, `live-staging` safety/target refusals, `STAGING_VERIFIED` vs. security/cleanup/cost-guard `RELEASE_BLOCKED` gates, and `staging:verify` CLI exit codes |
| `tests/browserProdCspPG16E2E.mjs` | *(CI PG16 `prod-csp-pg-e2e` job)* Chromium verification against real PG16 + `NODE_ENV=production` + `CSP_MODE=enforce` + `DEMO_MODE=false` + mock S3: verifies enforced CSP (`securitypolicyviolation` negative control), HSTS, `/api/health/ready`, register -> email verification -> login -> supplier/RFQ PG16 reload persistence with `0` unexpected CSP/console errors |
