# NORUS QUOTEFLOW — Recommended Next Task (`TASK 035`)

**Selected Milestone:** **Task 035 — CI Regression Stabilization (`Step [8]`) & P1 Pre-Pilot Application Completeness**  
**Prepared By:** Task 034 Repository Sync & P1 Planning  
**Date:** 2026-12-01  
**Predecessor Baseline:** Remote `main` @ `d91637b8` (`160/160` local file parity verified; CI Runs `#29`–`#30` red at Step `[8]`)

---

## 1. Selection Justification (Single Highest-Priority Next Task)

**Task 035** is the single highest-priority next milestone because **two prerequisites must clear together before staging cutover, pilot onboarding, billing, or public marketplace submissions make sense**:
1. **Remote `main` CI is currently failing (`#29` and `#30`) at `verify` Step `[8]`:** Even though `d91637b8` has full `160/160` parity with GitHub, `browser-e2e` is currently skipped on `main` because `verify` Step `[8]` failed. Diagnosing and eliminating the parallel-PostgreSQL maintenance/concurrency flake puts CI back to `100%` green.
2. **Real procurement users still hit `P1` operational walls in daily use:** Buyers have zero UI visibility into monthly extraction/storage quotas (`GET /api/organization/usage` is unused in `src/`), cannot edit/close/delete RFQs, suppliers, or catalog items (`POST`-only, and `ItemsView` lacks even item creation), hit a hard `300`-row UI audit cap with no pagination/export, and `tests/browserPublicWebsiteE2E.mjs` is not yet enforced in CI.

---

## 2. Exact In-Scope Deliverables for Task 035

1. **P0 — Diagnose & Stabilize CI Step `[8]` (`verify` Job):**
   - Inspect/reproduce the Step `[8]` failure on PostgreSQL 16 (specifically isolating or serializing the 3 competing `runScheduledMaintenance` tests in `tests/opsAndMonitoring.test.ts`, `tests/usageQuotas.test.ts`, and `tests/task025PrePilotBlockers.test.ts` that share advisory lock `842910384721` and perform global cross-org sweeps during parallel `tsx --test` execution).
   - Verify no other shared-DB bucket/timing races exist across `tests/*.test.ts`.
2. **P1 — Organization Usage & Quota Meter UI (`GET /api/organization/usage`):**
   - Fetch `/api/organization/usage` in authenticated workspace/org state (guarded cleanly for `DEMO_MODE`).
   - Render plan label, UTC `resetAt`, extraction meter (`committed + activeReserved / limit`, plus `legacy` unlimited formatting), storage utilization bar, and unverified token counter in `OrganizationView.tsx`, with `>= 80%` contextual warning banner and clear `429` error handling in `RfqWorkspace.tsx`.
3. **P1 — Master Data & RFQ Lifecycle CRUD (`PATCH`/`DELETE` + `ItemsView` Create):**
   - Add `GET /api/rfqs/:rfqId`, `PATCH /api/rfqs/:rfqId` (metadata, invited suppliers, close/reopen status, and BOM edits blocked with `409` once quotes/active awards exist), and `DELETE /api/rfqs/:rfqId` (blocked `409` if quotations or awards exist so storage outbox and audit trails stay intact).
   - Add `PATCH /api/suppliers/:supplierId` (including duplicate GSTIN/name `409` check) and `DELETE /api/suppliers/:supplierId` (respecting `quotations` / `award_allocations` `ON DELETE RESTRICT` -> `409`).
   - Add `PATCH /api/items/:itemId` and `DELETE /api/items/:itemId` (blocked `409` if referenced in `price_history` or `rfq_items`), wire `appendAuditTx` into `createCatalogItem`, and add UI create/edit/delete actions in `ItemsView`, `SuppliersView`, and `RfqWorkspace` (plus `demoWorkspace.ts` parity).
4. **P1 — Uncap Audit Trail via Keyset Pagination, Export & DB Immutability:**
   - Add `GET /api/audit-logs` (`(createdAt, id)` keyset cursor pagination + `entityType`/`action`/`q` filters) and `GET /api/audit-logs/export` (CSV with formula-injection protection / JSON).
   - Update `ReportsView` (`SecondaryViews.tsx`) with search/filter, cursor pagination, and export controls.
   - Add migration `0004_audit_immutability_and_indexes.sql` (+ rollback) introducing `(organization_id, created_at DESC, id DESC)` index and `BEFORE UPDATE OR DELETE` immutability trigger on `audit_logs` compatible with transactional org cleanup (`tests/_helpers.ts`).
5. **P1/P2 — Public Website CI Parity, Targeted Throttles & Email Resilience:**
   - Wire `node tests/browserPublicWebsiteE2E.mjs` into `.github/workflows/ci.yml` `browser-e2e` job (reusing the existing `npm run build` step) and add `0004` + rollback assertions to `verify`.
   - Apply `PostgresRateLimitStore` limits to `POST /api/organizations/switch`, `GET /api/workspace`, `GET /api/organization/usage`, `GET /api/audit-logs`, and `GET /api/documents/:docId/signed-url`; wrap `resend-verification` and `invitations` email calls in graceful `try/catch`; add `scripts/apply-pg-migrations.ts` for idempotent CI/Cloud SQL parity.

---

## 3. Strictly Out of Scope for Task 035

- Modifying core billing/checkout/MoR flows or activating payments.
- Executing production Cloud SQL cutover, Resend DNS changes, GCP Cloud Scheduler provisioning, or live Gemini unit-economics runs (those form the immediate **Operator Staging Gate** once Task 035 turns CI green).
- Removing `REVIEW DRAFT` legal notices without adult owner / counsel sign-off, or submitting listings to G2 / Product Hunt / AWS Marketplace.
- Running unauthorized `git commit` or `git push` commands inside sandboxed sessions.

---

## 4. Acceptance Criteria (`Definition of Done` for Task 035)

1. `npm run lint` (`tsc --noEmit`) exits `0`.
2. `npm run build` (`vite build`) exits `0`.
3. Every unit, demo, and PostgreSQL integration test passes cleanly with **zero concurrency flakes** on `postgres:16-alpine` (including new tests for RFQ/Supplier/Item `PATCH`/`DELETE` `409`/`404`/`403` guards, `/api/audit-logs` tie-broken keyset pagination across `> 350` rows, `audit_logs` DB trigger, `/api/organization/usage` lifecycle, and rate limits).
4. `.github/workflows/ci.yml` executes `0000`–`0004` (+ rollbacks), `npm test`, `browserE2E.mjs`, `browserAuthInvitationE2E.mjs`, and `browserPublicWebsiteE2E.mjs` cleanly on push (`verify` + `browser-e2e` both green).
5. Zero regressions to existing landed-cost normalization, math-gate enforcement, `AUD-P1-01` Google pre-hijack protection, or `storageDeletionOutbox` durability.
