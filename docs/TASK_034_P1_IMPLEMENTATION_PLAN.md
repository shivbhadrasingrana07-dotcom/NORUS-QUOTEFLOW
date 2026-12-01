# NORUS QUOTEFLOW — Task 034 P1 Implementation Plan

**Prepared By:** Principal Engineer & Technical Program Manager  
**Date:** 2026-12-01  
**Baseline Codebase:** Remote `main` @ `d91637b8` (`160/160` byte-for-byte parity)  
**Scope:** Strictly evidence-backed engineering plan covering CI Step `[8]` regression stabilization (`P0`/`P1`), Task 033's `4` verified application/CI gaps (`P1`), and co-dependent migration/security items (`P1`/`P2`). Zero code changes made in Task 034.

---

## 1. Prioritized Gap Register (`P0`–`P3`)

| Priority | Gap ID | Area | Exact Code / Config Locations Verified | Summary of Verified State |
|---|---|---|---|---|
| **`P0`** | **GAP-CI-01** | **CI Step `[8]` Regression & PG Test Concurrency** | `.github/workflows/ci.yml:138-140`, `package.json:13`, `server/maintenance.ts:47,118-149,154-415`, `tests/opsAndMonitoring.test.ts:949,1000`, `tests/usageQuotas.test.ts:1462,1486`, `tests/task025PrePilotBlockers.test.ts:1411` | `main` CI Runs `#29` and `#30` failed in Step `[8]` (raw logs HTTP `403` unauthenticated). `tsx --test tests/*.test.ts` runs all test files in parallel against shared `quoteflow_test`, where 3 files invoke global `runScheduledMaintenance` sharing `MAINTENANCE_ADVISORY_LOCK_ID = 842910384721` and mutating cross-org rows. |
| **`P1`** | **GAP-APP-A** | **Organization Usage & Quota Meter UI** | Backend exists at `server.ts:1732-1745`, `server/pgStore.ts:3097-3199`, `server/usagePolicy.ts`, `src/types.ts:61-106`. Frontend: `0` references to `/api/organization/usage` in `src/` (`src/components/OrganizationView.tsx`, `src/components/RfqWorkspace.tsx`, `src/components/SecondaryViews.tsx`, `src/App.tsx`). | `GET /api/organization/usage` returns full extraction/storage/token usage (`OrganizationUsageSummary`), but **no frontend component fetches or renders it**. Users hit silent `429` extraction/storage denials with no meter, reset date, or 80%+ warning. |
| **`P1`** | **GAP-APP-B** | **RFQ, Supplier & Catalog Item CRUD (`PATCH`/`DELETE` + Item Create UI)** | `server.ts:1769-1833`, `server/rbac.ts:21-36`, `server/pgStore.ts:2180-2574`, `src/db/schema.ts:115-231,264-266,382-393`, `src/components/SecondaryViews.tsx:25-525`, `src/components/RfqWorkspace.tsx` | Only `POST` exists for RFQs, Suppliers, and Catalog Items. `ItemsView` (`SecondaryViews.tsx:419-525`) lacks even an "Add Item" UI trigger, `createCatalogItem` (`pgStore.ts:2528-2574`) omits `appendAuditTx`, and **zero `PATCH`/`DELETE` routes or UI editors exist** for RFQs, Suppliers, or Catalog Items. |
| **`P1`** | **GAP-APP-C** | **Audit Log `300`-Row Cap, Pagination, Export & DB Immutability** | `server/pgStore.ts:1699-1704`, `src/db/schema.ts:403-420`, `src/components/SecondaryViews.tsx:600-626`, `tests/_helpers.ts:373` | `loadTenantWorkspace` hard-caps `auditLogs` at `.limit(300)` (`orderBy(desc(auditLogs.createdAt))`). No `GET /api/audit-logs` cursor pagination, filtering, or CSV/JSON export exists, and `audit_logs` has no DB `BEFORE UPDATE OR DELETE` trigger (must preserve org cascade / test cleanup cleanly!). |
| **`P1`** | **GAP-CI-02** | **Public Commercial Website Browser E2E Missing in CI** | `src/lib/publicRoutes.ts:1-100`, `src/components/public/PublicSiteRouter.tsx:1-86`, `tests/browserPublicWebsiteE2E.mjs:1-185`, `tests/publicWebsiteTask028.test.ts:1-357`, `.github/workflows/ci.yml:144-214` | All `10` canonical public routes (`/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/security`, plus `/home` alias) have unit/HTTP tests, and `browserPublicWebsiteE2E.mjs` exists (`185` lines, desktop + `390px` mobile + contact form), **but CI `browser-e2e` omits it completely**. |
| **`P2`** | **GAP-SEC-01** | **Targeted Rate-Limit & Email Error-Handling Hardening** | `server.ts:1692-1745` (`workspace`, `usage`), `organizations/switch`, `documents/:docId/signed-url`, `resend-verification`, `invitations` | High-fanout authenticated endpoints lack `PostgresRateLimitStore` throttles, and invite/verification email dispatches need graceful `try/catch` handling rather than unhandled `500`s on transient SMTP/Resend faults (cross-referenced from Task 033). |
| **`P2`** | **GAP-MIG-01** | **Migration Tracking & Idempotent Runner Parity** | `drizzle/meta/_journal.json:1-13`, `drizzle/0000..0003*.sql`, `.github/workflows/ci.yml:60-134` | `_journal.json` tracks only `0000`; `0001`–`0003` are applied manually via `psql` in CI. A shared idempotent migration script (`schema_migrations` or unified runner) prevents CI vs. Cloud SQL drift. |

---

## 2. Detailed Verification & Implementation Specification by Workstream

### Workstream 0 (`P0`): Diagnose & Stabilize CI Step `[8]` (`verify` Job)

- **Root Evidence:**
  - `.github/workflows/ci.yml:138-140` executes `npm test`, which maps to `tsx --test tests/*.test.ts` (`package.json:13`).
  - `node --test` executes test files concurrently in separate workers against one shared `quoteflow_test` DB.
  - Global `runScheduledMaintenance` (`server/maintenance.ts:79`) uses `MAINTENANCE_ADVISORY_LOCK_ID = 842910384721` (`pg_try_advisory_lock`) and mutates `sessions`, `invitations`, `users`, `rate_limit_buckets`, `stored_documents`, `storage_deletion_outbox`, and `ai_extraction_reservations` across **all organizations**.
  - `tests/opsAndMonitoring.test.ts:949,1000`, `tests/usageQuotas.test.ts:1462,1486`, and `tests/task025PrePilotBlockers.test.ts:1411` all invoke `runScheduledMaintenance` concurrently against `quoteflow_test` and assert exact `>= 1` counts.
- **Implementation Plan:**
  1. Reproduce `npm test` against disposable local/CI `postgres:16-alpine` to capture full failing stdout/stderr (or download authenticated Run `#30` log).
  2. Scope or serialize maintenance integration tests cleanly: either pass `testIsolation` / wait-retry advisory lock in a dedicated sequential maintenance test suite (`npm run test:pg-serial`) or allow an optional `organizationId` filter for test assertions while testing the global unscoped lock/run in a single serialized test file (`tests/opsAndMonitoring.test.ts`), eliminating cross-file interference in parallel `tsx --test`.
  3. Confirm no shared rate-limit bucket collisions across parallel test servers (verify `startIntegratedTestServer()` defaults vs `PostgresRateLimitStore` tests).
- **Acceptance Criteria:** Re-running CI `verify` passes Step `[8]` deterministically across multiple consecutive runs (targeting `0` flakes in `5` runs).

---

### Workstream A (`P1`): Organization Usage & Quota Meter UI

- **Verified Backend Contract (`server.ts:1732-1745`, `server/pgStore.ts:3097-3199`, `src/types.ts:61-106`):**
  - Endpoint: `GET /api/organization/usage` (`requireAuth` + `requireOrgAndPermission('workspace:read')` — permitted for all `5` roles: `owner`, `admin`, `buyer`, `approver`, `viewer`).
  - Returns `OrganizationUsageSummary`:
    - `planTier` (`'starter' | 'growth' | 'pro' | 'legacy'`), `planLabel`, `isUnvalidatedHypothesis` (`true` for non-legacy tiers; UI must NOT present unvalidated pricing/plan claims as audited SLA!).
    - `periodMonth` (`YYYY-MM`), `periodStart`, `resetAt` (next UTC month start).
    - `extractions`: `{ limit, committed, activeReserved, remaining, isCustomOverride }`.
    - `storage`: `{ limitBytes, usedBytes, activeReservedBytes, remainingBytes, isCustomOverride }`.
    - `tokens`: `{ periodMonth, promptTokens, candidatesTokens, totalTokens, unavailableEventsCount, costVerified: false }`.
  - **Edge Case Verified:** When `demoMode === true`, `/api/organization/usage` is not part of the synthetic demo server (`server.ts` mounts demo routes only); `OrganizationView` already separates live org vs demo state, so usage fetch MUST guard `if (!demoMode && activeOrganization)`.
  - **Custom/Legacy Edge Case:** Legacy tier has `null` limits (`limit === null` / `limitBytes === null`) — UI must render `"Unlimited (Legacy)"` cleanly rather than dividing by zero (`NaN%`).
- **Business & UX Impact:** Prevents blind mid-upload `429` extraction/storage quota failures for procurement managers and gives admins visibility into reserved-in-flight vs committed usage and UTC reset timing.
- **Exact Implementation Plan:**
  1. **Typed Fetch & State (`src/App.tsx` / `src/components/OrganizationView.tsx`):** Fetch `GET /api/organization/usage` alongside `/api/workspace` (for live orgs) and refresh after every extraction, quotation delete, or org switch (`handleSwitchOrg`). Expose an inline loading skeleton and non-blocking error/retry alert.
  2. **Detailed Meter Panel (`src/components/OrganizationView.tsx`):** Add a "Plan & Monthly Usage" card showing `planLabel`, UTC `resetAt` date, Extraction progress bar (`(committed + activeReserved) / limit`, breaking out `in-flight reserved` if `> 0`), Storage MB/GB utilization bar, and `tokens.totalTokens` telemetry counter (explicitly labeling cost telemetry unverified/informational when `costVerified === false`).
  3. **In-Workflow Warning & `429` Handling (`src/components/RfqWorkspace.tsx` & `src/App.tsx`):** Show a subtle contextual banner when extraction or storage utilization is `>= 80%` (or exhausted at `100%`), and surface clear actionable quota error feedback on `429` upload/extract responses (including `resetAt`).
- **Required Tests:**
  - Unit/component render & formatting helper tests (zero-limit `legacy` handling, `80%` warning threshold, `activeReserved` math, UTC reset formatting).
  - Real PG integration verification confirming `/api/organization/usage` reflects committed + reserved increments and decrements after delete/rollback/maintenance, plus Playwright or DOM check verifying the usage panel renders cleanly without throwing in `DEMO_MODE`.

---

### Workstream B (`P1`): Complete Master Data & RFQ Lifecycle CRUD (`PATCH` / `DELETE` + Item Create)

- **Verified Gaps & Schema Constraints (`src/db/schema.ts`, `server/rbac.ts`, `server/pgStore.ts`):**
  1. **RFQs (`src/db/schema.ts:184-231`, `server/pgStore.ts:2180-2350`, `server.ts:1769-1790`):**
     - Currently `POST /api/rfqs` only. No `GET /api/rfqs/:rfqId`, `PATCH /api/rfqs/:rfqId`, or `DELETE /api/rfqs/:rfqId`.
     - **Business Dependency Rules:**
       - Metadata edits (`title`, `deadlineDate`, `incoterms`, `deliveryLocation`, `invitedSupplierIds`, `status` close/reopen) require `rfq:write` (`owner`, `admin`, `buyer`).
       - Editing `currency` or modifying/deleting `rfq_items` MUST be blocked (`409 Conflict`) once any `quotations` or non-withdrawn/non-rejected `awards` exist on that RFQ (preventing orphaned `quotation_lines.rfqItemId` or currency mismatch corruption). Allow adding new BOM lines or safe status transitions (`collecting`/`in_review` -> `closed`/`cancelled` and back to `collecting` if no `approved` or `pending` award exists).
       - `DELETE /api/rfqs/:rfqId`: Restrict to `owner` / `admin` / `buyer` (or `rfq:delete` if restricted to `owner`/`admin`), and **block deletion (`409`) if any `quotations` or `awards` exist** (or enforce clean explicit rejection so audit/document history and storage outbox integrity are never silently cascade-wiped!). Specifically, note `rfqs -> quotations` has `onDelete: 'cascade'` in `schema.ts:263`, which would bypass `storageDeletionOutbox` cleanup and wipe quote history if an unconstrained SQL `DELETE` on `rfqs` ran! Blocking delete when quotes/awards exist guarantees outbox + audit integrity without schema changes.
  2. **Suppliers (`src/db/schema.ts:115-136`, `server/pgStore.ts:2435-2526`, `server.ts:1792-1813`):**
     - Currently `POST /api/suppliers` only.
     - `PATCH /api/suppliers/:supplierId` (`supplier:write`): Validate non-empty `name`, re-run org-scoped case-insensitive duplicate `name` and `taxId` (GSTIN/VAT) conflict check (`409`) excluding `supplierId`, update inside `db.transaction`, and record `SUPPLIER_UPDATED` via `appendAuditTx`.
     - `DELETE /api/suppliers/:supplierId` (`supplier:write`): Inside transaction with `.for('update')`, check referencing `quotations` (`schema.ts:266` `ON DELETE RESTRICT`), `award_allocations` (`schema.ts:393` `ON DELETE RESTRICT`), and `rfqs.invitedSupplierIds`. Block with `409 Conflict` if referenced by any quotation or award allocation (and strip deleted ID from `rfqs.invitedSupplierIds` or block if invited on active RFQs). Record `SUPPLIER_DELETED` via `appendAuditTx`.
  3. **Catalog Items (`src/db/schema.ts:138-182`, `server/pgStore.ts:2528-2574`, `server.ts:1815-1833`, `SecondaryViews.tsx:419-525`):**
     - `ItemsView` (`SecondaryViews.tsx:419`) has **NO "Add Item" UI button or modal**, even though `POST /api/items` exists!
     - `createCatalogItem` (`pgStore.ts:2528-2574`) currently takes no `actorUserId`/`actorName`/`actorRole` and writes **zero `audit_logs`** (and skips duplicate `skuCode`/`normalizedName` guard!). Fix `createCatalogItem` to enforce duplicate SKU/name checks (`409` or clear merge rule) and write `CATALOG_ITEM_CREATED` via `appendAuditTx`.
     - Add `PATCH /api/items/:itemId` (`item:write`): Edit `skuCode`, `name`, `defaultUom`, `hsnSacCode` (recompute `normalizedName`, check duplicates, write `CATALOG_ITEM_UPDATED`).
     - Add `DELETE /api/items/:itemId` (`item:write`): Check `rfq_items.itemId` and `price_history` (`price_history` has `lastAwardedAt` / historical procurement price memory!). Block (`409 Conflict`) deleting catalog items that have recorded `price_history` or are linked to `rfq_items` so historical landed-cost intelligence is never silently destroyed; write `CATALOG_ITEM_DELETED` on allowed delete.
  4. **RBAC, Tenant Isolation & Frontend UI (`src/App.tsx`, `src/components/SecondaryViews.tsx`, `src/components/RfqWorkspace.tsx`):**
     - `viewer` and `approver` MUST receive `403` on all `PATCH`/`DELETE` RFQ/Supplier/Item routes (`server/rbac.ts`).
     - Cross-org IDs MUST return `404` (`and(eq(table.id, id), eq(table.organizationId, organizationId))`).
     - Add Edit/Close/Delete controls in `RfqWorkspace.tsx` (header edit modal + close/reopen/delete with confirmation dialog—never `window.confirm`), `SuppliersView` (inline/modal Edit + Delete action buttons gated by role), and `ItemsView` (Add Item + Edit + Delete gated by role). Update `server/demoWorkspace.ts` for parity in `DEMO_MODE`.
- **Dependencies:** Independent of Workstreams A and C; shares RBAC/UI shell in `src/App.tsx`.
- **Required Tests:** Unit tests (`demoWorkspace`), RBAC (`403` for `viewer`/`approver`), cross-tenant `404` isolation, PG transactional dependency-lock `409` tests (supplier with quote, item with `price_history`, RFQ with quote/award), duplicate GSTIN/SKU `409` on `PATCH`, and `audit_logs` presence assertions.

---

### Workstream C (`P1`): Remove `300`-Row Audit Log Cap via Paginated Endpoint, Export & DB Immutability

- **Verified State (`server/pgStore.ts:1699-1704`, `src/db/schema.ts:403-420`, `src/components/SecondaryViews.tsx:600-626`):**
  - `loadTenantWorkspace` limits `auditLogs` to `.limit(300)` ordered by `desc(auditLogs.createdAt)`.
  - `audit_logs.created_at` is stored as ISO-8601 UTC `text` with index `audit_logs_org_created_idx (organization_id, created_at)` (`src/db/schema.ts:419`).
  - **Keyset Tie-Breaker Requirement:** Multiple audit events generated inside the same transaction or within 1ms (e.g., `approveAward` + `PRICE_MEMORY_UPDATED`) can share identical `createdAt` strings. Keyset cursor pagination MUST order by `desc(auditLogs.createdAt), desc(auditLogs.id)` and compare `(createdAt < cursorCreatedAt) OR (createdAt = cursorCreatedAt AND id < cursorId)` (encoded as opaque base64url cursor `{ createdAt, id }`) so no rows are ever skipped or duplicated across pages.
- **Implementation Plan:**
  1. **Backend Routes (`server.ts`, `server/pgStore.ts`):**
     - `GET /api/audit-logs`: Protected by `requireAuth`, `requireOrgAndPermission('workspace:read')`, and `PostgresRateLimitStore` throttle. Supports `limit` (clamped `1..100`, default `50`), `cursor`, `entityType`, `action`, `q` (case-insensitive substring filter on `detail`/`actorName`/`entityId`). Returns `{ entries, nextCursor, totalCount }` strictly scoped to `organizationId`.
     - `GET /api/audit-logs/export`: Streams CSV (`text/csv`, formula-injection sanitized via existing `escapeCsvCell` / `='` guard if applicable!) or JSON (`application/json`) across full org audit history (chunked DB keyset batches of `500` rows, capped safely at e.g. `50,000` rows or streaming response) filtered by `entityType`/`action`/`q`, recording an optional export audit event or log entry.
  2. **Frontend UI (`src/components/SecondaryViews.tsx` — `ReportsView`):**
     - Replace static `.map(auditLogs)` limited to workspace preload with an interactive paginated audit table/feed (entityType filter, search input, "Load More" / page cursor controls, and "Export CSV" button) while keeping workspace initial load fast (e.g., latest `50`–`100` in `/api/workspace` or fetched directly on `ReportsView`). Handle loading/error states and `DEMO_MODE` parity (`server/demoWorkspace.ts`).
  3. **Database Immutability Trigger (Migration `0004_audit_immutability_and_indexes.sql` + rollback):**
     - Add PostgreSQL `BEFORE UPDATE OR DELETE` trigger on `audit_logs` raising an exception against application tampering, **WITH AN EXPLICIT ARCHITECTURAL GUARD** discovered during Task 034: `cleanupTestOrganizationsAndUsers` (`tests/_helpers.ts:373`) currently runs `DELETE FROM audit_logs WHERE organization_id IN (...)`, and `organizations` has `ON DELETE CASCADE` (`src/db/schema.ts:409`). If the trigger blocks *every* `DELETE` unconditionally, deleting a test organization via `tests/_helpers.ts` or `ON DELETE CASCADE` will fail with a trigger exception!
     - **Safe Design:** Either (a) allow `DELETE` only when the parent `organizations` row no longer exists / via `CASCADE` / `SET LOCAL quoteflow.allow_audit_cascade = 'on'` inside test cleanup & org-purge helpers, while rejecting direct `UPDATE` and unprivileged `DELETE`, OR (b) use a trigger function that checks `pg_trigger_depth() > 0` / parent deletion + session GUC `current_setting('quoteflow.audit_purge_authorized', true) = 'true'` set exclusively inside transactional test cleanup (`tests/_helpers.ts`)! Add an index on `(organization_id, created_at DESC, id DESC)` to back keyset pagination cleanly.
- **Required Tests:** Keyset pagination across `> 350` seeded audit entries including identical-millisecond timestamps (`0` duplicates, `0` skipped rows), cross-org isolation (`404`/empty), CSV formula-injection neutralization check, and PG test proving `UPDATE audit_logs` and unguarded `DELETE FROM audit_logs` fail at DB level while `cleanupTestOrganizationsAndUsers` succeeds cleanly.

---

### Workstream D (`P1`): Public Commercial Website CI Integration

- **Verified Routes & Coverage (`src/lib/publicRoutes.ts:3-15`, `tests/browserPublicWebsiteE2E.mjs:1-185`, `.github/workflows/ci.yml:144-214`):**
  - `10` canonical routes: `/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/security` (plus `/home` -> `/`).
  - `tests/browserPublicWebsiteE2E.mjs` already tests desktop (`1440x900`) & mobile (`390x844`) navigation, zero unexpected `4xx`/`5xx`/`console.error`, legal `REVIEW DRAFT` banners, `/demo` sandbox entry, and `/contact` API submission using its own ephemeral `startPublicSiteServer` (`127.0.0.1:0`) with `MemoryRateLimitStore`.
- **Implementation Plan (`.github/workflows/ci.yml`):**
  1. In `browser-e2e` job (which already runs `npm run build` at line `208` before `browserAuthInvitationE2E.mjs`), add `node tests/browserPublicWebsiteE2E.mjs` right after `node tests/browserAuthInvitationE2E.mjs` (reusing the same Playwright Chromium install and `dist/` build without starting any duplicate port-3000 server).
  2. Extend `tests/browserPublicWebsiteE2E.mjs` only if needed to explicitly hit **all `10`** canonical `PUBLIC_PAGE_PATHS` (currently confirm `/pricing`, `/demo`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/security`, `/`, `/product`, `/features` are all asserted with zero horizontal overflow at `390px` and non-zero heading checks).
- **Acceptance Criteria:** `browser-e2e` job runs `browserE2E.mjs`, `browserAuthInvitationE2E.mjs`, and `browserPublicWebsiteE2E.mjs` cleanly in CI without flakiness or redundant build steps.

---

### Workstream E (`P2` Companion Hardening inside Same Engineering Milestone): Targeted Throttles, Email Resilience & Migration Runner

- **Scope:**
  1. Apply `PostgresRateLimitStore` read/switch throttles to `POST /api/organizations/switch`, `GET /api/workspace`, `GET /api/organization/usage`, `GET /api/audit-logs`, and `GET /api/documents/:docId/signed-url` (keeping headroom high enough never to throttle normal interactive UI clicks).
  2. Wrap `POST /api/auth/resend-verification` and `POST /api/organizations/current/invitations` email delivery failures in explicit `try/catch` (returning actionable error JSON instead of unhandled `500`s, and ensuring failed invite emails roll back or stay safely recoverable).
  3. Add an idempotent SQL migration runner (`scripts/apply-pg-migrations.ts` tracking `0000`–`0004` in a `schema_migrations` table, respecting `0001_tenant_integrity_preflight.sql`) and wire migration `0004` (+ rollback) into `.github/workflows/ci.yml`.

---

## 3. Dependency Graph & Execution Sequence

```text
[1] P0: Reproduce & Fix CI Step [8] Maintenance Test Race (tests/* + ci.yml verification)
        │
        ├──▶ [2] P1: Workstream A — Usage/Quota UI (OrganizationView + RfqWorkspace + App)
        ├──▶ [3] P1: Workstream B — RFQ/Supplier/Item PATCH/DELETE + ItemsView Create + Audit + Tests
        ├──▶ [4] P1: Workstream C — /api/audit-logs Keyset Pagination + Export + 0004 Trigger + UI
        ├──▶ [5] P2: Workstream E — Endpoint Throttles + Email Try/Catch + Idempotent Migration Runner
        │
        └──▶ [6] P1: Workstream D — Wire browserPublicWebsiteE2E.mjs + 0004 into .github/workflows/ci.yml
                 │
                 ▼
            Full Verification Gate: tsc --noEmit + vite build + npm test (0 PG skips in CI) + Chromium E2E
```

*(Note: After repo engineering passes CI, external Operator Milestones—Cloud SQL `0001`–`0004` + PITR drill, `RUN_LIVE_GEMINI_TESTS=true`, S3/R2, Resend DNS, custom domain TLS, adult legal sign-off—proceed before public onboarding.)*
