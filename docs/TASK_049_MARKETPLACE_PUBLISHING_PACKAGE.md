# NORUS QUOTEFLOW — TASK 049: Marketplace & Directory Publishing Readiness Package

**Audit Date:** 2026-12-04  
**Publishing Authorization Gate:** `PUBLISHING_AUTHORIZED: BLOCKED`  
**Canonical Listing Reference:** `docs/MARKETPLACE_LISTING_PACKAGE.md`, `docs/MARKETPLACE_READINESS_MATRIX.md`

---

## 1. Accuracy Reconciliation of Existing Marketplace Copy

Inspection of `docs/MARKETPLACE_LISTING_PACKAGE.md` against the current Task 035–041 codebase identified one outdated statement that is corrected here and updated in the canonical doc:
- **Correction (`UsageQuotaPanel`):** `docs/MARKETPLACE_LISTING_PACKAGE.md` previously stated *"In-App Quota UI (Backend usage tracking exists, without frontend meters yet)"*. In the current repository, `src/components/UsageQuotaPanel.tsx` and `src/components/DashboardView.tsx` **do** provide live extraction, token telemetry, and document storage meters plus 80%/100% quota threshold warnings inside the Organization view and Command Center.
- **Confirmed Unshipped Features (Must NEVER Be Claimed in Listings):** Live ERP webhooks/connectors (SAP/Tally/Zoho/Odoo), automatic Purchase Order generation inside ERP, automated WhatsApp Business API bot ingestion (WhatsApp quotes are pasted/uploaded manually), SOC 2 Type II / ISO 27001 certification, self-serve online card/UPI checkout, and live customer case studies/testimonials.

---

## 2. Channel-by-Channel Marketplace & Directory Readiness Matrix

| Channel | Fit Assessment | Readiness Blockers | Pre-Submission Verdict |
| :--- | :--- | :--- | :--- |
| **G2 (B2B SaaS)** | High intent B2B procurement buyers; strong long-term fit once real customers exist. | Requires verified corporate entity/domain, published final Terms/Privacy (not `REVIEW DRAFT`), real customer reviews, and validated live production URL. | **BLOCKED — Post-Pilot** |
| **Capterra / Gartner Digital Markets** | High-value manufacturing & procurement software discovery channel. | Requires verified business entity, adult vendor signatory, live production self-serve/demo funnel, and real customer proof/reviews. | **BLOCKED — Post-Pilot** |
| **Product Hunt** | Good for early SaaS awareness, **weak for conservative Indian manufacturing plant buyers** unless backed by polished interactive demo & founder story. | Requires live production `DEMO_MODE` public sandbox on dedicated domain, crisp 60s walkthrough video/screenshots (zero synthetic glitches), and adult/entity operational readiness for inbound trial signups. | **HOLD — Optional Post-Staging** |
| **AppSumo** | **STRONGLY DISCOURAGED.** Lifetime Deal (LTD) buyers create unbounded ongoing Gemini multimodal API + S3 storage COGS obligations while `costVerified: false`. | Negative unit economics risk (`gemini-2.5-flash` recurring API cost per PDF extraction conflicts with fixed one-time LTD revenue). | **DO NOT LIST (Rejected)** |
| **Google Cloud / AWS Marketplace** | Enterprise distribution & cloud-commit procurement channel. | Requires incorporated business entity, adult KYC & bank payouts, vendor security assessment, container hardening/metering integration, and SOC 2/enterprise SLA posture. | **BLOCKED — Phase 2 Enterprise** |

---

## 3. Verified Listing Asset Inventory (Ready vs Missing)

| Asset Category | Current Status | Gap / Next Step |
| :--- | :--- | :--- |
| **Verified Positioning & Product Copy** | **READY** (`docs/MARKETPLACE_LISTING_PACKAGE.md`) | Accurately frames NORUS QUOTEFLOW as *Pre-PO Quotation Intelligence* (upload -> verify arithmetic -> compare net landed cost -> approve & export CS Excel/PDF) with zero fabricated ERP/SOC2 claims. |
| **Public Website & Legal Scaffolding** | **CODE READY (Draft Legal)** | `/` Marketing, `/features`, `/pricing`, `/security`, `/privacy`, `/terms`, `/contact` tested in Chromium; `/terms` & `/privacy` require adult/counsel finalization removing `REVIEW DRAFT` badges. |
| **Screenshots & 60s Video Walkthrough** | **MISSING** | Capture crisp desktop/mobile screenshots from live staging (`DEMO_MODE` + authenticated comparison matrix + Extraction Review bounding-box check + CS Excel/PDF output) after staging deployment. |
| **Customer Proof & Verified Metrics** | **MISSING (Zero Pilot Customers)** | Do not publish fabricated ROI percentages or customer logos. Gather 2–3 verified case metrics from real assisted manufacturing pilots first. |
| **Adult Publisher Account & Payouts** | **BLOCKED (Legal Age Gate)** | Must be opened and verified exclusively under authorized 18+ adult guardian or incorporated entity. |
