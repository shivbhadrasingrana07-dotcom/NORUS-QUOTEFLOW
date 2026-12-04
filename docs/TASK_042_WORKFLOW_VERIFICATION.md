# NORUS QUOTEFLOW — TASK 042: Functional & Procurement Workflow Verification Report

**Audit Date:** 2026-12-04  
**Scope:** End-to-end verification of authentication, multi-tenant isolation, RBAC, master data CRUD, extraction/math gates, landed-cost normalization, award governance, exports, audit logs, and usage quotas.

---

## 1. Authentication, Session & Invitation Lifecycle

| Workflow | Code Locations Verified | Enforcement & Behavioral Status |
| :--- | :--- | :--- |
| **Email/Password Registration & Login** | `server.ts`, `server/pgStore.ts`, `src/components/AuthView.tsx` | **PASS** — Passwords hashed with Node `crypto.scrypt` + random salt and verified with `crypto.timingSafeEqual`. Weak passwords rejected (`>=8` chars, letter + number). Login failures return uniform messages to limit account enumeration. |
| **Google Sign-In (Firebase ID Token)** | `server/firebase-admin.ts`, `server.ts`, `src/lib/firebase.ts` | **PASS (Code)** — Production enforces `checkRevoked = true`. Existing password accounts block silent takeover when unverified or email-unverified (`409` pre-hijack protection tested in `tests/task025PrePilotBlockers.test.ts`). Requires live Firebase Console Authorized Domains + IAM role in staging. |
| **Session Cookies & CSRF** | `server.ts`, `src/App.tsx` | **PASS** — `HttpOnly`, `Secure` (on HTTPS/production), configurable `SameSite` session cookie (`nf_session` SHA-256 hashed in `user_sessions`) paired with `X-CSRF-Token` double-submit validation using `crypto.timingSafeEqual`. |
| **Email Verification & Password Reset** | `server/pgStore.ts`, `server/emailService.ts` | **PASS** — Single-use atomic token consumption prevents concurrent redemption races; password reset revokes active user sessions cleanly. Failed initial registration email leaves account intact and prompts `Resend Verification Email`. |
| **Organization Invitations** | `server/pgStore.ts`, `src/components/OrganizationView.tsx`, `src/lib/authInvitationUi.ts` | **PASS** — Email-bound invitation tokens (raw token never echoed in error UI), explicit `sending -> pending | delivery_failed -> accepted` state tracking with owner/admin retry action, atomic concurrent accept lock, and retry/fallback UI verified in Playwright `browserAuthInvitationE2E.mjs`. |

---

## 2. Multi-Tenancy & Role-Based Access Control (RBAC)

- **Tenant Boundary Enforcement:** Every procurement table (`suppliers`, `catalog_items`, `rfqs`, `rfq_items`, `quotations`, `quotation_lines`, `stored_documents`, `award_decisions`, `audit_logs`, `organization_usage`) is scoped by `organization_id` with composite foreign keys enforced in migration `0001_tenant_integrity.sql`. Cross-tenant `GET /api/documents/:id` and mutation IDs fail closed with `404`/`403`.
- **RBAC Matrix (`server/rbac.ts`):**
  - `viewer`: read-only workspace, matrix, and audit log viewing.
  - `buyer`: create/edit RFQs, manage suppliers/catalog, upload & edit quotations, verify quotes, recommend awards (`award:recommend`), withdraw pending recommendations.
  - `approver`: approve or reject (`return for revision`) pending award recommendations (`award:decide`).
  - `admin` & `owner`: full operational permissions plus organization settings, quota inspection, invitations, and member role changes (with transactional last-owner guard preventing an organization from ever becoming ownerless).
- **Email Verification Gate:** Mutating procurement/extraction/invite routes fail with HTTP `403` (`EMAIL_VERIFICATION_REQUIRED`) until `emailVerified === true` (with explicit banner & one-click resend in UI).

---

## 3. Core Procurement & Commercial Normalization Workflows

| Workflow Stage | Verified Implementation | Deterministic Rules & Edge Cases |
| :--- | :--- | :--- |
| **Suppliers & Catalog CRUD + Archival** | `server.ts`, `server/pgStore.ts`, `src/components/SecondaryViews.tsx` | Duplicate active GSTIN/Tax ID rejected (`409`); suppliers referenced by RFQs/quotations/awards block hard delete (`409`) and support clean archive/reactivate (`isActive`) added in migration `0004`; price memory updates on award approval. |
| **RFQ Creation & Editing** | `RfqCreateModal.tsx`, `RfqEditModal.tsx`, `server.ts` | Supports BOM manual lines and tab/CSV paste import; BOM line edits and currency changes lock automatically (`409`) once supplier quotations exist; full RFQ lock while award pending/approved (`closed` status transition preserved). |
| **Document Upload & Extraction** | `server/fileSecurity.ts`, `server/geminiExtractor.ts`, `server/spreadsheetWorker.mjs` | Enforces 25 MB limit, verifies true file magic bytes (`.pdf`, `.png`, `.jpg`, `.webp`, `.xlsx`, `.xls`, `.csv`), limits ZIP entries/sizes, isolates XLSX/CSV parsing inside a memory/timeout-capped subprocess, stores private binary in S3/R2 (or local in dev), and cleans up both storage object and reserved quota on extraction failure. |
| **Arithmetic Verification Gate** | `server/normalization.ts`, `ExtractionReviewPane.tsx` | Flags `Qty * UnitRate != LineTotal` mismatches and blocks `Mark Quote Verified` until buyer resolves or accepts computed math (`Accept <total>`), also verified in `tests/browserE2E.mjs` and `tests/procurement.test.ts`. |
| **Landed-Cost Calculation & Ranking** | `server/normalization.ts`, `src/lib/ranking.ts`, `ComparisonMatrixPane.tsx` | Computes Net Ex-Tax vs Net Landed Cost (`Base - Validated Discount + Packaging + Freight + Insurance + Non-Creditable Tax`), converts cross-currency quotes using explicit quote FX rate, rejects negative landed totals/excessive discounts (`400`), flags unquoted items (`PARTIAL` / `INVALID`), omitted freight (`FREIGHT TO-PAY`), and unreviewed alternate specs (`ALT SPEC UNREVIEWED`). |
| **Award Recommendation, Approval & Immutability** | `server/pgStore.ts`, `server.ts`, `src/lib/awardValidation.ts` | Serializes concurrent award submissions against quotation edits via DB locks; enforces mandatory justification for non-L1 awards; locks referenced quotations from edits (`409`) while award is `pending` or `approved`; preserves rejected awards as historical snapshots (`REJECTED — HISTORICAL SNAPSHOT`); updates catalog `lastAwardedPrice` only on `approved`. |
| **Comparative Statement Exports** | `src/lib/exporters.ts`, `RfqWorkspace.tsx` | Landscape A4 PDF (`%PDF-`, `21,821` B measured in E2E) and multi-sheet Excel `.xlsx` with live formulas (`PK` ZIP, `7,666` B measured in E2E) downloaded directly in Chromium with zero console errors. |
| **Audit Trail & Usage Quotas** | `server.ts`, `server/pgStore.ts`, `server/usagePolicy.ts`, `UsageQuotaPanel.tsx`, `SecondaryViews.tsx` | Keyset cursor-paginated `GET /api/audit-logs` (`>320` events verified in CI PG16 tests), bounded-memory streaming `CSV`/`JSON` export, transactional atomic extraction/token/storage quota reservations, and live UI quota bars/warnings (`UsageQuotaPanel.tsx` + `DashboardView.tsx` 80%/100% banner). |

---

## 4. Workflow Verification Summary

- **Automated Verification Coverage:** `121/121` runnable unit/API/workflow/security tests passed locally (`21` PG16/live-Gemini tests verified separately in CI Run `#38` or explicitly unrun locally), plus all three Playwright Chromium E2E suites (`browserE2E.mjs`, `browserAuthInvitationE2E.mjs`, `browserPublicWebsiteE2E.mjs`) passing cleanly against compiled production/dev artifacts.
- **Confirmed Workflow Caveat:** Live multimodal Gemini accuracy and latency against noisy supplier scans could not be benchmarked in this environment (`GEMINI_API_KEY` unset; `costVerified: false`).
