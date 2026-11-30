# NORUS QUOTEFLOW — Task 027 Executive Report

**Global Marketplace Launch Readiness Audit & Distribution Preparation**  
**Audit Date:** 2026-11-30  
**Repository:** `NORUS-QUOTEFLOW` (`https://github.com/shivbhadrasingrana07-dotcom/NORUS-QUOTEFLOW`)  
**Product Category:** Supplier Quotation Intelligence and Procurement Decision Software (Pre-PO)  

---

## 1. Overall Verdict & Final Decision

### Final Decision
**`C. NOT READY — ADDITIONAL PRODUCT OR BUSINESS WORK REQUIRED.`**

NORUS QUOTEFLOW has a **strong, security-hardened core procurement and SaaS engineering backend** (`tsc --noEmit` 0 errors, `vite build` clean, `79` passing offline/concurrency/SSR tests, Chromium E2E passing), **but it is not ready for global software marketplace submission or paid self-serve customer acquisition today**.

Submitting to G2, Capterra, Product Hunt, AppSumo, or AWS Marketplace before resolving missing commercial, legal, operational, and customer-validation prerequisites would fail platform verification gates (no public product/pricing/legal URLs, unapplied production DB migrations, no MoR/payment integration, no adult legal-entity account holder) and waste one-time launch opportunities (such as Product Hunt) with zero mechanism to convert or bill buyers.

---

## 2. Multi-Dimensional Readiness Scorecard

Technical capability and commercial/marketplace readiness are intentionally scored separately so engineering strength does not mask missing go-to-market infrastructure or customer validation:

| Dimension | Score | Status | Basis in Observed Evidence |
| :--- | :---: | :---: | :--- |
| **1. Technical & Core App Architecture** | **84 / 100** | Strong (Local Baseline) | `server.ts`, `server/pgStore.ts`, `server/normalization.ts`, `server/geminiExtractor.ts`, `src/lib/awardValidation.ts`, `src/lib/ranking.ts`, `src/lib/exporters.ts`, Tasks 007–026 tests (`79` passing, `0` failed, `18` skipped for local PG16/live Gemini), and Chromium E2E. |
| **2. Operational & Production Cutover Readiness** | **55 / 100** | Blocked (Pre-Cutover) | Fail-closed prod guards implemented, but remote PG16 CI run (`0003` + 17 PG tests), Cloud SQL migrations `0001`/`0002`/`0003`, `org:bootstrap-owner`, S3/R2 bucket, Resend domain, Firebase Authorized Domains, `CSP_MODE=enforce`, `ERROR_WEBHOOK_URL`, and `RUN_LIVE_GEMINI_TESTS=true` have **not** been executed/provisioned. |
| **3. Product & Buyer-Facing UX Readiness (Audit A)** | **64 / 100** | Partially Ready | Authenticated Pre-PO workflow (RFQ → Extract → Audit → Normalize → Split Compare → Approve → PDF/XLSX export) is cohesive, and `DEMO_MODE` has clear banners + walkthrough; however, production `/` is a bare auth form (`AuthView.tsx`), no self-serve sandbox exists when `DEMO_MODE=false`, and `GET /api/organization/usage` is **not** wired into `OrganizationView.tsx` or `SettingsView.tsx`. |
| **4. Owned Sales & Legal Infrastructure (Audit E/F)** | **10 / 100** | Missing | Zero public landing page, feature/pricing pages, Privacy Policy, Terms of Service, Refund/Cancellation Policy, Security/Data Handling page, contact/support workflow, or subscription checkout/webhook routes (`0` billing code in repo). Founder is under 18 and requires an adult legal-entity/guardian owner for all commercial accounts. |
| **5. Marketplace Eligibility Score (Audit B)** | **18 / 100** | Not Ready | Fails live commercial GA URL, legal-entity/GST/taxpayer KYB, subscription entitlement hooks (AWS), support/MRR capacity (AppSumo), and customer review requirements (G2/Capterra). |
| **6. Commercial Validation Status** | **5 / 100** | Unvalidated | `0` paying customers, `0` live pilot RFQs completed outside dev/test, `tokenCostVerified: false` (Gemini `usageMetadata` unmeasured against real quotes), and Starter/Pro/Business INR & international pricing remain unvalidated hypotheses. |

---

## 3. Audit A — Product Readiness Capability Matrix

Inspecting the actual codebase (`src/`, `server/`, `server.ts`, `docs/`) yields the following strict capability classification:

| Area | Status | Evidence & Findings |
| :--- | :---: | :--- |
| **First-time buyer clarity inside workspace** | **PARTIALLY VERIFIED** | In `DEMO_MODE=true`, `DashboardView.tsx` renders a `5-Minute Demo Walkthrough`, `DEMO ENVIRONMENT` banner, and realistic sample RFQ (`DEMO-RFQ-2026-101`). In `NODE_ENV=production` (`DEMO_MODE=false`), unauthenticated visitors at `/` see only a bare login/signup card (`AuthView.tsx`) with one-line subtitle `"Pre-PO Supplier Quotation Normalization & Commercial Comparison"`—insufficient for cold international buyers without a public overview page. |
| **Core procurement problem explanation** | **PARTIALLY VERIFIED** | Clear in `README.md`, `index.html` `<meta>`, and inside `RfqWorkspace`/`ComparisonMatrixPane`, but missing on any public pre-login product surface. |
| **RFQ creation & BOM workflow** | **VERIFIED** | `RfqCreateModal.tsx`, `server/pgStore.ts` (`createRfq` with `FOR UPDATE` org lock and `RFQ-YYYY-XXXX` numbering), BOM multi-line entry, CSV/clipboard paste, catalog auto-linking, and empty-state supplier prompt when `0` suppliers exist. |
| **Supplier invitation copy generator** | **VERIFIED** | `RfqWorkspace.tsx` (`whatsappInviteText`) generates formatted email/WhatsApp RFQ invitation copy with incoterms, delivery location, deadline, and line items. Note: outbound email/WhatsApp dispatch to suppliers is copy-paste manual, not automated vendor portal dispatch. |
| **Quotation ingestion (PDF, XLSX, CSV, Image, Text)** | **VERIFIED** | `server/fileSecurity.ts` (25 MB upload limit, magic-byte validation), `server/spreadsheetWorker.mjs` (`128 MB / 5s` isolated `read-excel-file/node` + native CSV/TSV/UTF-8 `.xls` + structured `415` on legacy binary OLE2 `.xls` + ZIP bomb/macro checks), and email/WhatsApp paste ingestion. |
| **AI extraction & human verification representation** | **VERIFIED** | Authenticated verified-email orgs use `server/geminiExtractor.ts` (`@google/genai`, `gemini-4-hydrogen`) with strict zero-fabrication prompt rules; `DEMO_MODE` strictly uses offline `extractDemoQuotationOffline` (`server/demoWorkspace.ts`). Deterministic arithmetic check (`mathValid`, `expectedLineTotal`) blocks `Mark Quote Verified` (`422` server + disabled button in `ExtractionReviewPane.tsx`) until discrepancies are resolved, and source traces (`headerTraces`, `sourceTrace`) link fields to private signed PDF/image previews or spreadsheet cell coordinates. *(Live Gemini API accuracy on real-world supplier PDFs remains `NOT VERIFIED` locally because `RUN_LIVE_GEMINI_TESTS` is unrun).* |
| **Landed-cost normalization** | **VERIFIED** | `server/normalization.ts` handles UOM conversion factors, line discounts, tax-inclusive vs. tax-exclusive unwinding, creditable vs. non-creditable tax (ITC/VAT across `INDIA_GST`, `UK_VAT`, `US_TAX`, `NONE`), pro-rata freight/P&F/other charges, 0-base FOC equal split, global discount clamping, and FX conversion (`exchangeRateToRfq`). *Caveat: `estimateExchangeRate()` in `server/geminiExtractor.ts` uses static reference USD rates (`INR: 84.5`, `EUR: 0.92`, `GBP: 0.79`) as initial estimates rather than live FX feeds—buyers must verify/edit FX rates.* |
| **Supplier comparisons & approval workflow** | **VERIFIED** | `src/lib/ranking.ts` ranks `L1/L2/L3` strictly across 100%-complete, math-valid, verified, freight-confirmed, alternate-reviewed quotes. `ComparisonMatrixPane.tsx` + `src/lib/awardValidation.ts` support single-package and line-level split awards (Kahan `sumExactQuantities`, `1e-6` tolerance), mandatory non-L1 justification, explicit commercial-exception & alternate-spec checkboxes, `Pending` → `Withdraw` / `Reject (Historical Snapshot)` / `Revise & Resubmit` / `Approve` atomic transitions, and Item Price Memory updates. Verified in headless Chromium E2E (`tests/browserE2E.mjs`). |
| **Exports (PDF & Excel Comparative Statements)** | **VERIFIED** | `src/lib/exporters.ts` generates landscape A4 PDF (`jspdf` + `jspdf-autotable`) and 4-sheet `.xlsx` (`Summary`, `Line_Matrix` with native `<f>` Excel formulas, `Exceptions`, `Audit_Log`) using `write-excel-file@4.1.1` + `sanitizeSpreadsheetCell` formula-injection escaping. Verified in `tests/exporters.test.ts` and Chromium download checks (`BROWSER_E2E_PASSED`). |
| **New-organization onboarding & empty states** | **VERIFIED** | `AuthView.tsx` creates user + first organization (`defaultCurrency`, `taxRegime`, `planTier='starter'`), `DashboardView.tsx` + `SecondaryViews.tsx` + `RfqCreateModal.tsx` display actionable onboarding empty states, and `Load Sample RFQ` lets new real orgs populate a realistic dataset (`POST /api/rfqs/load-sample`). |
| **Demo vs. production capability clarity** | **VERIFIED** | `DEMO_MODE` shows a persistent amber `DEMO ENVIRONMENT` top banner, sidebar badge (`DEMO WORKSPACE · SAMPLE DATA`), `Reset Demo Data`, and walkthrough explicitly noting offline sample parsing vs. authenticated Gemini AI extraction. Fail-closed in `NODE_ENV=production` (`resolveDemoMode()`). |
| **In-app quota/plan visibility for customers** | **MISSING** | Backend enforces monthly AI extraction caps (`60`/`250`/`800`) and storage caps (`5`/`25`/`100 GiB`) and exposes `GET /api/organization/usage`, **but no frontend component fetches or displays usage, remaining quota, or current plan tier**. |
| **Live PostgreSQL 16 & Live Gemini staging verification** | **NOT VERIFIED** | `17` PG tests and `0003` SQL migration skipped locally (no PG16 daemon in sandbox) and `1` live Gemini test skipped (`RUN_LIVE_GEMINI_TESTS` unset); Cloud SQL `0001`–`0003` unapplied. |
| **Public sales, legal, support & billing lifecycle** | **MISSING** | No landing page, pricing page, legal policies (Privacy/Terms/Refunds), security page, contact/support form, or checkout/subscription billing. |

---

## 4. Verified Blockers Summary

1. **Legal Ownership & Minor Founder Constraint (Hard Legal Blocker):** The founder is under 18. Under the Indian Contract Act, 1872 (Section 11) and global payment/MoR/cloud marketplace KYC/KYB terms (Paddle, Polar.sh, Dodo Payments, Razorpay, AWS Marketplace, Google Cloud Marketplace), minors cannot legally sign merchant agreements or open payout accounts. An authorized adult (parent/legal guardian) or an incorporated business entity with an 18+ authorized signatory must own and operate all commercial, tax, banking, and marketplace accounts.
2. **Missing Public Commercial & Legal Footprint (Audit E):** Production root (`/`) has no landing page, product explanation, pricing page, Privacy Policy, Terms of Service, Refund/Cancellation Policy, Security/Data Handling notice, or contact/support channel—making marketplace review approval and cold B2B buyer trust impossible.
3. **Zero Subscription Billing & Usage Visibility (Audit D/E):** No MoR/payment provider integration exists (`0` checkout/webhook/billing portal endpoints), and `GET /api/organization/usage` has no UI in `OrganizationView.tsx` or `SettingsView.tsx`.
4. **Operational Staging Cutover Incomplete (Task 026 Carryover):** Remote PG16 CI run (post-push), Cloud SQL migrations (`0001`, `0002`, `0003`), `org-kalyani-hydraulics` owner bootstrap, S3/R2 bucket, Resend verified sender domain, Firebase Authorized Domains, `RATE_LIMIT_HMAC_SECRET`, `CSP_MODE=enforce`, monitoring webhook, and live Gemini `usageMetadata` calibration (`RUN_LIVE_GEMINI_TESTS=true`) are not yet provisioned/verified.
5. **Zero Customer Validation & Social Proof:** `0` paying customers, `0` published case studies, `0` independent user reviews, and unvalidated INR/USD pricing and Gemini extraction unit costs (`tokenCostVerified: false`).

---

## 5. Marketplace-by-Marketplace Verdict Summary
*(Full evidence, official fees, KYC/tax rules, and source citations in `docs/MARKETPLACE_READINESS_MATRIX.md`)*

| Channel / Platform | Verdict | Primary Limiting Factors |
| :--- | :---: | :--- |
| **1. NORUS Website + Direct SaaS** | **CONDITIONAL (Build First)** | Highest-priority foundation, but blocked today on public landing/pricing/legal pages, staging deployment, adult/entity MoR onboarding, and customer validation. |
| **2. G2** | **NOT READY** | Requires live GA commercial URL (no beta/unfinished public funnel) and genuine verified customer reviews (`my.G2` claim + outbound link/badge features typically require paid tier). Listing with 0 reviews yields zero conversion. |
| **3. Capterra / Gartner Digital Markets** | **NOT READY** | Requires live GA B2B product, verified corporate domain/identity, complete pricing/product pages, and customer reviews; organic discovery without reviews or category PPC spend is minimal. |
| **4. Product Hunt** | **NOT READY** | One-shot visibility spike is wasted without a public landing page, clear pricing, instant sandbox/signup UX, legal footer, and pre-built launch community. |
| **5. AppSumo** | **NOT READY** | Requires stable high-volume onboarding, billing/redemption webhook or CSV integration, 60-day refund absorption, and Lifetime Deal (LTD) economics—**dangerous for AI-token-cost SaaS** until per-doc Gemini costs are measured and recurring revenue is tested. |
| **6. AWS Marketplace** | **NOT READY** | India sellers must transact through Amazon India with mandatory GSTIN, PAN, e-invoicing enablement, Indian corporate bank account, standalone AWS account, USD public offer pricing, and AWS `ResolveCustomer`/`GetEntitlement` SNS/SQS integration. Currently incompatible with unvalidated pre-entity stage and Google Cloud hosting without enterprise demand. |
| **7. Google Cloud Marketplace** *(Bonus)* | **NOT READY** | Architecturally aligned (built for Cloud Run + Cloud SQL), but requires Google Cloud Partner Advantage enrollment, legal entity KYB, production readiness, and Producer Portal SaaS provisioning hooks; appropriate only after enterprise demand emerges. |

---

## 6. Recommended Launch Sequence (Smallest Practical Path to Paying Customers)

1. **Step 1 — Legal & Entity Supervision (Non-Engineering):** Establish legal/financial operation via a parent/guardian-owned sole proprietorship or incorporated entity (18+ signatory, bank account, PAN/GST guidance as advised by a Chartered Accountant) before opening any payment, Resend, Cloudflare R2/AWS, or marketplace account.
2. **Step 2 — Complete Staging Cutover & Telemetry Calibration (Engineering + Ops):** Authorize GitHub push → verify green PG16 CI (`0000`–`0003`) → provision staging Cloud SQL (`0001`–`0003`), S3/R2, Resend, Firebase Authorized Domains → execute `RUN_LIVE_GEMINI_TESTS=true` against real industrial PDF/Excel quotes to measure exact `ai_token_usage_logs` cost per quote.
3. **Step 3 — Onboard 1–3 Design-Partner Manufacturers Manually (Commercial Proof First):** Run assisted 14-day pilots (invoice/manual onboarding) with real purchase managers using real RFQs (`3–5` messy supplier quotes each). Capture accuracy, time saved, margin per extraction, and exact willingness-to-pay before writing billing code.
4. **Step 4 — Ship Public Commercial & Legal Surface + In-App Usage UI (Task 028 Engineering):** Build public landing page, product overview, pricing page, Privacy Policy, Terms of Service, Refund/Cancellation Policy, Security/Data Handling page, Support/Contact workflow, and in-app `/api/organization/usage` quota meters.
5. **Step 5 — Activate Adult-Owned MoR Billing (Dodo Payments or Paddle):** Integrate webhook-verified subscription checkout under the adult/entity MoR account once pilot pricing is validated.
6. **Step 6 — Staged Distribution Launch:**
   - First: Direct founder-led outbound + NORUS website + public interactive demo (`DEMO_MODE` sandbox deployment on an isolated non-prod preview domain or controlled demo instance).
   - Second (post-first 3–5 active users): Product Hunt launch for awareness + backlinks.
   - Third (post-5–10 verified happy buyers): Claim & verify free G2 and Capterra (Gartner Digital Markets) profiles and invite real pilot customers to leave honest reviews.
   - Defer AppSumo (unless unit-cost caps make capped LTD safe) and defer AWS/GCP Marketplace until mid-market/enterprise buyers explicitly request cloud-commit procurement.

---

## 7. Exact Next Tasks

- **Exact Next Engineering Task (`docs/TASK_027_NEXT_TASK.md` — Task 028):** Build the **Public Commercial, Legal & Usage Visibility Foundation** (public `/` marketing/product/pricing view separated cleanly from `/login`/`/app`, static legal/trust pages for Privacy/Terms/Refunds/Security/Contact, and `OrganizationView` usage meter consuming `GET /api/organization/usage`) **paired with** staging runtime verification once external staging credentials exist. *Do not integrate live payment keys until adult legal-entity MoR approval is in place.*
- **Exact Non-Engineering Launch Tasks:**
  1. Adult guardian / legal entity setup & CA consultation for Indian SaaS/export compliance.
  2. GitHub push authorization to trigger remote PG16 CI verification.
  3. Staging backing service setup (R2/S3, Resend domain, Firebase Authorized Domains, Cloud SQL `0001`–`0003` migrations).
  4. Manual outreach to 10–20 precision engineering / valve / pump / auto-component SMEs in India & global English-speaking markets to recruit 1–3 design partners.

---

## 8. Evidence & Source References

- **Repository Files Inspected:** `README.md`, `package.json`, `index.html`, `server.ts`, `src/App.tsx`, `src/components/AuthView.tsx`, `src/components/DashboardView.tsx`, `src/components/OrganizationView.tsx`, `src/components/RfqWorkspace.tsx`, `src/components/SecondaryViews.tsx`, `src/components/Sidebar.tsx`, `src/db/schema.ts`, `server/usagePolicy.ts`, `server/geminiExtractor.ts`, `server/fileSecurity.ts`, `server/spreadsheetWorker.mjs`, `server/normalization.ts`, `server/demoWorkspace.ts`, `docs/PROJECT_STATUS.md`, `docs/SECURITY.md`, `docs/TESTING.md`, `docs/DATABASE_SCHEMA.md`, `docs/NEXT_TASK.md`, `docs/CHANGELOG.md`, `.github/workflows/ci.yml`.
- **Official & Public External Sources Consulted (Task 027 Web Research):**
  - G2 Vendor Guidelines & `my.G2` / Badge Licensing (`g2.com`, G2 Research/Review Moderation docs)
  - Capterra / Gartner Digital Markets (`capterra.com`, `getapp.com` vendor eligibility & PPC auction guides)
  - Product Hunt Launch & Featuring Guidelines (`producthunt.com`)
  - AppSumo Partner / Marketplace Terms & Pricing Rules (`appsumo.com`, `sell.appsumo.com`)
  - AWS Marketplace SaaS Seller Guide & AWS India Seller Requirements (`aws.amazon.com`, `docs.aws.amazon.com`)
  - Google Cloud Marketplace SaaS Vendor Requirements (`cloud.google.com`)
  - Payment / MoR Providers: Paddle (`paddle.com`), Polar (`polar.sh`), Dodo Payments (`dodopayments.com`), Razorpay (`razorpay.com`)
  - Indian Legal Capacity & Privacy Rules: Indian Contract Act 1872 s.11; DPDPA 2023 s.9
  - Procurement Software Benchmarks: Precoro (`precoro.com`), Procurify (`procurify.com`), Fairmarkit (`trustradius.com`), Odoo (`odoo.com`), Zoho Books/Procurement (`zoho.com`), Coupa / SAP Ariba / Jaggaer (`jaggaer.com`)
  - Gemini API Token Pricing Benchmarks (`ai.google.dev` / public pricing summaries)
