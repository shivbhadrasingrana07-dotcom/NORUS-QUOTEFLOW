# Next Task — Push Authorization, Remote PG16 CI Verification, Controlled Staging Cutover & Design-Partner Pilot

## Completed Through Task 035
- **Task 035 CI Stabilization, P1 Product Completion & Public Website E2E:**
  - **CI Step `[8]` Stabilization (`scripts/run-tests.mjs`):** Split `npm test` into Phase 1 (13 isolated parallel `.test.ts` files) and Phase 2 (3 shared-DB maintenance `.test.ts` files run sequentially with `--test-concurrency=1`) so shared `quoteflow_test` `runScheduledMaintenance` tests cannot race in CI.
  - **Organization Usage & Quota UI (`UsageQuotaPanel`, `OrganizationView`, `DashboardView`, `RfqWorkspace`, `App.tsx`):** Surfaced `GET /api/organization/usage` with monthly extraction/storage meters, `>= 80%` warning and `100%` exhausted banners, UTC reset date, unverified Gemini token telemetry (`costVerified: false`), legacy-unlimited guard, and actionable `429` error parsing (`src/lib/apiError.ts`).
  - **Complete RFQ, Supplier & Catalog Item CRUD + Archival:** Added `GET/PATCH/DELETE /api/rfqs/:rfqId`, `PATCH/DELETE /api/suppliers/:supplierId` (with `isActive`/`archivedAt` archival & reference locks), `PATCH/DELETE /api/items/:itemId` (with `price_history`/`rfq_items` `409` locks and `CATALOG_ITEM_*` audit events) across `pgStore.ts`, `demoWorkspace.ts`, `server.ts`, `RfqEditModal.tsx`, `SuppliersView`, `ItemsView`, and `ConfirmModal.tsx`.
  - **Uncapped Keyset Audit Pagination, Filtering & CSV/JSON Exports:** Added `GET /api/audit-logs` (composite `(createdAt DESC, id DESC)` keyset cursor), `GET /api/audit-logs/export` (`csv`/`json` with formula-injection neutralization via `sanitizeCsvCell`), `ReportsView` pagination/filter/export controls, and additive migration `drizzle/0004_supplier_archival_and_audit_index.sql` + rollback wired into `.github/workflows/ci.yml`.
  - **Public Website CI Coverage:** Added `node --import tsx tests/browserPublicWebsiteE2E.mjs` to the CI `browser-e2e` job alongside `browserE2E.mjs` and `browserAuthInvitationE2E.mjs`.
- **Tasks 027–034 Owned Commercial Website, Pilot Readiness, Acquisition & Deep Audits:** Delivered public commercial site (`/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/security`), `/api/public/config` + `/api/public/contact`, pilot runbooks, marketplace assets, and `d91637b8` baseline parity verification.

## Highest-Priority Next Sequence (Green CI -> Staging Cutover -> First Design Partner)

1. **Authorize Push & Confirm Green GitHub Actions CI (`verify` + `browser-e2e`):**
   - Push Task 035 changes to `main` (only with explicit push authorization) and verify `verify` passes `0000`–`0004` migration apply/rollback/re-apply + all `107` tests (with `0` PG skips) on `postgres:16-alpine`, and `browser-e2e` passes all 3 Playwright Chromium suites.
2. **Provision Staging Backing Services & Validate Live Runtime (`RUN_LIVE_GEMINI_TESTS=true` + `/api/health/ready`):**
   - Provision private S3/R2 bucket (`STORAGE_PROVIDER=s3`, `S3_*`), verified Resend domain (`RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`), distinct `SESSION_SECRET` & `RATE_LIMIT_HMAC_SECRET` (`>= 32` chars each), `APP_URL`, `ALLOWED_ORIGINS`, `ERROR_WEBHOOK_URL`, Firebase Authorized Domains, and IAM Identity Toolkit revocation permissions on `favorable-emblem-zxq1s`.
   - Run `RUN_LIVE_GEMINI_TESTS=true` against staging `GEMINI_API_KEY` to observe real `usageMetadata`, verify `GET /api/health/ready` (`200`), and switch `CSP_MODE=enforce`.
3. **Execute Cloud SQL Backup, Preflight & `0001`–`0004` Migration Window:**
   - Enable daily backups + 7-day PITR, take on-demand Cloud SQL snapshot (`gcloud sql backups create`), run `drizzle/0001_tenant_integrity_preflight.sql`, and apply `0001_tenant_integrity.sql`, `0002_usage_quotas_and_tokens.sql`, `0003_storage_deletion_outbox.sql`, and `0004_supplier_archival_and_audit_index.sql` (`BEGIN;...COMMIT;`).
   - Run `npm run org:bootstrap-owner -- --org-id=org-kalyani-hydraulics --issue-token --email="<founder-email>" --ttl-hours=72` if claiming the migrated organization.
4. **Onboard First 1–3 Design-Partner Manufacturing Pilots (Assisted 14-Day Trial):**
   - Walk pilot Purchase Manager + MD/Approver through 1 live RFQ (3–5 supplier PDF/XLSX quotes), verify Gemini extraction + landed-cost reconciliation, and validate/adjust Starter/Pro/Business pricing and quota hypotheses before enabling self-serve billing.

