# NORUS QUOTEFLOW — Recommended Next Task (`TASK 034`)

**Prepared By:** Task 033 Principal Architecture & Readiness Audit  
**Date:** 2026-12-01  
**Target Milestone:** **Task 034 — Pre-Pilot Application Completeness, Security Hardening & CI Parity** *(App-Code Stream)*, immediately paired with **Operator Staging Cutover & PG16/Live-Gemini Verification** *(Infra Stream)*

---

## 1. Why This Must Be Next (Instead of Marketing or Billing)

Launching marketplace submissions or billing before closing `P1` product/operational usability gaps and verifying PostgreSQL 16 + live Gemini extraction would expose early manufacturing buyers to avoidable friction:
1. Users currently have **zero visibility into monthly extraction or storage quotas** in the UI (`GET /api/organization/usage` is orphaned on the backend).
2. Buyers **cannot edit, close, or archive RFQs, suppliers, or catalog items** after creation (`POST`-only CRUD).
3. Audit logs are hard-truncated at `300` rows in `loadTenantWorkspace` with no server-side pagination or export, and no PostgreSQL immutability trigger.
4. `tests/browserPublicWebsiteE2E.mjs` is missing from CI, `_journal.json` diverges from SQL migrations `0001`–`0003`, and `18` tests (`17` PG16 + `1` live Gemini) remain unexecuted locally.

---

## 2. Exact Scope for Task 034 (Repo Engineering — Zero External Infra Required)

1. **In-App Quota & Usage Meter UI (`CHK-06`):**
   - Fetch `GET /api/organization/usage` in authenticated workspace/organization settings (`OrganizationView.tsx` + lightweight indicator/warning banner in `RfqWorkspace.tsx` / `Sidebar.tsx`).
   - Display current plan tier, monthly extractions (`committed + activeReserved / limit`), remaining count, and storage utilization bar; warn cleanly at `>= 80%` and handle `429` gracefully.
2. **Complete Master Data & RFQ Lifecycle CRUD (`CHK-05`):**
   - Implement `PATCH /api/suppliers/:id` and `DELETE /api/suppliers/:id` (soft-archive/block delete if referenced by active quotes/awards).
   - Implement `PATCH /api/items/:id` and `DELETE /api/items/:id`.
   - Implement `PATCH /api/rfqs/:id` (edit title, deadline, invited suppliers, and BOM lines while editable / close or reopen RFQ status) + audit log entries + role checks (`buyer` / `admin` / `owner`).
3. **Paginated Audit Log Endpoint & Export (`CHK-07`):**
   - Add `GET /api/audit-logs?limit=&cursor=&entityType=&q=` and `GET /api/audit-logs/export` (CSV/JSON) so procurement audits are not silently capped at `300` rows.
   - Add pagination/search params or lazy detail loading considerations for large RFQ histories.
4. **Security & Migration Hardening (`CHK-10`, `CHK-11`):**
   - Apply `PostgresRateLimitStore` rate limits to `POST /api/organizations/switch`, `GET /api/workspace`, `GET /api/organization/usage`, and `GET /api/documents/:docId/signed-url`.
   - Wrap `POST /api/auth/resend-verification` and `POST /api/organizations/current/invitations` email sending in explicit `try/catch` (returning actionable error/warning instead of unhandled `500`, and cleaning up or flagging unsent invitations cleanly).
   - Add migration `0004_audit_immutability_and_indexes.sql` (+ rollback) adding a PostgreSQL `BEFORE UPDATE OR DELETE` immutability trigger on `audit_logs`, plus an idempotent `scripts/apply-pg-migrations.ts` runner used identically in CI and Cloud SQL.
5. **CI Verification Completeness (`CHK-12`):**
   - Wire `node tests/browserPublicWebsiteE2E.mjs` into `.github/workflows/ci.yml`.
   - Add a real `postgres:16-alpine` + `NODE_ENV=production` (`CSP_MODE=enforce` test env) browser smoke job verifying signup/login/org-switch/RFQ-create/upload/audit end-to-end against real PostgreSQL.

---

## 3. Concurrent Operator Prerequisites (Required Outside AI Studio Code Sandbox)

While Task 034 closes every remaining repo code gap, the operator must execute the Staging & Verification Gate before onboarding any external customer:
1. Authorize pushing local commits to GitHub and verify green CI (`verify` + `browser-e2e` on `postgres:16-alpine` -> eliminates all `17` PG16 skips).
2. Provision staging/production custom domain + TLS (`APP_URL`), private S3/R2 bucket, Resend DNS (`EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`), Firebase Authorized Domains, Cloud SQL `0001`–`0004` + `org:bootstrap-owner` + `7`-day PITR restore drill, and `ERROR_WEBHOOK_URL` + Cloud Scheduler (`ops:maintenance`).
3. Execute `RUN_LIVE_GEMINI_TESTS=true` with a valid `GEMINI_API_KEY` against sample manufacturing PDF/image/XLSX quotes and update `docs/UNIT_ECONOMICS_VALIDATION.md` (`tokenCostVerified: true`).
4. Complete adult (`18+`) business owner / corporate entity legal governance and replace `REVIEW DRAFT` banners on `/privacy`, `/terms`, `/refund-policy`, and `/security`.

---

## 4. Explicitly Out of Scope for Task 034

- Activating live payments, MoR billing checkout, or public directory submissions (`G2`, `Product Hunt`, `AWS Marketplace`).
- Unsolicited customer email campaigns or publishing unverified marketing claims.

---

## 5. Measurable Acceptance Criteria

- `npm run lint` (`tsc --noEmit`) exits `0`.
- `npm run build` (`vite build`) exits `0`.
- All new unit/API/PG tests for Usage UI API contract, RFQ/Supplier/Item `PATCH`/`DELETE`, paginated `/api/audit-logs`, `audit_logs` immutability trigger, and rate limits pass.
- `.github/workflows/ci.yml` executes `browserE2E.mjs`, `browserAuthInvitationE2E.mjs`, `browserPublicWebsiteE2E.mjs`, migration `0004` + rollback, and real-PG browser smoke checks cleanly.
- No hardcoded secrets, no `REVIEW DRAFT` falsification, and zero unverified claims.
