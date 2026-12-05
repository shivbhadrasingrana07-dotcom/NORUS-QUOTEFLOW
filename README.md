# NORUS QUOTEFLOW

**Supplier Quotation Intelligence & Pre-PO Procurement Decision Software for Manufacturing Teams.**

NORUS QUOTEFLOW helps small and medium manufacturing companies turn inconsistent supplier quotations—PDFs, Excel workbooks, CSVs, scanned images, and pasted email or WhatsApp text—into arithmetic-checked, landed-cost-normalized Comparative Statements and audit-logged award approvals inside strictly isolated organization workspaces.

> **IMPORTANT DEMO-DATA WARNING (`DEMO_MODE`):**  
> In local development/test (`NODE_ENV !== "production"`), leaving `DEMO_MODE` unset or `true` activates an **isolated in-memory synthetic demo workspace** (`Meridian Industrial Demo Works (Sample)`) populated exclusively with **fictional sample RFQs, fictional suppliers, and offline synthetic extraction** (`DEMO-RFQ-2026-101` and `DEMO-RFQ-2026-100`). Do **not** upload confidential production quotes into demo mode.  
> In **production (`NODE_ENV === "production"`)**, `DEMO_MODE` is strictly **OFF (`false`)** and the server **fails closed on startup** if `DEMO_MODE=true` is configured, enforcing full authentication and tenant-isolated PostgreSQL persistence.

> **Workspace Boundary:** NORUS QUOTEFLOW is completely independent of any other NORUS product and shares no runtime state or databases with external systems.

---

## Problem & Solution

### The Pre-PO Bottleneck in Manufacturing
Discrete manufacturing purchasing teams (`25–250` employees) rarely struggle to type a Purchase Order into Tally, Zoho Books, or an ERP. They lose hours **before** the PO—reconciling 3 to 5 competing supplier quotes per RFQ that arrive in incompatible formats:

- **Mixed Formats & Zero Portal Compliance:** Suppliers reply via PDF letterheads, multi-tab `.xlsx` sheets, WhatsApp photos, or inline email text.
- **Hidden Commercial Differences:** One vendor quotes `Pack of 20`, another quotes per piece; one quotes `18% GST Included`, another quotes `GST Extra + Freight To-Pay`; a third quotes an alternate material grade or `REGRET / NOT QUOTED` on one line.
- **Manual Spreadsheet Fragility:** Re-keying quotes into manual Excel Comparative Statements causes formula breaks, misses vendor arithmetic errors, leaves weak Non-L1 justifications, and loses historical item price memory when buyers change.

### How NORUS QUOTEFLOW Solves It
1. **Zero-Portal Supplier Collection:** Buyers generate copy-ready RFQ email/WhatsApp invites and ingest replies across PDF, `.xlsx`/CSV, images, or pasted text—no supplier login required.
2. **AI-Assisted Extraction + Mandatory Human Verification:** Authenticated workspaces extract header charges and line items via server-side `@google/genai` (`gemini-4-hydrogen`), displaying extracted values side-by-side against private signed document previews or exact Excel cell coordinates (`Demo_Offer!E4:F4`).
3. **Deterministic Arithmetic Verification Gate:** The backend recomputes `Qty × Rate - Discount` (pre-tax and post-tax) within `max(1.5, 0.5%)` tolerance and **blocks verification (`422`)** until every line discrepancy is reconciled and freight/commercial terms are explicitly confirmed.
4. **Landed-Cost & Tax Normalization:** Converts vendor pack units to BOM units, unwinds tax-inclusive unit rates, separates recoverable ITC/VAT from non-recoverable tax (`INDIA_GST`, `UK_VAT`, `US_TAX`, `NONE`), allocates freight/P&F/discounts proportionally, and applies editable FX rates.
5. **Controlled Approvals & Audit-Ready Exports:** Excludes incomplete or unverified quotes from `L1` package ranking, supports per-line split-award simulations, enforces written justifications for Non-L1/alternate-spec/unconfirmed-freight awards, updates Item Price Memory, and exports a **4-sheet formula-driven Excel workbook** and **Landscape A4 PDF** for PO entry in your existing ERP.

---

## Verified Capabilities

### Pre-PO Procurement Workflow
- **Command Center Dashboard (`DashboardView.tsx`):** Tracks active RFQs, pending approvals, verified savings across complete bids, and item price alerts.
- **BOM & RFQ Management (`RfqWorkspace.tsx`):** Sequential `RFQ-YYYY-XXXX` numbering per organization, manual/CSV/clipboard BOM entry, catalog item linking, and one-click email/WhatsApp supplier invitation generator.
- **Multi-Format Quote Ingestion (`server/fileSecurity.ts`, `server/spreadsheetWorker.mjs`):** Accepts PDF, `.xlsx`, `.csv`, UTF-8 text `.xls`, PNG/JPG/WEBP up to `25 MB` with magic-byte verification, ZIP-bomb/nested-entry guards, and isolated spreadsheet parsing; legacy binary `.xls` returns clear `415` guidance to save as `.xlsx`/`.csv`.
- **Arithmetic & Commercial Gates (`ExtractionReviewPane.tsx`):** Deterministic server-side math verification, freight confirmation prompts (`missingFreightWarning`), and alternate-specification tagging (`alternate_spec`).
- **Comparison Matrix & Split Awards (`ComparisonMatrixPane.tsx`, `src/lib/ranking.ts`, `src/lib/awardValidation.ts`):** Toggle between `Base Ex-Tax`, `Landed Cost`, and `Gross Payable`, view strict `L1`/`L2`/`L3` ranking over complete valid bids, and run Kahan-summed split-award allocations.
- **Approval Governance & Exports (`src/lib/exporters.ts`):** Supports `Submit` -> `Withdraw` / `Return for Revision` / `Approve`, locks awarded quotes against silent mutation (`409 Conflict`), records append-only audit events, updates `catalog_items` price memory, and exports formula-backed Excel (`Summary`, `Line_Matrix`, `Exceptions`, `Audit_Log` with formula-injection sanitization) and A4 PDF Comparative Statements.

### Multi-Tenant SaaS, Auth & Public Commercial Website
- **Dual Real Authentication:** Firebase Google Sign-In (`firebase` + `firebase-admin` server-side ID token verification, Google X.509 signature + `aud`/`iss` checks, opt-in `FIREBASE_CHECK_REVOKED=true`) and app-managed Email/Password (`scrypt` hashing, email verification, password reset that revokes active sessions, PostgreSQL sessions capped at 10 active sessions/user with `HttpOnly` cookies and CSRF checks).
- **Strict Tenant Isolation & 5-Role RBAC:** Every operational query/mutation enforces `organizationId`, hardened by composite same-organization foreign keys (`drizzle/0001_tenant_integrity.sql`), `owner`/`admin`/`buyer`/`approver`/`viewer` roles, team invitations, last-owner protection, and transactional `FOR UPDATE` first-owner bootstrap (`npm run org:bootstrap-owner`).
- **Private Object Storage & Operations:** S3-compatible AWS SigV4 storage (`S3CompatibleStorageProvider`) or local private storage (`data/private-storage/`) with short-lived HMAC/SigV4 signed download URLs, atomic outbox cleanup (`storage_deletion_outbox`), trusted-proxy HMAC-keyed PostgreSQL rate limiting (`rate_limit_buckets`), correlation IDs (`X-Request-Id`), redacted JSON logs, liveness/readiness probes (`/api/health`, `/api/health/ready`), and advisory-locked maintenance (`npm run ops:maintenance`).
- **Public Commercial Website Routes (`src/components/public/`):** Dedicated landing, product, features, pricing, interactive demo launcher, contact/pilot inquiry (`POST /api/public/contact` via Resend), and draft legal/trust pages across `/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, and `/security`.

---

## Architecture Overview

```text
+-----------------------------------------------------------------------------+
| React 19 + TypeScript + Vite 8 SPA (src/)                                   |
|  - Public Commercial Site (/product, /features, /pricing, /demo, /contact)  |
|  - Auth Gateway (/login, /signup, /app) & Demo Launcher                     |
|  - Procurement UI: Overview/BOM, Extraction Review, Compare Matrix,         |
|    Approval & Export, CS Archive, Item Price Memory, Client PDF/Excel       |
+--------------------------------------+--------------------------------------+
                                       | HTTPS / Cookie + CSRF / Bearer
                                       v
+-----------------------------------------------------------------------------+
| Express 4 Full-Stack Server (server.ts)                                     |
|  - Auth, Session & 5-Role RBAC + Tenant Isolation Middleware                |
|  - Isolated Demo Engine (server/demoWorkspace.ts — non-prod only, offline)  |
|  - Ingestion Security (server/fileSecurity.ts) & Spreadsheet Subprocess     |
|    Worker (server/spreadsheetWorker.mjs)                                    |
|  - Arithmetic Gate & Landed-Cost Engine (server/normalization.ts)           |
|  - Usage Quota Reservation & Token Logging (server/usageService.ts)         |
+------+------------------------+------------------------+--------------------+
       |                        |                        |
       v                        v                        v
+--------------+     +--------------------+    +-----------------------------+
| PostgreSQL   |     | Private Storage    |    | External Services (Optional)|
| (21 Tables,  |     | (server/           |    | - @google/genai             |
| Drizzle ORM, |     |  objectStorage.ts) |    |   (gemini-4-hydrogen)       |
| 0000-0004    |     | - S3/R2 SigV4 OR   |    | - Firebase Auth             |
| migrations)  |     | - Local Private FS |    | - Resend Email              |
+--------------+     +--------------------+    +-----------------------------+
```

For deeper module and database breakdowns, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md).

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Firebase Client SDK (`GoogleAuthProvider`), `jspdf`, `jspdf-autotable`, `write-excel-file` (`4.1.1`)
- **Backend:** Express 4 (`server.ts`), Drizzle ORM (`0.45.4`) + PostgreSQL (`pg`), `firebase-admin`, Multer 2, `read-excel-file`, `@google/genai` (`gemini-4-hydrogen`), `tsx`
- **Database:** PostgreSQL (`15+` / `16` verified in CI) with **21 relational tables** defined in `src/db/schema.ts`, consolidated SHA-256 migrations `drizzle/0000`–`0004` (`npm run db:migrate:schema`, plus rollbacks), transactional `FOR UPDATE` locks, and atomic PostgreSQL rate-limiting (`rate_limit_buckets`)
- **Object Storage:** AWS SigV4 S3-compatible provider (`Cloudflare R2` / `AWS S3` / `MinIO`) or private local filesystem (`data/private-storage/`) with outbox deletion retry (`storage_deletion_outbox`)
- **Verification:** Node built-in test runner (`node:test` + `node:assert/strict` via `scripts/run-tests.mjs`), GitHub Actions PostgreSQL 16 CI (`.github/workflows/ci.yml` `verify`, `prod-csp-pg-e2e`, and `browser-e2e`), and Playwright Chromium browser E2E (`tests/browserE2E.mjs`, `tests/browserAuthInvitationE2E.mjs`, `tests/browserPublicWebsiteE2E.mjs`, `tests/browserProdCspPG16E2E.mjs`)

---

## Interactive Demo & Screenshot Walkthrough (`DEMO-RFQ-2026-101`)

Before connecting PostgreSQL or `GEMINI_API_KEY`, you can explore the full UI locally in `DEMO_MODE`:

1. Start the server (`DEMO_MODE` defaults to active in non-production unless set to `false`):
   ```bash
   npm run dev
   ```
2. Open `http://localhost:3000/` (public landing page) or `http://localhost:3000/demo`, click **Launch Interactive Sample Workspace**, and open **`DEMO-RFQ-2026-101`** (*Sample Batch — SS316L Process Valves & Flange Hardware (Demo)*) inside **`Meridian Industrial Demo Works (Sample)`**.
3. Walk through the three intentional pre-loaded supplier edge cases:
   - **`Northstar Precision CNC (Demo)` (`Northstar_Demo_Quote_NSQ-401.pdf`):** Verified PDF quote with `Pack (20 pcs)` UOM conversion (`Factor: 20`).
   - **`Vanguard Fasteners & Hardware (Demo)` (`Vanguard_Demo_Commercial_Offer.xlsx`):** Blocked by the red **Arithmetic Verification Gate** on Line 3 (`80 × 115 = 9,200` vs. printed `10,400`), includes Line 4 `REGRET / NOT QUOTED`, and uses `GST Included` pricing.
   - **`Crestline Fluid Controls (Demo)` (`Crestline_Demo_Email_Quote.txt`):** Pasted email text containing a `CF8M Alternate Grade` (`alternate_spec`) and `Freight: Extra at actuals (To-Pay)` (`missingFreightWarning`).
4. Toggle `Base Ex-Tax`, `Landed Cost`, and `Gross Payable` in **Compare Matrix**, simulate a **Split Award**, verify approval controls in **Approval & Export**, and download the generated 4-sheet Excel and A4 PDF Comparative Statements.

> **Visual Media Note:** When publishing this repository publicly or submitting to software directories, capture clean `1440×900` PNG screenshots strictly from `DEMO-RFQ-2026-101` (saved locally, e.g. under `docs/assets/`) and follow the recording guide in [docs/YOUTUBE_DEMO_PACKAGE.md](docs/YOUTUBE_DEMO_PACKAGE.md).

---

## Installation & Development Setup

### 1. Install Dependencies (`Node.js 22 LTS` recommended)
```bash
npm ci
```
*(Requires no `--legacy-peer-deps` flag; `@firebase/*` engine warnings on Node `v22.x` are non-fatal.)*

### 2. Configure Environment
Copy `.env.example` to `.env` (never commit `.env` or secrets):
- **Required for live PostgreSQL mode (`DEMO_MODE=false`):** `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SESSION_SECRET` (`>= 32` chars), and `RATE_LIMIT_HMAC_SECRET` (`>= 32` chars, distinct from `SESSION_SECRET` in production).
- **Required for live AI extraction:** `GEMINI_API_KEY` (only invoked by authenticated PostgreSQL workspaces; never called by `DEMO_MODE`).
- **Optional production integrations:** `APP_URL`, `STORAGE_PROVIDER=s3` + `S3_*`, `RESEND_API_KEY` + `EMAIL_FROM` + `CONTACT_NOTIFICATION_EMAIL`, `FIREBASE_*` service account / client config, `ERROR_WEBHOOK_URL`.

See [docs/CONFIGURATION.md](docs/CONFIGURATION.md) and [docs/PRODUCTION_CONFIGURATION_RUNBOOK.md](docs/PRODUCTION_CONFIGURATION_RUNBOOK.md) for every variable and fail-closed production guard.

### 3. Apply SQL Migrations (PostgreSQL 15+ / 16)
Apply all five ordered migrations (`0000`–`0004`) cleanly using the consolidated advisory-locked migration CLI (`npm run db:migrate:schema`):
```bash
npm run db:migrate:schema -- --status
npm run db:migrate:schema -- --apply
```
*(Runs `0001` preflight duplicate/cross-org safety checks inside transactions, applies `0000`–`0004` atomically, and records SHA-256 checksums in `public.schema_migrations`. Use `--baseline=0000` when upgrading an existing pre-ledger `0000` database. Optional legacy JSON migration & initial organization owner bootstrap: `npm run db:migrate -- --dry-run` and `npm run org:bootstrap-owner -- --inspect --org-id=<org-id>`.)*

### 4. Run Server & Maintenance
```bash
npm run dev              # Full-stack Express + Vite server on http://localhost:3000
npm run start            # Production mode (DEMO_MODE forced OFF)
npm run ops:maintenance  # Advisory-locked session, rate-limit, reservation & outbox cleanup
```

---

## Testing & Verification

```bash
npm run lint             # TypeScript check (tsc --noEmit)
npm test                 # Unit, HTTP, demo, and PostgreSQL tests (tsx --test tests/*.test.ts)
npm run build            # Production Vite bundle build
```

- **PostgreSQL Integration & Concurrency Tests:** Live DB tests in `tests/` automatically run when disposable `TEST_DATABASE_URL` or `TEST_SQL_*` environment variables are provided, and gracefully skip when no test database is configured. Never point `TEST_*` variables at production or customer databases.
- **Live Gemini Tests:** Opt-in only via `RUN_LIVE_GEMINI_TESTS=true`.
- **GitHub Actions CI (`.github/workflows/ci.yml`):** Provisions ephemeral `postgres:16-alpine` containers, runs consolidated `npm run db:migrate:schema` forward + rollback + re-apply of `0000`–`0004`, asserts all **21 tables**, runs `npm run lint`, `npm test`, `npm run build`, executes real PG16 production-mode enforced CSP smoke tests (`tests/browserProdCspPG16E2E.mjs`), and runs headless Chromium Playwright E2E (`tests/browserE2E.mjs`, `tests/browserAuthInvitationE2E.mjs`, `tests/browserPublicWebsiteE2E.mjs`). See [docs/TESTING.md](docs/TESTING.md).

---

## Security & Privacy Notes

- **Tenant & Session Hardening:** Application queries scope strictly by `organizationId`, reinforced by `0001` composite foreign keys, row-level `FOR UPDATE` locking on award transitions, `scrypt` password hashing, `HttpOnly` DB sessions, and CSRF verification.
- **File & Export Safety:** Magic-byte signature checking, ZIP/spreadsheet entry limits in an isolated worker (`server/spreadsheetWorker.mjs`), private non-webroot object storage with HMAC/SigV4 signed download URLs, and Excel formula-injection escaping (`=`, `+`, `-`, `@`).
- **Disclosure of Current Compliance & Draft Policies:**
  - NORUS QUOTEFLOW **does not hold SOC 2 or ISO 27001 certification** and must not be represented as certified.
  - Public policy routes (`/privacy`, `/terms`, `/refund-policy`, `/security`) are currently labeled **`REVIEW DRAFT`** and require legal/business-entity finalization before onboarding external paying customers (see [docs/TRUST_AND_LEGAL_REVIEW.md](docs/TRUST_AND_LEGAL_REVIEW.md) and [docs/BUSINESS_GOVERNANCE_CHECKLIST.md](docs/BUSINESS_GOVERNANCE_CHECKLIST.md)).

---

## Current Scope & Limitations

- **Pre-PO Decision Scope Only:** QUOTEFLOW stops at the approved Comparative Statement and Excel/PDF exports. It does **not** issue Purchase Orders directly or sync via API with TallyPrime, Zoho Books, SAP, Odoo, or QuickBooks today.
- **No Self-Serve Supplier Portal:** Buyers upload or paste quotations received from vendors; suppliers do not log into QUOTEFLOW.
- **Static Reference FX Defaults:** Non-RFQ currency conversion defaults to editable reference rates (`exchangeRateToRfq`) rather than a live FX API feed.
- **In-App Usage Meters & Unvalidated Tier Hypotheses:** Monthly AI extraction and storage caps (`0002_usage_quotas_and_tokens.sql`) are enforced server-side (`429`) and surfaced in-app (`GET /api/organization/usage` via `UsageQuotaPanel`, `DashboardView`, and `RfqWorkspace`), while online checkout/seat-cap billing and live Gemini token calibration (`costVerified: false`) remain pending staging/pilot execution.
- **No Active Self-Serve Billing & Unvalidated Pricing:** Online payment/checkout is inactive. All pricing figures on `/pricing` (`₹2,999`, `₹7,999`, `₹18,999` and USD estimates) are unvalidated early-access hypotheses pending live pilot cost calibration (`tokenCostVerified: false`).
- **Managed Cloud SQL Cutover Pending Verification:** While CI Run `#43` (`deb4ee54`) verifies `0000`–`0004` on ephemeral PostgreSQL 16, managed Cloud SQL rollout requires running `npm run db:migrate:schema` (`docs/STAGING_READINESS_CHECKLIST.md`, `docs/STAGING_DEPLOYMENT_GUIDE.md`).

---

## Recommended GitHub Repository Metadata

*(Note: Workspace tooling cannot modify remote GitHub repository settings or push commits directly. Apply the metadata below manually in GitHub -> Repository **About** settings when ready.)*

- **Description (`194` chars / max `350`):**  
  `Pre-PO supplier quotation intelligence for manufacturing buyers: multi-format PDF/Excel/WhatsApp quote extraction, deterministic arithmetic checks, landed-cost normalization, and CS approval exports.`
- **Topics:**  
  `procurement` `manufacturing` `rfq` `quotation-management` `landed-cost` `supply-chain` `b2b-saas` `typescript` `react` `postgresql`
- **Website Field:** Set only after the production custom domain (`APP_URL`) is live.

---

## Contact & Documentation Index

- **Commercial Inquiries & Pilot Evaluation:** Use `/contact` on the deployed web app (powered by `POST /api/public/contact` when `RESEND_API_KEY` + `CONTACT_NOTIFICATION_EMAIL` are configured).
- **Engineering & Operations Docs:**
  - [Project Status](docs/PROJECT_STATUS.md) · [Architecture](docs/ARCHITECTURE.md) · [Database Schema](docs/DATABASE_SCHEMA.md) · [API Docs](docs/API_DOCUMENTATION.md)
  - [Configuration Reference](docs/CONFIGURATION.md) · [Testing Guide](docs/TESTING.md) · [Security Posture](docs/SECURITY.md) · [Changelog](docs/CHANGELOG.md)
  - [Production Config Runbook](docs/PRODUCTION_CONFIGURATION_RUNBOOK.md) · [Staging Readiness](docs/STAGING_READINESS_CHECKLIST.md) · [Backup & Recovery](docs/BACKUP_AND_RECOVERY_RUNBOOK.md) · [Incident Response](docs/INCIDENT_RESPONSE_RUNBOOK.md)
  - [Production Readiness Audit](docs/PRODUCTION_READINESS_AUDIT.md) · [Deployment Architecture](docs/DEPLOYMENT_ARCHITECTURE.md) · [Staging Guide](docs/STAGING_DEPLOYMENT_GUIDE.md) · [Production Guide](docs/PRODUCTION_DEPLOYMENT_GUIDE.md)
  - [Environment Variables](docs/ENVIRONMENT_VARIABLES.md) · [DB Backup & Recovery](docs/DATABASE_BACKUP_AND_RECOVERY.md) · [Security Release Audit](docs/SECURITY_RELEASE_AUDIT.md) · [Rollback Plan](docs/ROLLBACK_PLAN.md)
- **Commercial, Pilot & Distribution Docs:**
  - [Commercial Website](docs/COMMERCIAL_WEBSITE.md) · [Trust & Legal Review](docs/TRUST_AND_LEGAL_REVIEW.md) · [Business Governance](docs/BUSINESS_GOVERNANCE_CHECKLIST.md)
  - [Customer Pilot Runbook](docs/CUSTOMER_PILOT_RUNBOOK.md) · [Ideal Customer Profile](docs/IDEAL_CUSTOMER_PROFILE.md) · [Design Partner Program](docs/DESIGN_PARTNER_PROGRAM.md)
  - [YouTube Demo Package](docs/YOUTUBE_DEMO_PACKAGE.md) · [Marketplace Listing Package](docs/MARKETPLACE_LISTING_PACKAGE.md) · [Product Hunt Launch Package](docs/PRODUCT_HUNT_LAUNCH_PACKAGE.md) · [Directory Submission Package](docs/SOFTWARE_DIRECTORY_SUBMISSION_PACKAGE.md)
  - [Final Release Gate Report](docs/FINAL_RELEASE_GATE_REPORT.md) · [Final Publishing Checklist](docs/FINAL_PUBLISHING_CHECKLIST.md)
