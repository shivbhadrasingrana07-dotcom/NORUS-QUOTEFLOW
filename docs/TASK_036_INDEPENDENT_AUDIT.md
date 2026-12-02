# NORUS QUOTEFLOW — Task 036 Independent Technical, Security, Database & Commercial Audit

**Date:** 2026-12-02  
**Audited Commit:** Remote `main` @ `54914d5977aac893d5976b828614e5653bd1898c` (`feat: add usage tracking and audit log export support`, `2026-12-01T19:39:38Z`)  
**Workspace Integrity Check:** `NO_GIT_DIR` in `/app/applet`; exact SHA-1 blob parity verified against GitHub tree **`174 / 174`** (`matched: 174, modified: 0, localOnly: 0, remoteOnly: 0` prior to creating Task 036 reports).  
**CI Run Inspected:** GitHub Actions Workflow `CI Verification`, Run `#32` (`id: 46728843304`, head `54914d59`): `verify` (`success`) and `browser-e2e` (`success`). **Limitation:** Raw job logs (`GET /actions/jobs/{id}/logs`) returned `HTTP 403` unauthenticated, preventing direct inspection of per-subtest PG16 pass/skip counts inside CI `npm test`.

---

## 1. Domain A — Core Product & Pre-PO Procurement Logic Audit

### Verified Implemented & Working in Code
- **Quotation Extraction Review & Deterministic Math Gate (`server/normalization.ts`, `src/components/ExtractionReviewPane.tsx`, `server.ts`):** Buffered header/line edits reset verification cleanly, `verifyQuotation` enforces `max(1.5, 0.5% * expected)` arithmetic integrity (`422` on mismatch), and `assertQuotationMutableTx` locks quotations referenced by `pending` or `approved` awards (`409`).
- **Landed-Cost Normalization, Ranking & Split Awards (`server/normalization.ts`, `src/lib/ranking.ts`, `src/lib/awardValidation.ts`, `src/components/RfqWorkspace.tsx`):** Pro-rata overhead distribution, zero-base FOC equal split, GST/VAT ITC tax unwinding (`taxIncludedInRates`), UOM conversion (`getConvertedQuotedQuantity`), `QUANTITY_EPSILON = 1e-4`, strict L1 package exclusions, Kahan-compensated split totals, non-L1 justification, commercial freight exception sign-off, alternate-spec approval, pending award withdrawal, and rejected award historical snapshots are verified in unit tests and Playwright Demo E2E (`BROWSER_E2E_PASSED`).
- **Exports (`src/lib/exporters.ts`):** Landscape A4 PDF (`jspdf` + `jspdf-autotable`) and 4-sheet ECMA-376 `<f>`-formula `.xlsx` (`write-excel-file`, zero `xlsx` dependency) plus formula-injection-neutralized audit CSV (`buildAuditLogsCsv`) verified directly (`%PDF-` `21,821` B; `PK` `.xlsx` `7,659` B).
- **Task 035 P1 Feature Completions Verified in Code (`src/` & `server/`):**
  - `UsageQuotaPanel.tsx`, `OrganizationView.tsx`, `DashboardView.tsx`, `RfqWorkspace.tsx`, `src/App.tsx`, and `src/lib/apiError.ts` consume `GET /api/organization/usage`, render `>= 80%` warnings and `0` remaining blocks, show UTC reset dates, surface `costVerified: false`, and guard cleanly when `DEMO_MODE=true`.
  - Complete CRUD + archival routes (`GET/PATCH/DELETE /api/rfqs/:rfqId`, `PATCH/DELETE /api/suppliers/:supplierId` with `isActive`/`archivedAt`, `PATCH/DELETE /api/items/:itemId`) are implemented across `pgStore.ts`, `demoWorkspace.ts`, `server.ts`, `RfqEditModal.tsx`, and `SecondaryViews.tsx`.
  - Uncapped UI audit viewing via composite `(createdAt DESC, id DESC)` keyset cursor pagination (`GET /api/audit-logs`, `ReportsView`) and formula-safe export (`GET /api/audit-logs/export`).

### Confirmed Code Defects, Edge Cases & Doc Drift Found in Domain A
1. **Unbounded Memory Accumulation in `exportAuditLogs` (`server/pgStore.ts:5899-5958`, `server/demoWorkspace.ts:2511-2517`, `server.ts:2192-2228`):**
   - `PgDataStore.exportAuditLogs` runs an unbounded `while (true)` loop pushing 500-row batches into `allEntries` in memory, and `server.ts` serializes the entire JSON/CSV string before calling `res.send(...)`.
   - **Doc Contradiction:** `docs/API_DOCUMENTATION.md:130` states `(chunked up to safety cap)`, which does **not** exist in code. High-volume tenant audit trails risk container OOM / request timeouts.
2. **`deleteSupplier` Silently Strips `invitedSupplierIds` Instead of Blocking Active RFQ Invitations (`server/pgStore.ts:2823-2836`, `server/demoWorkspace.ts:2258-2262`):**
   - Both PG and Demo implementations check `quotations`, `award_allocations`, and `price_history`, then **silently mutate** all org RFQs (`invitedSupplierIds.filter(...)`) even on `awarded` or active `collecting` RFQs.
   - **Doc Contradiction:** `docs/API_DOCUMENTATION.md:38,121` explicitly documents `409 Conflict` when referenced by an active RFQ invitation.
3. **Negative Line-Level `normalizedUnitLanded` Edge Case (`server/normalization.ts:194` vs `223`):**
   - Quote-level `totalLandedCost` clamps via `Math.max(0, ...)` (line `223`), **but** line-level `normalizedUnitLanded = round4((lineBase + allocatedOverhead + nonCreditableTax) / effectiveQty)` has no `Math.max(0, ...)` floor when `globalDiscount` exceeds `subtotalBase + freight + p&f + other`.
4. **Static Hardcoded FX Constants (`server/geminiExtractor.ts:28-33`):**
   - Initial cross-currency extractions use static constants (`USD: 1`, `INR: 84.5`, `EUR: 0.92`, `GBP: 0.79`) unless manually overridden in `ExtractionReviewPane`.
5. **Missing Self-Serve Profile Edit, Password Change & Tenant Data Export / Deletion (`server.ts`, `OrganizationView.tsx`):**
   - Authenticated users still lack `PATCH /api/auth/me`, `POST /api/auth/change-password`, and self-serve org data export/deletion endpoints (DPDPA 2023 readiness).

---

## 2. Domain B — Security & Abuse Protection Audit

### Verified Implemented & Working in Code
- **Fail-Closed Production Guards (`server.ts`, `server/security.ts`, `server/rateLimiter.ts`, `server/objectStorage.ts`, `server/emailService.ts`, `server/firebase-admin.ts`, `src/db/index.ts`):** When `NODE_ENV=production`, server startup refuses `DEMO_MODE=true`, missing/short `< 32` char or colliding `SESSION_SECRET` / `RATE_LIMIT_HMAC_SECRET`, placeholder `APP_URL` / `SQL_*` / `RESEND_API_KEY` / `EMAIL_FROM`, non-`s3` `STORAGE_PROVIDER`, or `FIREBASE_CHECK_REVOKED=false`.
- **Auth, Sessions, CSRF & OAuth Pre-Hijack Defense:** Salted `crypto.scrypt` (`N=16384`), timing-safe `X-CSRF-Token`, `HttpOnly` revocable sessions (capped at `10` active/user), atomic single-use email-verification / password-reset / invitation consumption, `requireVerifiedEmail` before extraction or invites (`403`), and `409` OAuth pre-hijack protection on unverified password accounts.
- **Upload & Parser Sandboxing (`server/fileSecurity.ts`, `server/spreadsheetWorker.mjs`):** 25 MB upload limit, magic-byte inspection, macro/ZIP-bomb/XXE blocking, `415` guidance on binary OLE2 `.xls`, and ephemeral spreadsheet worker (`--max-old-space-size=128`, `5000ms` SIGKILL, `env: { NODE_OPTIONS: '' }`).
- **Sinks & Secret Hygiene:** Static search confirmed `0` uses of `dangerouslySetInnerHTML`, `eval`, `new Function`, `window.alert`, or `window.open`; `server/monitoring.ts` redacts keys/secrets/Bearer tokens before logging or webhook dispatch.

### Confirmed Security & Resilience Gaps Found in Domain B
1. **Unthrottled Heavy & Authenticated Routes (`server.ts`):**
   - `POST /api/organizations/switch` (`1697`), `POST /api/invitations/accept` (`1847`), `GET /api/workspace` (`1865`), `GET /api/organization/usage` (`1905`), `GET /api/audit-logs` (`2168`), `GET /api/audit-logs/export` (`2192`), `GET /api/documents/:docId/signed-url` (`2649`), and `GET /api/documents/:docId/content` (`2678`) lack Express/PG rate limiters.
   - Notably, `GET /api/audit-logs/export` and `GET /api/workspace` perform expensive DB reads, and `POST /api/invitations/accept` accepts raw tokens without a route limiter.
2. **Uncaught Outbound Email Dispatch in `resend-verification` & `invitations` (`server.ts:1589-1593, 1801-1815`):**
   - Unlike `/api/auth/register` and `/api/auth/forgot-password`, **neither** `POST /api/auth/resend-verification` **nor** `POST /api/organizations/current/invitations` wraps `emailProvider.send(...)` in `try/catch`.
   - In `POST /api/organizations/current/invitations`, `store.createInvitation(...)` commits the DB row *before* `emailProvider.send(...)`; if Resend returns transient `429`/`5xx`, the API returns HTTP `500` while leaving an orphaned `pending` DB invitation row.
3. **CSP Defaults to `report-only` in Production & Uses `style-src 'unsafe-inline'` (`server.ts:452-457`):**
   - `CSP_MODE` defaults to `'report-only'` unless `CSP_MODE=enforce` is explicitly configured in the environment.
4. **Local Signed Document URL Window (`server/objectStorage.ts`, `server.ts:2678-2696`):**
   - `300s` HMAC-signed URLs remain valid up to 5 minutes even if a user logs out or is removed mid-window (similar to S3 SigV4 TTLs).
5. **Transitive `npm audit` Advisories (`9` Total: `5` High, `4` Moderate, `0` Critical):**
   - Direct execution on `2026-12-02` reported `9` advisories (up from `8` in prior docs due to newly published `websocket-driver <=0.8.0` GHSA-7487-9gcw-9w8w / GHSA-v674-7268-hvqh under `firebase@13.4.0 -> @firebase/database@1.1.6 -> faye-websocket@0.11.4`), plus `@grpc/grpc-js` (`high`, under `@firebase/firestore`) and nested `esbuild` (`moderate`, under `drizzle-kit`). Reachability verification confirms `src/lib/firebase.ts` imports `firebase/app` and `firebase/auth` only (Realtime DB & Firestore unused), and `drizzle-kit` is CLI-only. `xlsx` remains completely uninstalled.

---

## 3. Domain C — Database, Migrations & Operational Readiness Audit

### Verified Schema & Migration Assets
- `src/db/schema.ts` defines all **21 PostgreSQL tables**, including `0004_supplier_archival_and_audit_index.sql` (`suppliers.is_active`, `suppliers.archived_at`, `suppliers_org_active_idx`, `audit_logs_org_created_id_idx`).
- Hierarchical locking (`organizations -> rfqs -> quotations -> awards`), composite tenant FKs (`0001`), atomic monthly quota/reservation locks (`0002`), and `storage_deletion_outbox` durability (`0003`) are cleanly designed in `server/pgStore.ts`.

### Confirmed DB, CI & Infrastructure Gaps
1. **Drizzle `_journal.json` Drift (`drizzle/meta/_journal.json`):** Only `0000_illegal_major_mapleleaf` is registered. Migrations `0001`–`0004` are manual `psql` files, and no unified idempotent `scripts/apply-pg-migrations.ts` runner exists to guarantee identical execution between CI and Cloud SQL deploy.
2. **Application-Only Audit Immutability (`audit_logs`):** No PostgreSQL `BEFORE UPDATE OR DELETE` trigger prevents direct SQL modification of `audit_logs` (deferred in Task 035 to keep `ON DELETE CASCADE` teardown simple, leaving DB-level immutability uninforced).
3. **CI Browser E2E Coverage & History:** `.github/workflows/ci.yml` executes `browserE2E.mjs` (`DEMO_MODE=true`), `browserAuthInvitationE2E.mjs` (Express in-memory auth stub), and `browserPublicWebsiteE2E.mjs` (static `dist/` + `/api/public/*`), **but has zero real-PostgreSQL + `NODE_ENV=production` + `CSP_MODE=enforce` Playwright smoke test**. Only `1` CI run (`#32`) has executed after Task 035's two-phase `scripts/run-tests.mjs` fix, and raw CI logs are `HTTP 403` unauthenticated.
4. **Live Infrastructure & Backups Untested / Unprovisioned (`docs/STAGING_READINESS_CHECKLIST.md`, `BACKUP_AND_RECOVERY_RUNBOOK.md`):**
   - Managed Cloud SQL (`0001`–`0004` + `org-kalyani-hydraulics` `org:bootstrap-owner` + daily backups + `7`-day PITR + staging clone restore drill) has **never been executed**.
   - Production domain/TLS (`APP_URL`), private S3/R2 bucket (`STORAGE_PROVIDER=s3`), Resend DNS (`SPF`/`DKIM`/`DMARC`) + `CONTACT_NOTIFICATION_EMAIL`, Firebase Authorized Domains + Identity Toolkit IAM permissions, `CSP_MODE=enforce`, `ERROR_WEBHOOK_URL` alerts, and Cloud Scheduler `ops:maintenance` cron are **not provisioned/verified live**.
   - Vite bundle emits a `1,489.89 kB` main JS chunk warning (`dist/assets/index-CCcgIoWj.js`) and `vite.config.ts:22` still uses `__dirname`.

---

## 4. Domain D — Commercial, AI Unit Economics & Legal Governance Audit

1. **AI Model & Unit Economics Unverified (`tokenCostVerified: false`):** `GEMINI_EXTRACTION_MODEL = 'gemini-4-hydrogen'` (`server/geminiExtractor.ts:26`) has zero observed live runs (`tests/extractionValidation.test.ts:286` skipped both locally and in CI). Per-quote token COGS, thinking-token billing behavior, and failure/retry overhead remain **hypothetical** (`docs/UNIT_ECONOMICS_VALIDATION.md`).
2. **Minor-Age Legal Capacity & `REVIEW DRAFT` Policies (`docs/TRUST_AND_LEGAL_REVIEW.md`, `PublicTrustLegalPages.tsx`):** Under `Indian Contract Act, 1872 s.11` and `DPDPA 2023`, an adult (`18+`) owner or guardian-managed legal entity, bank account, CA GST/LUT sign-off, and counsel approval are mandatory before customer contracts or MoR onboarding. All `4` legal routes currently render `REVIEW DRAFT — NOT FINAL LEGAL ADVICE` banners and bracketed entity/email placeholders.
3. **Zero Live Billing & Unenforced Tier Seat Caps (`PublicPricingPage.tsx` vs `server/usagePolicy.ts`):** `0` checkout, subscription, invoice, or MoR webhook endpoints exist, and `/pricing` seat targets (`3`/`10`/`25` users) and org counts are unenforced in code.
4. **Zero Commercial Customers / Marketplace Readiness (`docs/MARKETPLACE_READINESS_MATRIX.md`, `ENTERPRISE_MARKETPLACE_READINESS.md`):** `0` pilot deployments, `0` verified reviews (`G2`/`Capterra`), `0` AWS Marketplace fulfillment hooks (`ResolveCustomer`/`GetEntitlement`/SNS), and no isolated live public `DEMO_MODE` host or recorded YouTube walkthrough yet.
