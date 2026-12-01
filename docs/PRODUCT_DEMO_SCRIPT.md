# NORUS QUOTEFLOW — 7-Minute Product Demo Script

**Task:** Task 030 — Customer Acquisition & First Design Partner (Phase 5)  
**Target Duration:** `7 minutes`  
**Demo Dataset Rule:** Use **ONLY** fictional sample data inside `DEMO_MODE` (`Meridian Industrial Demo Works (Sample)`, `DEMO-RFQ-2026-101` — *"Sample Batch — SS316L Process Valves & Flange Hardware (Demo)"*). **Never** show real customer quotes or upload confidential prospect files during a demo.

---

## Pre-Demo Truthfulness Checklist (Mandatory Operator Rules)

Before sharing screen, verify you are ready to state these boundaries clearly and honestly:
1. **Demo Mode vs. Live AI Mode:** In `DEMO_MODE`, sample quotation parsing (`extractDemoQuotationOffline`) uses deterministic offline fixtures—not live Gemini API calls. Live authenticated production/staging accounts (`DEMO_MODE=false`) verify email first and run `@google/genai` (`gemini-4-hydrogen`), whose real-world extraction accuracy and token cost on arbitrary customer PDFs are **not yet measured in live staging (`tokenCostVerified: false`)**.
2. **Pre-PO Scope Only:** QUOTEFLOW does **not** automatically push Purchase Orders into TallyPrime, Busy, SAP, or Zoho; it outputs an approved Comparative Statement (`.xlsx` with formulas and Landscape A4 `.pdf`) for final PO entry in the buyer's accounting/ERP system.
3. **What Is Not Yet Built in the UI:** Backend organization extraction/storage quota limits exist (`GET /api/organization/usage`), **but no quota usage meter is currently displayed in the UI** (`OrganizationView` / `SettingsView`). Live subscription checkout/billing is also not yet active.
4. **No Fake Metrics:** Never cite unverified *"99% AI accuracy"* or *"80% time savings"* numbers. Describe what the software deterministically enforces (math gates, source linking, landed-cost math, audit trail).

---

## Pre-Call Setup (1 Minute Before Joining)

1. Open the isolated demo instance (`DEMO_MODE=true`) and confirm the yellow **`DEMO WORKSPACE · SAMPLE DATA`** indicator appears in the left sidebar (`Sidebar.tsx`).
2. Confirm you are inside **`RFQs & Quotes` -> `DEMO-RFQ-2026-101`** (if prior demo edits occurred, click **`Reset Demo Data`** first so the deliberate Excel math error and unverified email quote appear cleanly).
3. Keep zoom at `100%` or `110%` for clear screen-share readability.

---

## Minute-by-Minute 7-Minute Walkthrough

### 0:00 – 0:50 | Step 1 — Create RFQ & BOM (`RFQs & Quotes` -> `Overview & BOM`)
- **Where to click:** Start on `RFQs & Quotes`, point briefly to `+ New RFQ` (where buyers type lines or paste CSV/Excel rows), then open **`DEMO-RFQ-2026-101` -> `Overview & BOM`** tab.
- **What to show:**
  - 4-line valve & flange BOM (`SS316L Flanged Ball Valve DN50 PN40`, `M16 x 60mm Stud Bolt & Heavy Hex Nut`, `Spiral Wound PTFE Gasket`, `Bourdon Pressure Gauge`) with quantities, UOMs, and **`Last Paid / Target`** price memory benchmarks.
- **What to say:**
  > *"Everything shown here is fictional sample data. A buyer starts by creating an RFQ BOM—or pasting lines from Excel—along with delivery terms (`FOR Destination`) and deadline."*

### 0:50 – 1:40 | Step 2 — Zero-Login Supplier Invite & Multi-Format Quote Upload (`Upload Quotes`)
- **Where to click:** Point to the **`Zero-Login Supplier Invite`** box (`Copy Text` button) on `Overview & BOM`, then switch to the **`Upload Quotes`** tab.
- **What to show:**
  - Suppliers reply by email, WhatsApp, PDF, or Excel—no supplier portal signup required.
  - Show the upload form accepting PDF, Excel (`.xlsx`/`.csv`), WhatsApp images, or pasted email/WhatsApp text.
- **What to say:**
  > *"Your suppliers don't have to log into any portal. You copy the structured RFQ text into WhatsApp or email, and when they send back a PDF, an Excel sheet, a photo, or pasted text, you attach it under that supplier here."*
  > *(Transparency note if asked about AI:)* *"In this offline sample demo, extraction uses deterministic demo fixtures; in live pilot environments, verified accounts extract using Gemini AI while enforcing the exact same human-verification gates you are about to see."*

### 1:40 – 3:10 | Step 3 — Extract & Human-Verify Figures (`Extraction Review`)
- **Where to click:** Switch to the **`Extraction Review`** tab. Click **`Northstar Precision`** first (already verified with `Pack (20 pcs)` UOM conversion = `20` and PDF bounding-box highlights), then click **`Vanguard`** (`Vanguard_Demo_Commercial_Offer.xlsx` showing the red alert badge).
- **What to show:**
  1. Left 60% source pane (`Demo_Offer` spreadsheet / PDF preview / `Crestline_Demo_Email_Quote.txt`) synced with the right 40% structured editor.
  2. Point out the **`Arithmetic Verification Gate`** red banner on Vanguard Line 3 (`80 × 115 = 9,200`, while the vendor printed `10,400`) and show that **`Mark Quote Verified`** is **disabled** until resolved.
  3. Optionally fix Line 3 (`9200` or correct rate) to show the math gate clear, or switch to **`Crestline`** to show `Missing Freight Warning` (`Freight: Extra at actuals (To-Pay)`) and `alternate_spec` (`CF8M` instead of `SS316L`).
- **What to say:**
  > *"We never trust AI blindly. The source document sits on the left and the extracted numbers sit on the right. Here, Vanguard's Excel sheet says `80 × 115 = 10,400`, which is wrong by ₹1,200. QUOTEFLOW blocks you from verifying or ranking that quote until a human resolves the discrepancy."*

### 3:10 – 4:25 | Step 4 — Normalize Landed Costs (`Compare Matrix`)
- **Where to click:** Click **`Compare Matrix`** tab (or **`Verified — Open Matrix`**). Toggle between **`Base Ex-Tax`**, **`Landed Cost`**, and **`Gross Payable`**.
- **What to show:**
  - Explain how `Northstar` quoted `Pack (20 pcs)` at `₹980/pack` (`UOM Conversion Factor: 20` -> normalized to `₹49/pc`), `GST Extra` vs. `Vanguard`'s `GST Included` rates (`taxIncludedInRates: true`), and pro-rata allocation of freight + packing charges across lines.
  - Mention GST ITC treatment (`creditable` vs. non-creditable tax) and manual FX verification if foreign currencies are used.
- **What to say:**
  > *"Once quotes are verified, QUOTEFLOW normalizes UOMs like packs vs. pieces, strips or adds GST consistently, and allocates freight and packing proportionally so you can switch between `Base Ex-Tax`, `Landed Cost`, and `Gross Payable` without fighting Excel VLOOKUPs."*

### 4:25 – 5:25 | Step 5 — Compare Suppliers & Simulate Split Awards (`Compare Matrix`)
- **Where to click:** Stay in **`Compare Matrix`**. Toggle **`Discrepancies & UOM conversions only`**, click an item cell to inspect line math, then switch between **`Full Package L1/L2/L3`** and **`Split-Award Simulator`**.
- **What to show:**
  - Explain why incomplete (`REGRET / NOT QUOTED`), unverified, math-error, or freight-unconfirmed quotes are explicitly **excluded** from L1 eligibility rather than silently winning because lines were left blank.
  - Show how **`Split-Award Simulator`** lets a buyer pick best-verified supplier per line and see the blended landed total (`Proceed with Split Award`).
- **What to say:**
  > *"Notice a quote that skipped Line 4 (`REGRET`) or didn't confirm freight cannot accidentally look like L1. And if splitting an order across two suppliers saves money or lead time, you can simulate the split here."*

### 5:25 – 6:20 | Step 6 — Review Approvals & Justification Gates (`Approval & Export`)
- **Where to click:** Click **`Recommend Award`** (or switch to **`Approval & Export`** tab).
- **What to show:**
  - Point out **`Active Role`**, mandatory **`Award Justification`** whenever selecting Non-L1, unconfirmed-freight (`Acknowledge commercial exception`), or **`Alternate Specifications`** (`Accept alternate spec` checkbox).
  - Show **`Submit Award for Approval`**, then point out **`Approve Award & Update Price Memory`** and **`Return for Revision`** (plus **`Withdraw Pending Recommendation`**), and explain that approving automatically updates **`Item Price Memory`**.
- **What to say:**
  > *"When a buyer recommends a faster vendor who isn't L1, or accepts an alternate grade, QUOTEFLOW forces a written justification and explicit exception checkbox before the Owner or Approver can click `Approve Award & Update Price Memory`. Approving automatically updates your historical last-paid price benchmark."*

### 6:20 – 7:00 | Step 7 — Inspect Audit History & Export Comparative Statement (`CS Archive & Audit`)
- **Where to click:** Click **`Download Landscape A4 CS PDF`** / **`Download Multi-Sheet CS Excel (with Formulas)`** (or top-bar **`CS Excel`** / **`Export CS PDF`**), then click **`CS Archive & Audit`** in the left sidebar (`Sidebar.tsx`) and briefly show **`Item Price Memory`**.
- **What to show:**
  - 4-sheet Excel workbook (`Summary`, `Line_Matrix` with live formulas, `Exceptions`, `Audit_Log`) + Landscape A4 PDF ready for Tally/ERP PO creation or management filing.
  - Immutable audit trail recording extraction, human edits, verification, award recommendation, rejections, and final approval.
- **What to say & Closing Prompt:**
  > *"Every edit, verification, rejection, and approval stays in `CS Archive & Audit`, and you get a formula-backed Excel or A4 PDF Comparative Statement ready for PO entry in Tally or your ERP. Based on how your team compares quotes today—where would this fit, and where would it still fall short?"*
