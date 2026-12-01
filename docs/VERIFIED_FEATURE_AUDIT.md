# NORUS QUOTEFLOW — Verified Feature Audit (Domain A)

**Audit Task:** Task 033 (Read-Only Engineering & Product Gap Audit)  
**Date:** 2026-12-01  
**Classification Legend:**  
- `VERIFIED`: Behavior inspected directly in current source code and/or passing unit/route tests observed in Task 033.  
- `PARTIALLY VERIFIED`: Core implementation exists, but has material functional gaps, missing UI wiring, missing edge cases, or relies on unexecuted live/PG16 tests.  
- `NOT IMPLEMENTED`: Advertised, expected for SaaS production, or documented as missing; not built in code.  
- `BLOCKED`: Implemented in code, but cannot execute in current environment due to external credentials/infrastructure.  
- `NOT APPLICABLE`: Deliberately excluded from v1 scope with explicit enforcement.

---

## 1. Domain Summary Table

| # | Workflow / Area | Status | Code Evidence | Observed Gaps |
|---|---|---|---|---|
| A1 | Authentication, Sessions, Password Reset & Invitations | `PARTIALLY VERIFIED` | `server.ts`, `src/components/AuthView.tsx`, `src/components/OrganizationView.tsx`, `server/ownerBootstrap.ts` | Self-serve profile/name edit and authenticated `change-password` endpoint missing; `resend-verification` & invitation email dispatch lack isolated `try/catch`/rollback; PG16 auth token/bootstrap integration tests skipped locally (`17` PG skips). |
| A2 | Multi-Organization Switching & RBAC Enforcement | `VERIFIED` *(App Logic)* / `PARTIALLY VERIFIED` *(PG16)* | `server/rbac.ts`, `server.ts:787-810`, `src/components/Sidebar.tsx`, `src/components/OrganizationView.tsx` | Five roles (`owner`, `admin`, `buyer`, `approver`, `viewer`) enforced on mutations; last-owner guard implemented. `POST /api/organizations/switch` lacks dedicated rate limiter; multi-tenant PG16 tests skipped without disposable DB. |
| A3 | Supplier Master & Catalog Item Master CRUD | `PARTIALLY VERIFIED` | `server.ts:1750-1830`, `src/components/SecondaryViews.tsx`, `server/pgStore.ts` | Create (`POST /api/suppliers`, `POST /api/items`) and list exist, **but NO `PATCH` or `DELETE`/archive endpoints or UI exist** for suppliers or catalog items. |
| A4 | RFQ Creation, Editing, Closing & BOM Management | `PARTIALLY VERIFIED` | `server.ts:1831-1895`, `src/components/RfqCreateModal.tsx`, `src/components/DashboardView.tsx`, `src/components/RfqWorkspace.tsx` | RFQ create (`POST /api/rfqs`) works with BOM line builder and supplier invitations, **but NO `PATCH` or `DELETE` endpoints/UI exist** to edit BOM quantities/deadlines/invited suppliers or manually close/cancel an RFQ. |
| A5 | Multi-Format Quotation Ingestion (PDF, Image, XLSX/CSV/TSV, Email) | `PARTIALLY VERIFIED` | `server.ts:1897-2200`, `server/geminiExtractor.ts`, `server/spreadsheetWorker.mjs`, `src/components/RfqWorkspace.tsx` | Upload magic-byte verification, OOXML bomb/XXE/macro defenses, `128 MB / 5s` isolated spreadsheet subprocess, `415` legacy `.xls` rejection, idempotency keys, and quota reservation work. Live Gemini extraction (`GEMINI_EXTRACTION_MODEL = 'gemini-4-hydrogen'`) was **NOT executed** (`RUN_LIVE_GEMINI_TESTS` skipped). |
| A6 | Extraction Review, Buffered Edits & Deterministic Math Gate | `VERIFIED` | `src/components/ExtractionReviewPane.tsx`, `server/normalization.ts`, `server.ts:2201-2320` | Buffered header & line editors prevent focus/clobber loss; edits reset `isVerified = false`; deterministic `max(1.5, 0.5%)` math gate blocks verification; post-approval/pending-award edits locked via `assertQuotationMutableTx`. |
| A7 | Landed-Cost Normalization, UOM, ITC, Freight & Ranking | `VERIFIED` | `server/normalization.ts`, `src/lib/ranking.ts`, `tests/normalization.test.ts` | Pro-rata overhead allocation, 0-base FOC equal split, GST/VAT ITC unwinding (`taxIncludedInRates`), UOM conversion (`getConvertedQuotedQuantity`), qty sufficiency tolerance, and L1 exclusion rules verified by unit tests. |
| A8 | Comparison Matrix, Split Awards, Approval & Price Memory | `VERIFIED` | `src/components/ComparisonMatrixPane.tsx`, `src/components/RfqWorkspace.tsx:960-1255`, `src/lib/awardValidation.ts`, `server.ts:2321-2440` | Single-vendor & Kahan-verified split-vendor allocations, non-L1 justification gate, alternate-spec acceptance, missing-freight commercial exception acknowledgment, `withdraw`, `decide` (`approved`/`rejected` preserving history), and `price_history` update on approval verified. |
| A9 | Comparative Statement PDF & Excel Exports | `VERIFIED` | `src/lib/exporters.ts`, `src/components/RfqWorkspace.tsx:1254-1297`, `tests/exporters.test.ts` | Landscape A4 PDF (`jspdf` + `jspdf-autotable`) and 4-sheet ECMA-376 `<f>`-formula Excel (`write-excel-file`, zero `xlsx` dependency) verified offline. |
| A10 | Audit Trail, Price Memory, Empty/Error States & Pagination | `PARTIALLY VERIFIED` | `src/components/SecondaryViews.tsx`, `server/pgStore.ts:1628-1926` | Audit Trail & Price Memory views render cleanly with client search; **however `loadTenantWorkspace` loads the entire org workspace unpaginated and caps `audit_logs` at `.limit(300)`** with no `/api/audit-logs` pagination or CSV/JSON audit export. |
| A11 | Plan & Extraction/Storage Quota Visibility UI | `NOT IMPLEMENTED` *(UI)* / `VERIFIED` *(Backend)* | `server.ts:1732-1748`, `server/pgStore.ts:3097`, `src/components/OrganizationView.tsx` | `GET /api/organization/usage` is implemented on backend, **but zero client files call `/api/organization/usage`**. Users hit unexpected `429` limits without any in-app usage meter. |
| A12 | Multi-Currency & Live FX Management | `PARTIALLY VERIFIED` | `server/geminiExtractor.ts:28-43`, `src/components/ExtractionReviewPane.tsx` | Per-quote manual `exchangeRateToRfq` override works, **but initial rates rely on static hardcoded constants (`INR: 84.5`, `EUR: 0.92`, `GBP: 0.79`)** with no org FX table or live/dated FX feed. |
| A13 | Commercial Website & Legal Pages | `PARTIALLY VERIFIED` | `src/components/public/*`, `server.ts:431-530` | `/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, and 4 legal routes render and route cleanly. Legal pages carry **`REVIEW DRAFT`** banners; `/pricing` advertises seat limits not enforced in code; `browserPublicWebsiteE2E.mjs` is not in CI. |

---

## 2. Detailed Feature-by-Feature Findings

### A1–A2. Authentication, Multi-Tenancy, RBAC & Account Lifecycle
- **Verified Implemented:**
  - Dual password (`scryptSync` + per-user salt) and Google Sign-In (`firebase-admin` `verifyIdToken(..., checkRevoked)`), with explicit `AUD-P1-01` protection returning `409 Conflict` when Google login targets an unlinked password account with unverified email (`server.ts:680-760`).
  - Email verification (`POST /api/auth/verify-email`, `POST /api/auth/resend-verification`), password reset (`POST /api/auth/forgot-password`, `POST /api/auth/reset-password`), atomic token consumption + revocation of active sessions on password reset (`server/pgStore.ts`).
  - Five-role RBAC matrix (`owner`, `admin`, `buyer`, `approver`, `viewer`) in `server/rbac.ts`, organization creation (`POST /api/organizations`), org switching (`POST /api/organizations/switch`), member role updates, removal, and one-time owner bootstrap CLI (`scripts/bootstrap-org-owner.ts`, `server/ownerBootstrap.ts`).
- **Verified Gaps:**
  - **Missing Self-Serve Profile & Password Change (`P2`):** `src/components/OrganizationView.tsx` and `server.ts` provide forgot/reset-password by email token, **but no authenticated `POST /api/auth/change-password` or `PATCH /api/auth/me` (name/job title update)** exists.
  - **Missing Self-Serve Account Deletion / Data Export (`P2`):** No UI or API exists for a user/organization owner to export all tenant records or trigger tenant/account deletion (DPDPA 2023 readiness gap).
  - **Missing Rate Limiter on `POST /api/organizations/switch` (`P2`):** Authenticated org switch (`server.ts:787`) does not invoke `PostgresRateLimitStore`.
  - **No Live PG Verification Locally:** `17` database-backed auth/tenancy/bootstrap tests skipped locally without disposable `TEST_SQL_*` (`tests/authAndMultiTenancy.test.ts`, `tests/authSecurityTask021.test.ts`, `tests/authSecurityTask023.test.ts`).

### A3–A4. Master Data & RFQ Lifecycle Gaps (Incomplete CRUD)
- **Verified Implemented:**
  - Suppliers (`SecondaryViews.tsx`, `server.ts:1750-1788`): Create supplier (`name`, `code`, `email`, `phone`, `gstin`, `paymentTerms`, `city`) + client-side search.
  - Catalog Items (`SecondaryViews.tsx`, `server.ts:1789-1829`): Create item (`skuCode`, `description`, `uom`, `hsnSac`, `category`, `baselineRate`).
  - RFQs (`RfqCreateModal.tsx`, `server.ts:1831-1895`): Create RFQ with auto/manual RFQ number, currency (`INR`, `USD`, `GBP`, `EUR`), deadline, multi-line BOM, and invited suppliers; `DashboardView.tsx` displays status counts (`open`, `comparing`, `awarded`, `closed`) and status filter tabs.
- **Verified Gaps:**
  - **No Edit or Archive/Delete for Suppliers (`P2`):** Once a supplier is created, users cannot edit GSTIN, email, phone, payment terms, or deactivate/delete unused suppliers (`PATCH/DELETE /api/suppliers/:id` absent).
  - **No Edit or Archive/Delete for Catalog Items (`P2`):** Once created, SKU, UOM, HSN/SAC, and baseline reference cost cannot be updated (`PATCH/DELETE /api/items/:id` absent).
  - **No Edit, Close, Cancel, or Delete for RFQs (`P1`):** Users cannot add/remove BOM lines after RFQ creation, extend response deadlines, invite additional suppliers mid-RFQ, or manually transition an RFQ to `closed` (`PATCH/DELETE /api/rfqs/:id` absent). Only `awarded` transitions occur automatically upon award approval.

### A5–A8. Extraction, Review, Comparison & Award Integrity
- **Verified Implemented & Strong:**
  - **Ingestion Security (`server.ts:1897-2200`, `server/geminiExtractor.ts`, `server/spreadsheetWorker.mjs`):** Validates MIME + magic bytes, blocks binary OLE2 `.xls` with `415` CSV/XLSX conversion guidance, runs spreadsheet parsing inside an isolated Node child process (`env: { NODE_OPTIONS: '' }`, `--max-old-space-size=128`, `5s` timeout), checks OOXML ZIP bomb ratio, LFH/CD parity, encrypted ZIP entries, path traversal, XXE, and macros.
  - **Quota & Idempotency (`server.ts:1897-2150`, `server/usagePolicy.ts`):** Acquires transactional monthly quota + storage reservation with `Idempotency-Key` support, preserves exact error status and releases reservations on extraction/storage/DB failure (`tests/usageQuotas.test.ts`).
  - **Review & Math Integrity (`ExtractionReviewPane.tsx`, `server/normalization.ts`):** Displays PDF/image previews or parsed spreadsheet `sheetPreview` grids + source snippets alongside editable header/line drafts; editing resets `isVerified`; blocks verification whenever `|expectedLineTotal - lineTotalQuoted| > max(1.5, 0.5% * expected)`; blocks quotation edits/deletions when linked to pending or approved awards (`assertQuotationMutableTx`).
  - **Comparison & Split Awards (`ComparisonMatrixPane.tsx`, `RfqWorkspace.tsx`, `src/lib/ranking.ts`, `src/lib/awardValidation.ts`):** Computes normalized net landed vs gross payable totals, excludes unverified/incomplete/short-qty quotes from L1 package rank, supports item-level split-award allocation with Kahan exact quantity validation, enforces non-L1 justification, commercial freight exception acknowledgment, alternate-spec sign-off, pending withdrawal, and historical rejection snapshots.
- **Verified Gaps:**
  - **Live Gemini Model Verification Untested (`P0` Infra/Creds):** `GEMINI_EXTRACTION_MODEL` is set to `'gemini-4-hydrogen'` (`server/geminiExtractor.ts:26`). `tests/extractionValidation.test.ts:283` skips live extraction without `RUN_LIVE_GEMINI_TESTS=true` + valid `GEMINI_API_KEY`. Real PDF/image/spreadsheet accuracy, `usageMetadata` presence, and per-quote token cost remain `NOT VERIFIED` live.
  - **Static FX Estimates (`P2`):** `REFERENCE_USD_RATES` (`USD:1, INR:84.5, EUR:0.92, GBP:0.79`) in `server/geminiExtractor.ts:28-33` are hardcoded constants. Cross-currency quotes default to stale reference rates unless manually edited per quote.
  - **Unbounded Workspace Payload & Audit Cap (`P1`):** `loadTenantWorkspace` (`server/pgStore.ts:1628-1926`) loads every RFQ, item, quote, line, supplier, award, and price history row for the tenant in one `/api/workspace` call and truncates `audit_logs` to the newest `300` rows. There is no server-side pagination, filtering, or audit CSV/JSON export endpoint.

### A11. Missing Usage / Quota Visibility UI
- **Backend (`VERIFIED`):** `GET /api/organization/usage` (`server.ts:1732`, `server/pgStore.ts:3097`) returns `planTier`, `monthlyExtractionLimit`, `committedCount`, `activeReservedCount`, `remainingExtractions`, `storageUsedBytes`, `storageLimitBytes`, and `tokenUsage`.
- **Frontend (`NOT IMPLEMENTED`):** A codebase search across `src/` shows **zero callers** for `/api/organization/usage`. Neither `OrganizationView.tsx` nor `Sidebar.tsx` renders extraction quota remaining, storage utilization, or monthly usage warnings before a `429 Quota Exceeded` error occurs.

### A13. Public Commercial Website
- **Verified Implemented:** `src/components/public/` renders `/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/security`, plus `POST /api/public/contact` (`server.ts:535-620`).
- **Verified Gaps:**
  - `/privacy`, `/terms`, `/refund-policy`, and `/security` contain explicit **`REVIEW DRAFT — NOT FINAL LEGAL ADVICE`** banners and bracketed entity/address/Grievance Officer placeholders (`PublicTrustLegalPages.tsx`).
  - `/pricing` advertises seat caps (`3`, `10`, `25` users) and `[UNVALIDATED]` INR tiers (`₹2,999`, `₹7,999`, `₹18,999`) while backend `server/usagePolicy.ts` enforces zero seat caps (`OrganizationView` allows unlimited members/invitations).
  - `/demo` points visitors to `/contact` or preview sign-in rather than a dedicated hosted, isolated public `DEMO_MODE` sandbox URL (because `DEMO_MODE=true` is correctly blocked in `NODE_ENV=production`).
