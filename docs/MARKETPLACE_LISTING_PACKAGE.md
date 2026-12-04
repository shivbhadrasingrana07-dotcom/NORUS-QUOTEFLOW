# NORUS QUOTEFLOW — Master Marketplace Listing & Media Package

**Task:** Task 031 (Prepared) · Updated in Task 032 — Launch Asset Completion  
**Strict Accuracy Guarantee:** Every claim, capability, currency, tax regime, and workflow boundary below reflects **only code currently implemented** in the NORUS QUOTEFLOW repository (`server.ts`, `server/normalization.ts`, `server/geminiExtractor.ts`, `src/lib/ranking.ts`, `src/lib/awardValidation.ts`, `src/lib/exporters.ts`, `src/components/public/`, `src/db/schema.ts` — **21** PostgreSQL tables).  
**Positioning Rule:** Position NORUS QUOTEFLOW strictly as **procurement quotation intelligence and commercial decision software for manufacturing companies**—never as a generic AI chatbot and never claiming to replace procurement professionals.

---

## 1. Product Name & Taglines

- **Official Product Name:** `NORUS QUOTEFLOW` *(do not add slogan modifiers inside directory name fields such as G2)*
- **Primary Tagline (58 chars — fits Product Hunt 60-char cap):**  
  `Supplier quotation intelligence for manufacturing buyers`
- **Alternative Tagline (55 chars):**  
  `Turn messy vendor quotes into verified landed costs`
- **One-Line Category Summary (98 chars):**  
  `Pre-PO supplier quote extraction, landed-cost normalization, and award audit software for SMEs.`

---

## 2. Short & Long Descriptions

### Short Description (`<= 160` characters — Meta / Directory Summary)
> Turn supplier PDFs, Excel sheets, emails, and WhatsApp quotes into audit-verified landed-cost comparisons and approval-ready Comparative Statements.

### Medium Description (`~300` characters — SaaSHub / BetaList / Profiles)
> NORUS QUOTEFLOW is Pre-PO supplier quotation intelligence software for manufacturing procurement teams. Collect vendor quotes across PDF, Excel, CSV, images, email, or WhatsApp, catch arithmetic and UOM errors before sign-off, normalize freight and GST/VAT into net landed cost, and export formula-backed Comparative Statements.

### Long Description (Directory Profile / Product Overview)
> Manufacturing purchasing teams do not lose hours issuing Purchase Orders—they lose hours *before* the PO, manually re-keying mismatched supplier PDFs, multi-tab spreadsheets, scanned images, and WhatsApp messages into fragile Excel comparison sheets.
>
> **NORUS QUOTEFLOW** standardizes that Pre-PO evaluation workflow inside isolated organization workspaces:
> - **Zero-Login Supplier Input:** Suppliers keep replying via email, WhatsApp, PDF, or Excel—no supplier portal onboarding required.
> - **AI-Assisted Extraction with Mandatory Human Verification:** Authenticated workspaces extract header charges and line items into a split-screen review workbench (`Source Document` on the left, `Structured Editor` on the right). A deterministic server-side Arithmetic Verification Gate blocks verification whenever a vendor's printed line total conflicts with `Qty × Rate - Discount`.
> - **True Net Landed-Cost Normalization:** Convert supplier pack/box units to your BOM unit, unwind tax-inclusive vs. tax-exclusive unit prices, factor recoverable vs. non-recoverable taxes (`INDIA_GST`, `UK_VAT`, `US_TAX`, `NONE`), allocate freight and packing proportionally, and convert currencies into a single `Base Ex-Tax`, `Landed Cost`, and `Gross Payable` comparison matrix.
> - **Controlled Approval & Price Memory:** Rank verified, 100%-complete quotes (`L1/L2/L3`) or run line-level split-award simulations, enforce written justifications for Non-L1, unconfirmed-freight, or alternate-specification awards, lock approved quotes against silent edits, update Item Price Memory automatically, and export 4-sheet formula-backed Excel workbooks and Landscape A4 PDFs for PO entry in your existing accounting or ERP software.
>
> *Scope note: NORUS QUOTEFLOW assists and enforces human procurement controls—it does not replace buyer judgment, generate automated ERP POs, or replace accounting/inventory systems.*

---

## 3. Problem Statement

Small and medium manufacturers regularly collect 3–5 competing supplier quotations per RFQ across inconsistent formats (PDF letterheads, `.xlsx` sheets, WhatsApp photos, and inline email tables). Comparing only base unit prices misses hidden cost drivers: differing units of measure (`Pack of 20` vs. `Pcs`), `GST Inclusive` vs. `GST Extra` rates, omitted or `To-Pay` freight, packing/crating fees, partial BOM coverage (`Regret / Not Quoted`), and vendor arithmetic errors. Re-keying this data into manual Excel Comparative Statements consumes buyer hours, breaks formulas, leaves weak non-L1 justification records, and loses historical last-paid price memory across staff changes.

---

## 4. Target Customer Profiles

- **Primary Wedge (India & English-Speaking Global SMEs):** Discrete manufacturing companies (`25–250` employees) across **Valves & Pumps**, **Precision Engineering**, **Industrial Machinery**, **Auto Components**, and **Fabrication & Machining**.
- **Core Buyer Roles (`5-Role RBAC`):**
  - **Purchase Manager / Buyer (`buyer` / `admin`):** Creates BOM RFQs, ingests multi-format supplier quotes, reconciles discrepancies, and prepares single-package or split-award recommendations.
  - **Managing Director / Plant Head / Approver (`approver` / `owner`):** Reviews clean landed-cost comparisons, reads mandatory non-L1 / exception justifications, and approves or returns recommendations for revision.
  - **Finance / Audit Reviewer (`viewer` / `approver`):** Inspects GST/VAT recovery math, immutable award snapshots, and exported Excel/PDF Comparative Statements.

---

## 5. Evidence-Backed Feature Descriptions & Differentiators

### Verified Capabilities (`100%` Code-Grounded)
1. **Multi-Format Quote Ingestion:** Upload PDF, Excel (`.xlsx`, `.csv`, UTF-8 `.xls`), PNG/JPG/WEBP images (up to 25 MB, magic-byte validated), or pasted email/WhatsApp text (`server/fileSecurity.ts`, `server/spreadsheetWorker.mjs`). Legacy binary `.xls` returns clear conversion guidance (`415`).
2. **Deterministic Arithmetic Verification Gate:** Computes `Qty × Rate - Discount` (pre-tax & post-tax) server-side; blocks `Mark Quote Verified` (`422`) until every line discrepancy is reconciled against the source preview (`ExtractionReviewPane.tsx`).
3. **Side-by-Side Source Traceability:** Links line/header values to private signed PDF/image views or exact spreadsheet coordinates (`Demo_Offer!E4:F4`).
4. **Landed-Cost & Tax Normalization Engine (`server/normalization.ts`):** Handles UOM multipliers, tax-inclusive unwinding, creditable ITC/VAT vs. non-creditable tax, pro-rata freight/P&F/discount allocation (with FOC equal-split fallback), and editable FX conversion rates.
5. **L1 Ranking & Split-Award Simulator (`src/lib/ranking.ts`, `ComparisonMatrixPane.tsx`):** Excludes incomplete, short-quantity, unverified, math-error, or freight-unconfirmed quotes from L1 package ranking; enables per-line split-award optimization using exact Kahan summation (`src/lib/awardValidation.ts`).
6. **Approval Governance & Item Price Memory (`RfqWorkspace.tsx`):** Supports `Submit` -> `Withdraw` / `Return for Revision` / `Approve`, requires written justification for Non-L1/exceptions, locks awarded quotes (`409 Conflict`), and updates Item Price Memory (`catalog_items`).
7. **Audit-Ready Exports (`src/lib/exporters.ts`):** Generates Landscape A4 Comparative Statement PDFs and 4-sheet Excel workbooks (`Summary`, `Line_Matrix` with live formulas, `Exceptions`, `Audit_Log`) with formula-injection sanitization.

### Three Key Differentiators (Evidence-Backed)
1. **Arithmetic & Verification Gate Before Ranking:** Unlike generic OCR or passive file attachments, QUOTEFLOW refuses to verify or rank a supplier quote containing line-item math errors or unconfirmed freight terms.
2. **Pre-PO Commercial Normalization Built for Messy Industrial Quotes:** Normalizes packs-vs-pieces, GST/VAT creditability, and freight/P&F allocation natively without brittle Excel macros.
3. **Zero Supplier Portal & Zero ERP Rip-and-Replace:** Works alongside suppliers' existing email/WhatsApp habits and exports clean Comparative Statements for PO release in TallyPrime, Busy, Zoho Books, or existing ERPs.

### Explicit Current Limitations (Do Not Overstate)
- **Pre-PO Only:** Does **not** issue automated POs, track GRN/inventory, or sync via API with Tally/SAP/Odoo today.
- **No Self-Serve Supplier Bidding Portal:** Buyers upload quotes received from suppliers.
- **No Live FX Feed / Server-Enforced Seat Caps / Online Checkout Yet:** FX rates default to editable reference estimates; extraction, token, and storage usage meters (`UsageQuotaPanel.tsx`) and `429` enforcement are live, while per-plan seat caps and online subscription checkout are not yet active.
- **No SOC 2 / ISO 27001 Certification:** Do not claim third-party security certifications.

---

## 6. Core Use Cases

1. **Multi-Format BOM Comparison:** Turn 1 PDF quote, 1 Excel price sheet, and 1 pasted WhatsApp quote for a multi-line valve/machining RFQ into a single verified Comparative Statement.
2. **Preventing Hidden Freight & Tax Awards:** Catch a vendor whose "lowest" rate omits freight (`To-Pay`) or hides `18% GST extra` vs. a competitor quoting `GST included`.
3. **Defending Non-L1 or Split Awards to Management:** Document why an award goes to a faster-delivery L2 supplier—or is split across two vendors—and preserve the signed rationale for ISO/internal audits.

---

## 7. Pricing Presentation (Explicitly Marked Unvalidated `[UNVALIDATED HYPOTHESIS]`)

> **Mandatory Disclosure on All Public Listings:** All prices, international USD equivalents, and monthly quota thresholds below are **unvalidated early-access hypotheses** (`isUnvalidatedHypothesis: true`, `tokenCostVerified: false`) subject to live pilot validation and real Gemini token-cost measurement (`docs/PRICING_VALIDATION_PLAN.md`, `docs/UNIT_ECONOMICS_VALIDATION.md`). Self-serve online checkout is **not yet active**.

| Plan Hypothesis | Proposed Monthly Price (India Hypothesis — Unvalidated) | AI Extractions / Month | Private Storage | Target Fit |
| :--- | :---: | :---: | :---: | :--- |
| **Starter** `[UNVALIDATED]` | `₹2,999 / month` *(unvalidated est. ~$35–$49 intl hypothesis)* | `60` | `5 GiB` | Single-plant small machine shop / engineering unit |
| **Pro** `[UNVALIDATED]` | `₹7,999 / month` *(unvalidated est. ~$99–$119 intl hypothesis)* | `250` | `25 GiB` | Active SME manufacturer with buyer + approver workflow |
| **Business** `[UNVALIDATED]` | `₹18,999 / month` *(unvalidated est. ~$225–$249 intl hypothesis)* | `800` | `100 GiB` | High-volume or multi-plant procurement team |

*(Controlled 14-day assisted evaluation pilots are `$0` / `₹0` once staging/governance gates pass.)*

---

## 8. Marketplace Buyer FAQ

1. **Does QUOTEFLOW replace our procurement team?** No. QUOTEFLOW eliminates manual re-keying and arithmetic/normalization drudgery while enforcing mandatory human verification (`Mark Quote Verified`) and human management approval before any award is finalized.
2. **Do our suppliers need to create accounts?** No. Suppliers keep sending PDFs, Excel sheets, images, emails, or WhatsApp messages. You can copy ready-made RFQ invite text straight from QUOTEFLOW.
3. **Does it push POs directly into Tally or SAP?** Not today. QUOTEFLOW is focused strictly on Pre-PO comparison and approval, exporting formula-driven 4-sheet Excel and A4 PDF Comparative Statements for your team to issue the PO in Tally/ERP.
4. **Can we trust AI numbers without checking?** Never blindly—which is why QUOTEFLOW places the original document side-by-side with extracted rows and blocks verification whenever line math fails or freight terms are unconfirmed.
5. **What security certifications do you hold?** We use tenant-scoped PostgreSQL isolation, `scrypt` / Google auth, `HttpOnly` CSRF-protected sessions, and private S3/R2 signed URLs, and we **do not** claim SOC 2 or ISO 27001 certification at this stage.

---

## 9. Demo Video Storyboard (`90 Seconds` — Strictly `DEMO_MODE` Fictional Data)

> Full production script, exact UI clicks, thumbnail brief, chapters, and disclosure block are maintained in **[docs/YOUTUBE_DEMO_PACKAGE.md](YOUTUBE_DEMO_PACKAGE.md)**.

| Time | Screen / Action (`DEMO-RFQ-2026-101`) | Voiceover / On-Screen Caption |
| :---: | :--- | :--- |
| **0:00–0:12** | Show side-by-side clutter: PDF (`Northstar_Demo`), `.xlsx` (`Vanguard`), and WhatsApp/Email text (`Crestline`) -> switch to `NORUS QUOTEFLOW` `Overview & BOM`. | *"Manufacturing buyers waste hours turning PDFs, Excel files, and WhatsApp quotes into an approval sheet. Here's how NORUS QUOTEFLOW structures Pre-PO comparisons using sample data."* |
| **0:12–0:32** | Open `Extraction Review` on `Vanguard_Demo_Commercial_Offer.xlsx` -> highlight red `Arithmetic Verification Gate` (`80 × 115 != 10,400`) and disabled `Mark Quote Verified` button; fix line & verify. | *"Instead of blindly trusting AI extraction, QUOTEFLOW links each field to its source cell or PDF highlight and blocks verification when supplier math doesn't add up."* |
| **0:32–0:52** | Open `Compare Matrix` -> toggle `Base Ex-Tax` vs `Landed Cost` vs `Gross Payable` -> show `Pack (20 pcs)` normalized to per-piece + freight/P&F/GST ITC + excluded incomplete quote (`REGRET`). | *"Different units, GST-included vs. extra rates, freight, and incomplete bids are normalized automatically—keeping incomplete quotes out of L1."* |
| **0:52–1:10** | Toggle `Split-Award Simulator` -> click `Proceed with Split Award` -> show `Approval & Export` mandatory Non-L1 / alternate-spec checkboxes + `Approve Award & Update Price Memory`. | *"Simulate split awards, record mandatory Non-L1 justifications, and capture Approver sign-off that updates Item Price Memory."* |
| **1:10–1:30** | Click `Download Multi-Sheet CS Excel (with Formulas)` + `CS Archive & Audit` view + closing end-card (`norus...` domain once live). | *"Export a formula-backed Excel or A4 PDF Comparative Statement for PO entry in Tally or ERP, with every edit logged."* |

---

## 10. Screenshot & Media Gallery Checklist

Capture cleanly at `1440×900` (`1x`/`2x` crisp PNG, `DEMO_MODE=true` sample data only — never real user data):
1. **Hero / Matrix Shot:** `Compare Matrix` on `DEMO-RFQ-2026-101` showing `L1` verified vs. `Excluded` incomplete quote and `Base / Landed / Gross` toggle.
2. **Arithmetic Gate Shot:** `Extraction Review` split-screen on `Vanguard_Demo_Commercial_Offer.xlsx` clearly showing source spreadsheet + red `Arithmetic Verification Gate` alert.
3. **PDF Source Trace Shot:** `Extraction Review` on `Northstar_Demo_Quote_NSQ-401.pdf` showing `Pack (20 pcs)` conversion (`Factor: 20`).
4. **Split-Award & Approval Shot:** `Approval & Export` tab showing mandatory justification / alternate-spec acceptance checkboxes and `Approve Award & Update Price Memory`.
5. **Audit & Export Shot:** `CS Archive & Audit` screen + clean preview of the generated 4-sheet Excel `Line_Matrix` and Landscape A4 PDF.
6. **Square App Icon (`512×512` PNG / SVG):** Clean geometric `NQ` / industrial navy (`#0F4C81`) + crisp white vector mark with zero tiny text.
