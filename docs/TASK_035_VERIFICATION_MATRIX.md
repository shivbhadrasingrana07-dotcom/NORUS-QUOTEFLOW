# NORUS QUOTEFLOW — Task 035 Verification Matrix

**Date:** 2026-12-01  
**Baseline:** Remote `main` @ `d91637b8`

---

## 1. Workstream Implementation Matrix

| Workstream | Files Created / Modified | Verification Coverage | Status |
|---|---|---|---|
| **A. CI Step `[8]` Stabilization** | `scripts/run-tests.mjs`, `package.json` | Phase 1 runs `13` isolated suites in parallel; Phase 2 runs `opsAndMonitoring.test.ts`, `usageQuotas.test.ts`, and `task025PrePilotBlockers.test.ts` serially (`--test-concurrency=1`). Executed locally; PG16 execution awaits CI push. | **Implemented & Locally Verified** |
| **B. Organization Usage & Quota UI** | `src/components/UsageQuotaPanel.tsx`, `src/components/OrganizationView.tsx`, `src/components/DashboardView.tsx`, `src/components/RfqWorkspace.tsx`, `src/App.tsx`, `src/lib/format.ts`, `src/lib/apiError.ts` | SSR assertions (`tests/task035P1Completion.test.ts`) + Playwright Chromium (`TASK_035_AUTH_QUOTA_UI_E2E_PASSED`) verify healthy, `>= 80%` warning, `100%` limit, `legacy` unlimited, loading/error states, `costVerified: false` disclosure, and defensive fallback against incomplete JSON/HTML responses. | **Verified** |
| **C. RFQ / Supplier / Item CRUD & Archival** | `drizzle/0004_supplier_archival_and_audit_index.sql` (+ rollback), `src/db/schema.ts`, `server/pgStore.ts`, `server/demoWorkspace.ts`, `server.ts`, `src/components/RfqEditModal.tsx`, `src/components/RfqCreateModal.tsx`, `src/components/ConfirmModal.tsx`, `src/components/SecondaryViews.tsx`, `src/components/RfqWorkspace.tsx`, `src/App.tsx` | HTTP/store/unit tests (`tests/task035P1Completion.test.ts`) + Playwright Demo UI E2E (`TASK_035_DEMO_UI_E2E_PASSED`) verify `GET`/`PATCH`/`DELETE` RFQs, Supplier edit/archive/reactivate/delete, Catalog Item Add/Edit/Delete + `CATALOG_ITEM_*` audits, dependency/duplicate `409` locks, RBAC `403`, and accessible `htmlFor`/`id` controls. PG16 tests written & skipped locally until CI PG16. | **Implemented & Unit/HTTP/UI Verified** |
| **D. Uncapped Keyset Audit Pagination & Export** | `server/pgStore.ts`, `server/demoWorkspace.ts`, `server.ts`, `src/components/SecondaryViews.tsx`, `src/App.tsx`, `drizzle/0004_supplier_archival_and_audit_index.sql` | Keyset `(createdAt DESC, id DESC)` cursor pagination verified with same-millisecond tie-breakers across `340+` seeded rows (`0` skips/duplicates), `400` on malformed cursor, `Cache-Control: private, no-store`, `sanitizeCsvCell` formula neutralization (`=`, `+`, `-`, `@`, tab/CR), JSON/CSV exports, and 40-item Playwright pagination/CSV download verification. | **Verified** |
| **E. Public Website CI E2E Integration** | `.github/workflows/ci.yml` (line 268) | `node --import tsx tests/browserPublicWebsiteE2E.mjs` verified locally at desktop `1440x900` & mobile `390x844` with zero horizontal overflow (`PUBLIC_WEBSITE_BROWSER_E2E_PASSED`) and wired into `browser-e2e`. | **Verified Locally & Wired in CI** |
| **F. Documentation Synchronization** | `docs/PROJECT_STATUS.md`, `docs/NEXT_TASK.md`, `docs/DATABASE_SCHEMA.md`, `docs/API_DOCUMENTATION.md`, `docs/TESTING.md`, `docs/COMMERCIAL_WEBSITE.md`, `docs/TASK_035_EXECUTIVE_REPORT.md`, `docs/TASK_035_VERIFICATION_MATRIX.md` | Every claim cross-checked against `server.ts`, `drizzle/0004_*.sql`, `.github/workflows/ci.yml`, `scripts/run-tests.mjs`, and actual test/browser runs. | **Complete** |

---

## 2. Command & Check Verification Ledger

| Check / Command | Environment | Result | Notes |
|---|---|---|---|
| `npm run lint` (`tsc --noEmit`) | Local Sandbox | **Exit `0`** | `0` TypeScript errors |
| `npm run build` (`vite build`) | Local Sandbox | **Exit `0`** | `1983` modules transformed (`dist/index.html`) |
| `npm test` (`node scripts/run-tests.mjs`) | Local Sandbox (no PG16, no Gemini key) | **Exit `0`** | `107` total across `16` files: `88` passed, `0` failed, `19` skipped (`18` disposable PG16 + `1` live Gemini) |
| `npm audit --json` | Local Sandbox | **`8` transitive advisories** | `0` critical, `4` high (`firebase` -> `@grpc/grpc-js`), `4` moderate (`drizzle-kit` -> nested `esbuild`), `0` direct `xlsx` |
| `node tests/browserE2E.mjs` | Playwright Chromium vs `DEMO_MODE=true` (`127.0.0.1:3000`) | **Exit `0` (`BROWSER_E2E_PASSED`)** | Validated `%PDF-` (`21821` bytes) & `PK` (`7662` bytes) downloads + RFQ-to-Approval flow |
| `node tests/browserAuthInvitationE2E.mjs` | Playwright Chromium vs `dist/` | **Exit `0` (`AUTH_INVITATION_BROWSER_E2E_PASSED`)** | Zero console/page errors |
| `node --import tsx tests/browserPublicWebsiteE2E.mjs` | Playwright Chromium vs `dist/` | **Exit `0` (`PUBLIC_WEBSITE_BROWSER_E2E_PASSED`)** | Verified all public routes + desktop `1440x900` & mobile `390x844` zero overflow |
| Task 035 Demo & Auth Quota Interactive Playwright Checks | Playwright Chromium | **Exit `0`** | Verified Demo CRUD/archival + 40-item Audit pagination/CSV export (`TASK_035_DEMO_UI_E2E_PASSED`) & Authenticated quota meters/banners (`TASK_035_AUTH_QUOTA_UI_E2E_PASSED`) |
| GitHub Actions `verify` & `browser-e2e` | Remote CI (`postgres:16-alpine`) | **Pending Push Authorization** | Runs `0000`–`0004` apply/rollback/re-apply + all `18` PG tests + 3 Chromium E2E suites |
| Cloud SQL `0001`–`0004`, Resend, S3/R2, `RUN_LIVE_GEMINI_TESTS=true` | Staging / Production GCP | **Not Executed** | Intentionally isolated pending staging cutover |
