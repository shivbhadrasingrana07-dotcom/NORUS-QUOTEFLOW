# NORUS QUOTEFLOW — Software Directory, Community & Social Submission Package

**Task:** Task 031 (Prepared) · Updated in Task 032 — Launch Asset Completion  
**Important Rule:** Do **not** submit external directories (`SaaSHub`, `AlternativeTo`, `BetaList`, `G2`, `Capterra`, `GetApp`, `Software Advice`, `Show HN`) until the prerequisite domain, isolated public demo sandbox, and legal updates in `docs/GLOBAL_MARKETPLACE_MATRIX.md` are verified live. Local `README.md` and `docs/YOUTUBE_DEMO_PACKAGE.md` are now prepared; remote GitHub push/settings and YouTube video upload still require explicit manual execution.

---

## 1. GitHub Repository & README Status (`README.md` Updated in Task 032; Push/Settings Pending Authorization)

### Copy-Ready Repository Description (`194` chars / limit `350`)
> Pre-PO supplier quotation intelligence for manufacturing buyers: multi-format PDF/Excel/WhatsApp quote extraction, deterministic arithmetic checks, landed-cost normalization, and CS approval exports.

### Recommended GitHub Topics
`procurement` · `manufacturing` · `rfq` · `supply-chain` · `quotation-management` · `b2b-saas` · `landed-cost` · `typescript` · `react` · `postgresql`

### Status of `README.md` Improvements (Completed Locally in Task 032)
1. **Table Count Drift Resolved:** Updated `"17 relational tables"` -> **`"21 relational tables"`** (`src/db/schema.ts`) and documented migrations `0000`–`0003` in Quick Start.
2. **Public Website & Demo Boundary Documented:** Added Task 028 public routes (`/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, draft `/privacy`, `/terms`, `/refund-policy`, `/security`) and explicit `DEMO_MODE` synthetic-data warning.
3. **Screenshots / Walkthrough Instructions Added:** Documented exact `DEMO-RFQ-2026-101` walkthrough steps and cross-referenced `docs/YOUTUBE_DEMO_PACKAGE.md` (local PNG captures recommended before pushing).
4. **Current Scope & Limitations Added:** Explicitly documented Pre-PO focus, no live ERP/Tally API sync, no vendor portal, draft legal pages, non-SOC2 status, and `[UNVALIDATED]` pricing hypotheses.

---

## 2. SaaSHub Submission Copy (`Prepare Next` — Custom Domain + Domain Email Needed)

- **Submission URL:** `https://www.saashub.com/services/submit`
- **Tagline (`<= 80` chars):** `Pre-PO supplier quote extraction & landed-cost comparison for manufacturers`
- **Category Suggestions:** `Procurement Software`, `Purchasing Software`, `Supply Chain Management`
- **Description:**
  > NORUS QUOTEFLOW helps small and medium manufacturing teams turn messy supplier quotations (PDFs, Excel sheets, CSVs, images, and pasted emails or WhatsApp messages) into audit-verified Comparative Statements before raising a PO. It pairs AI-assisted data extraction with a deterministic arithmetic gate (`Qty × Rate`), normalizes UOMs, GST/VAT creditability, freight, packing, and FX into net landed cost, enforces written justifications for Non-L1 or split awards, and exports 4-sheet Excel workbooks and Landscape A4 PDFs.
- **Competitors / Alternatives to List (Mandatory for SaaSHub Queue Priority):**
  `Precoro`, `Procurify`, `Odoo Purchase`, `Zoho Books`, `Fairmarkit`, `Microsoft Excel` *(manual comparative statements)*
- **Pricing / Accuracy Disclosure Note for SaaSHub Fields:** If SaaSHub requests pricing tiers, state `"Early-access hypothesis from ₹2,999/mo (unvalidated; free pilot available)"` rather than presenting unvalidated pricing as settled GA rates, and do not enter unverified `% accuracy` or SOC 2 claims.

---

## 3. AlternativeTo Submission Copy (`Prepare Next` — Strictly NO Links/Emails/Phones in Body!)

- **Product Name:** `NORUS QUOTEFLOW`
- **Official Website Field:** `https://<custom-domain>/`
- **Supported Platform:** `Web` (`SaaS`) | **License:** `Commercial`
- **Short Summary / Tagline:**
  > Pre-PO supplier quotation intelligence, landed-cost normalization, and comparative statement software for manufacturing buyers.
- **Description (`ZERO URLs, emails, or phone numbers inside text`):**
  > NORUS QUOTEFLOW standardizes supplier quotation comparison for small and medium manufacturing companies before a Purchase Order is created. Buyers upload vendor PDFs, spreadsheets, scanned images, or pasted email and WhatsApp quotes without requiring suppliers to log into a vendor portal. A side-by-side audit workbench pairs extracted line items with source previews and blocks verification whenever printed vendor totals fail deterministic arithmetic checks. The calculation engine normalizes unit conversions, tax-inclusive versus tax-exclusive pricing, recoverable GST or VAT, pro-rata freight and packing charges, and multi-currency rates into Base Ex-Tax, Landed Cost, and Gross Payable rankings. Buyers can simulate line-level split awards, require written Non-L1 justifications for management approval, track historical item prices, and export multi-sheet formula-driven Excel files and landscape PDF Comparative Statements.
- **Tags:** `procurement`, `rfq`, `quotation-comparison`, `manufacturing`, `landed-cost`, `purchasing`, `b2b`
- **Disclosure & Field Guard:** Keep body strictly link-free/email-free per AlternativeTo guidelines; avoid claiming live ERP/Tally API sync or third-party certifications; mark any entered pricing as provisional/pilot-stage.
- **Post-Approval Action:** Link QUOTEFLOW via *"Suggest Alternatives"* on `Precoro`, `Procurify`, `Odoo`, and `Zoho Procurement` pages.

---

## 4. BetaList Submission Copy (`Prepare Next` — Paid Only, Requires Custom Domain)

- **Tagline (`<= 60` chars):** `Audit-verified supplier quote comparisons for factories`
- **Pitch:**
  > Manufacturing procurement teams receive supplier quotes in PDFs, Excel sheets, and WhatsApp texts—and waste hours normalizing UOMs, freight, and GST in manual spreadsheets. NORUS QUOTEFLOW ingests messy vendor quotes, enforces line-by-line arithmetic checks against source docs, calculates net landed cost side-by-side, and outputs approval-ready Comparative Statements before PO release.

---

## 5. LinkedIn Company Page & Launch Announcement Draft (`Prepare Next` — Post Domain Email)

### Company Page Profile Copy
- **Name:** `NORUS QUOTEFLOW`
- **Tagline:** `Pre-PO supplier quotation intelligence and landed-cost decision software for manufacturing teams.`
- **Industry:** `Software Development` | **Company Size:** `1-10 employees`
- **About Section:**
  > NORUS QUOTEFLOW is Pre-PO procurement quotation intelligence software built for small and medium manufacturing companies.
  >
  > Purchasing teams regularly compare supplier quotes arriving as PDFs, multi-tab spreadsheets, scanned photos, and WhatsApp messages. Comparing base rates alone misses pack-vs-piece UOM mismatches, GST-inclusive vs. GST-extra pricing, omitted freight, and vendor calculation mistakes.
  >
  > QUOTEFLOW turns those multi-format quotes into one verified Comparative Statement:
  > • Zero-portal vendor reply ingestion (PDF, Excel, CSV, image, email/WhatsApp text)
  > • Side-by-side source audit & server-side arithmetic verification gate
  > • Net landed-cost normalization (UOMs, GST/VAT creditability, pro-rata freight & P&F)
  > • Single-package and line-level split-award simulation with Non-L1 approval trails
  > • Formula-driven 4-sheet Excel & Landscape A4 PDF exports for Tally/ERP PO creation
  >
  > QUOTEFLOW supports procurement professionals—it does not replace buyer judgment or existing ERP/accounting systems.

### LinkedIn Launch Announcement Draft (`Publish Only After Domain + Demo/Contact Funnel Are Live`)
```text
Manufacturing procurement teams don't struggle to type a Purchase Order into Tally or ERP.
They lose hours BEFORE the PO—reconciling 3 to 5 supplier quotes that show up in completely different formats.

Vendor A sends a PDF with "GST extra + Freight To-Pay."
Vendor B sends an Excel sheet where rates already include 18% GST.
Vendor C quotes per "Pack of 20" instead of per piece—or sends a quick WhatsApp message with an alternate material grade.

We built NORUS QUOTEFLOW to standardize that Pre-PO comparison workflow without forcing suppliers onto a portal or replacing your existing ERP:

1. Ingest PDF, Excel, CSV, image, or pasted WhatsApp/email quotes in one RFQ folder.
2. Verify numbers side-by-side against the source file—a hard arithmetic check flags Qty × Rate mismatches before anyone can mark a quote verified.
3. Normalize UOMs, freight, packing, and recoverable GST/VAT into Base Ex-Tax, Landed Cost, and Gross Payable.
4. Simulate split awards, document mandatory Non-L1 approvals, update Item Price Memory, and export a formula-backed Comparative Statement Excel or PDF for PO entry.

We're currently speaking with plant owners and purchase managers in India (especially valves, precision engineering, and machinery manufacturers) to test real RFQ edge cases.

Explore the sample walkthrough or request a fictional-data demo at: [Live Domain URL]

#Manufacturing #Procurement #SupplyChain #Purchasing #B2BSaaS
```

---

## 6. YouTube Channel & Video Description (`Prepared in Full — Record & Upload Manually`)

> Full 90-second storyboard, word-for-word narration script, thumbnail design brief, timestamps, and tags are documented in **[docs/YOUTUBE_DEMO_PACKAGE.md](YOUTUBE_DEMO_PACKAGE.md)**.

- **Channel Name:** `NORUS QUOTEFLOW` (Brand Account linked under authorized adult Google governance)
- **Video Title (`84` chars):** `NORUS QUOTEFLOW Demo: Compare Supplier PDF, Excel & WhatsApp Quotes by Landed Cost`
- **Video Description Summary:**
  > Walkthrough of NORUS QUOTEFLOW using fictional sample valve & flange data (`DEMO-RFQ-2026-101`). See how manufacturing buyers ingest mixed supplier formats, catch arithmetic mismatches before approval, normalize packs/freight/GST into landed cost, simulate split awards, and export a 4-sheet formula Excel Comparative Statement.
  >
  > Note: All vendor names and figures shown in this walkthrough (`Meridian Industrial Demo Works (Sample)`) are synthetic sample fixtures in `DEMO_MODE`. QUOTEFLOW is a Pre-PO decision-support tool requiring human buyer verification and exports Comparative Statements for PO release in existing Tally/ERP systems.

---

## 7. Hacker News / Show HN Draft (`Prepare Next` — Requires Frictionless Public Demo or Pushed Public Repo)

- **Title (`must start with Show HN:`):**  
  `Show HN: NORUS QUOTEFLOW – Pre-PO supplier quote normalization and math audit for factories`
- **Target URL:** Isolated public interactive `DEMO_MODE` sandbox URL (preferred) or pushed GitHub repository URL (`https://github.com/shivbhadrasingrana07-dotcom/NORUS-QUOTEFLOW`).
- **Maker Backstory Comment (Zero Marketing Fluff):**
```text
Hi HN, I built NORUS QUOTEFLOW after watching how small discrete manufacturers actually run supplier RFQ comparisons: someone collects 3–5 vendor quotes via PDF, Excel, and WhatsApp images, types them into a master spreadsheet, and hopes nobody broke a formula or missed "Freight Extra at actuals."

Technically, the interesting problem wasn't calling an LLM—it was refusing to trust the LLM output until deterministic backend rules pass:

1. Isolated Ingestion & Arithmetic Gate: PDFs/images/Excel (.xlsx via isolated child-process worker_threads/subprocess in spreadsheetWorker.mjs with ZIP-bomb/macro guards) are parsed into structured lines, then server-side arithmetic checks recompute `qty * rate - discount` (pre- and post-tax) within tolerance. If a vendor's printed total disagrees with their unit rate, the UI blocks `Mark Quote Verified` (422 on API) until a human reconciles it against the source PDF bbox or Excel cell coordinate.
2. Commercial & Tax Normalization (`server/normalization.ts`): Unwinds tax-inclusive vs. tax-exclusive pricing, converts vendor pack UOMs to BOM units, allocates freight/P&F pro-rata (or equal-split on FOC lines), separates creditable ITC/VAT from non-creditable tax, and keeps incomplete or missing-freight quotes out of L1 ranking automatically.
3. Multi-Tenant Postgres & Split Awards: Strict `organization_id` composite foreign keys (`0001_tenant_integrity.sql`), `FOR UPDATE` row locking on award approval/withdrawal, Kahan summation validation on line-level split awards, and Excel export with native formulas + spreadsheet formula-injection escaping.

The live sample link runs completely in-memory with deterministic offline fixtures (`DEMO_MODE`) so you can click through an intentional Excel math error and missing-freight quote without signing up or touching an LLM key.

Honest gaps: it stops at the approved Comparative Statement (no Tally/SAP/ERP sync yet), FX defaults use static estimates unless edited, and we're still calibrating live token cost before general launch. Would appreciate engineering or domain critique!
```

---

## 8. G2, Capterra, GetApp & Software Advice (`Defer Until Production Maturity`)

Manage centrally via **`my.G2` (`https://my.g2.com/`)** once GA custom domain, active support inbox, adult corporate entity, and `>= 5` verified manufacturing customers exist:
- **Exact Name:** `NORUS QUOTEFLOW`
- **Primary Categories:** `Procurement Software`, `Purchasing Software`, `RFQ Software` *(avoid unrelated Supply Chain Suite tags until post-PO features exist)*
- **Profile Copy:** Reuse Medium + Long descriptions and FAQ from `docs/MARKETPLACE_LISTING_PACKAGE.md`, include `Starter / Pro / Business` validated pricing (or updated pilot pricing), upload 5 UI screenshots + 90s demo video, and invite early customers neutrally without sentiment bias.
