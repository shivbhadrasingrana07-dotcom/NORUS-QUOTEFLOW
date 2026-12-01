# Testing Guide

NORUS QUOTEFLOW uses Node.js's built-in test runner (`node:test` + `node:assert/strict`) executed via a two-phase wrapper (`scripts/run-tests.mjs` -> `tsx --test`), plus headless Chromium browser automation in `tests/browserE2E.mjs`, `tests/browserAuthInvitationE2E.mjs`, and `tests/browserPublicWebsiteE2E.mjs`.

## Running Tests & Operational Verification

### Full Verification Suite
```bash
npm ci
npm run lint
npm test
npm run build
```
**Two-Phase Test Execution (`scripts/run-tests.mjs`):**
- **Phase 1 (Parallel Isolated Suites):** Runs the `13` isolated unit, HTTP, normalization, exporter, public-website, and per-org database test suites concurrently.
- **Phase 2 (Serialized Shared-DB Maintenance Suites):** Runs `tests/opsAndMonitoring.test.ts`, `tests/usageQuotas.test.ts`, and `tests/task025PrePilotBlockers.test.ts` serially (`--test-concurrency=1`) because all three invoke global `runScheduledMaintenance` against shared `quoteflow_test` under PostgreSQL advisory lock `842910384721`.

**Disposable Test Database Guard (`tests/_helpers.ts`):** All PostgreSQL integration tests refuse Unix socket/`/cloudsql/` hosts, managed Cloud SQL (`cloud_sql_development_database`), production/staging names (`prod`, `production`, `staging`, `postgres`), and live `SQL_HOST`+`SQL_DB_NAME` overlap (except `NODE_ENV=test` local CI loopback hosts `127.0.0.1`/`localhost`/`::1`/`postgres` targeting `*_test`/`*-test` databases). Live database tests run **only** when `TEST_DATABASE_URL` or `TEST_SQL_*` points to a disposable PostgreSQL test database; when unset, PG-dependent tests skip explicitly while unit and demo isolation tests execute normally. In CI (`.github/workflows/ci.yml`), a temporary PostgreSQL 16 service (`quoteflow_test`) runs `0000` -> `0001` preflight + apply/rollback/re-apply -> `0002` apply/rollback/re-apply -> `0003` apply/verify/rollback/re-apply -> `0004_supplier_archival_and_audit_index.sql` apply, column/index verification (`suppliers.is_active`, `suppliers.archived_at`, `suppliers_org_active_idx`, `audit_logs_org_created_id_idx`), `0004` rollback/drop verification, re-apply, and 21-table verification before running `npm test`.

### Headless Browser E2E (`browserE2E.mjs`, `browserAuthInvitationE2E.mjs`, & `browserPublicWebsiteE2E.mjs`)
Executed automatically in CI's isolated `browser-e2e` job (`DEMO_MODE=true`, `DISABLE_HMR=true`, zero database credentials):
```bash
npm install --no-save playwright && npx playwright install --with-deps chromium
DEMO_MODE=true NODE_ENV=development DISABLE_HMR=true npx tsx server.ts &
node tests/browserE2E.mjs
npm run build && node tests/browserAuthInvitationE2E.mjs && node --import tsx tests/browserPublicWebsiteE2E.mjs
```

### Operational CLI Checks
```bash
npm run org:bootstrap-owner -- --inspect --org-id=org-kalyani-hydraulics
npm run ops:maintenance
```

### Live Gemini API Smoke Check (Optional)
One test in `tests/extractionValidation.test.ts` (`Live Gemini API extraction smoke test (requires RUN_LIVE_GEMINI_TESTS=true and GEMINI_API_KEY)`) is skipped unless **both** `RUN_LIVE_GEMINI_TESTS=true` and a non-placeholder `GEMINI_API_KEY` are set:
```bash
RUN_LIVE_GEMINI_TESTS=true GEMINI_API_KEY="your-key" npm test
```

## Latest Verification Scope (Task 035 — CI Stabilization, P1 Product Completion & Public Website E2E)
- **VERIFIED (Local Sandbox Execution — Task 035):**
  - `npm run lint` (`tsc --noEmit`): Passed with `0` errors.
  - `npm test`: `107` total across `16` test files (`88` passing, `0` failing, `19` skipped: `18` disposable PostgreSQL 16 tests + `1` live Gemini smoke test), verified cleanly via `scripts/run-tests.mjs`.
  - `npm run build` (`vite build`): Succeeded (`1983` modules transformed cleanly).
  - **Headless Chromium Browser E2E:** Passed locally for all three CI browser suites (`tests/browserE2E.mjs`, `tests/browserAuthInvitationE2E.mjs`, and `node --import tsx tests/browserPublicWebsiteE2E.mjs` covering desktop `1440x900` + mobile `390x844` overflow checks across all public routes) plus Task 035 interactive Playwright UI verification covering Demo CRUD/archival, 40-item Reports keyset pagination/CSV export, and authenticated quota/usage banners with `0` console/page errors.
- **CI PIPELINE (`0004` + Two-Phase Runner + `browserPublicWebsiteE2E.mjs` Wired; Remote Run Pending Push Authorization):**
  - `.github/workflows/ci.yml` executes `0000`–`0004` migrations/rollbacks on `postgres:16-alpine`, `npm test` via `scripts/run-tests.mjs`, and all three Chromium E2E suites. Remote execution of Task 035 changes awaits explicit push authorization.
- **BLOCKED / SKIPPED in Current Container (Requires External PostgreSQL 16 / Live API Key / External Infra):**
  - Local disposable PostgreSQL 16 (`18` skipped PG tests across `authAndMultiTenancy`, `e2eWorkflow`, `opsAndMonitoring`, `apiAndDb`, `objectStorageAndRateLimit`, `usageQuotas`, `authSecurityTask021`, `authSecurityTask023`, `task025PrePilotBlockers`, and `task035P1Completion`) and live Gemini API smoke test (`1` skipped test in `tests/extractionValidation.test.ts`). Managed Cloud SQL was intentionally never connected or mutated.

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
