# NORUS QUOTEFLOW — Ideal Customer Profile (ICP)

**Task:** Task 030 — Customer Acquisition & First Design Partner (Phase 1)  
**Product:** NORUS QUOTEFLOW (Pre-PO Supplier Quotation Intelligence & Procurement Decision Software)  
**Validation Status:** `HYPOTHESIS STAGE` — `0` live customer discovery calls completed to date. All pain-point assumptions below must be tested and scored using `docs/CUSTOMER_DISCOVERY_GUIDE.md` before locking final GTM positioning.

---

## 1. Product-to-Segment Fit Anchor (What QUOTEFLOW Actually Solves Today)

Based on the verified engineering baseline (`server/normalization.ts`, `server/geminiExtractor.ts`, `src/components/ExtractionReviewPane.tsx`, `src/components/ComparisonMatrixPane.tsx`, `src/components/RfqWorkspace.tsx`, `src/lib/exporters.ts`), NORUS QUOTEFLOW delivers value specifically when a manufacturing buyer faces **pre-PO quotation comparison friction**:

1. **Multi-format incoming supplier quotes:** Suppliers reply via PDF attachments, `.xlsx`/`.csv` spreadsheets, scanned/WhatsApp quote images, or unstructured email/WhatsApp text rather than logging into a buyer portal.
2. **Apples-to-oranges commercial traps:** One vendor quotes ex-works + `18% GST extra` + `Freight To-Pay`; a second quotes `GST inclusive` + lump-sum `Packing & Crating`; a third quotes per `Pack (20 pcs)` instead of per `Pcs` or quotes an `alternate grade`.
3. **Human-verified arithmetic & audit trail:** Every extracted line requires arithmetic validation (`Qty × Rate` check), side-by-side source trace inspection, and deterministic normalization into `Base Ex-Tax`, `Landed Cost` (creditable ITC vs. non-creditable tax + pro-rata freight/P&F/FX), and `Gross Payable`.
4. **Controlled award sign-off:** Buyer prepares package or line-level split awards, documents mandatory non-L1 / missing-freight / alternate-spec justifications, obtains Owner/Approver sign-off, updates Item Price Memory, and exports a multi-sheet Comparative Statement Excel (with formulas) or A4 Landscape PDF for PO entry in Tally/ERP.

**What QUOTEFLOW intentionally does NOT do today:** It does **not** send automated ERP POs into Tally/SAP, track shop-floor inventory/WIP, run vendor self-service portals, or manage accounts payable invoicing. Companies whose primary pain is post-PO billing or shop-floor MRP—not pre-PO quotation comparison—are a poor initial fit.

---

## 2. Evaluation of Target Manufacturing Categories

All six manufacturing categories below were evaluated against QUOTEFLOW's Pre-PO capabilities. Because zero discovery interviews have occurred yet, every operational assumption is marked **[HYPOTHESIS]** alongside explicit **Missing Evidence**.

| # | Category | Fit Tier | Suitability Rationale | Likely RFQ & Quote Complexity **[HYPOTHESIS]** | Missing Evidence (Must Validate in Discovery) |
| :---: | :--- | :---: | :--- | :--- | :--- |
| **1** | **Valves and Pumps** | **Tier 1 (Primary Wedge)** | High SKU diversity across SS316/CF8M castings, fasteners, PTFE gaskets, actuators, pressure gauges, and machined stems. Strong alignment with GST ITC normalization, alternate-grade flagging, and split awards. | Medium–High: 5–25 line BOMs; frequent `alternate_spec` material grades, freight/crating extras, and `Nos` vs `Set`/`Pack` differences. | Actual weekly count of non-standard RFQs vs. repeat annual rate-contract orders; whether Tally/Busy alone suffices today. |
| **2** | **Precision Engineering** | **Tier 1 (Primary Wedge)** | Job-shop and CNC component manufacturers regularly source raw bars/billets, carbide tooling, inserts, surface treatments, gauges, and bought-out hardware from fragmented local vendors sending PDF/WhatsApp quotes. | Medium–High: Tight tolerance/grade matching, job-work + material breakups, urgent lead-time trade-offs (non-L1 awards), UOM conversions (`kg` vs `pcs`/`bar`). | Whether precision shops compare 3+ quotes per RFQ or mostly rely on 1 trusted vendor without formal Comparative Statements. |
| **3** | **Industrial Machinery** | **Tier 1B (Strong Secondary)** | Machine builders assemble multi-component BOMs (motors, gearboxes, bearings, pneumatic valves, fabricated frames, electrical panels) where split-award optimization and MD/owner sign-off on high-value BOMs are critical. | High: Large 10–60 line project BOMs, partial vendor coverage (`REGRET / NOT QUOTED` lines), long lead times, advance vs. credit payment terms. | Cycle frequency—whether project RFQs happen weekly or only 1–2 times per quarter (which could reduce weekly active usage). |
| **4** | **Auto Components** | **Tier 2** | High technical discipline and audit sensitivity (ISO/IATF vendor traceability), multi-tier sub-component & consumable purchasing (packaging, tooling, fasteners, forgings). | Medium: Mix of repeat scheduled POs (low fit) and new-part tooling/MRO/indirect RFQs (high fit). | What share of spend is locked under OEM/annual rate contracts versus spot/new-part multi-vendor RFQs. |
| **5** | **Fabrication and Machining** | **Tier 2** | Heavy fabricators quote custom plate, pipe, structural steel, welding consumables, bought-out flanges, and outsourced machining where freight, weight-to-piece UOMs, and delivery schedules swing landed cost. | Medium: Fewer line items per RFQ, heavy sensitivity to freight/transport charges, steel weight/kg vs. piece conversions, and urgency. | Whether procurement decisions are made purely over phone calls in 5 minutes without written quotes or Comparative Statements. |
| **6** | **Industrial Components** *(e.g., Brass Parts, Fasteners, Seals)* | **Tier 2–3** | High-volume component makers (e.g., Jamnagar brass cluster) buy raw metal rods/scrap, plating chemicals, tooling, and packaging. Commodity metal rates change rapidly, creating frequent spot quotes. | Low–Medium: Often 1–5 lines per inquiry; high sensitivity to commodity rates, credit terms, and GST input credit, less multi-line BOM complexity. | Whether raw-material spot buying relies on verbal WhatsApp rate updates too fast/informal for structured RFQ upload workflows. |

---

## 3. Initial Beachhead ICP Definition (Design Partner #1 Profile)

Prioritize **SME manufacturing companies in Gujarat industrial clusters** (starting with **Rajkot, Ahmedabad, Vadodara, Jamnagar, and Morbi**) matching these operational criteria:

### Firmographic Criteria
- **Company Size:** **25 to 250 employees** (large enough to have dedicated buying + management approval separation; small enough that owners/purchase leads feel spreadsheet chaos personally and have no SAP Ariba/Coupa).
- **Geography:** India (initial design partner outreach focused in Gujarat GIDC estates: Metoda/Lodhika, Rakhial, Makarpura/Waghodia, Shankar Tekri, Morbi 8-A NH) with standard `INR` + `INDIA_GST` configuration.
- **Sector Focus (First 10 Calls):** Start with **Valves & Pumps**, **Precision Engineering**, and **Industrial Machinery** manufacturers before expanding into Auto Components and Fabrication.

### Behavioral & Workflow Triggers **[HYPOTHESIS — Verify on Call]**
- Issues at least **3–10 multi-line RFQs per month** (or 2+ per week) across direct BOM components, machined parts, valves/fittings, or MRO/tooling.
- Receives **3–5 supplier quotations per RFQ** in mixed formats (PDF letterheads, Excel sheets, WhatsApp images/text).
- Currently builds manual **Excel Comparative Statements (CS)** or reviews forwarded PDFs/emails before taking a printout/WhatsApp summary to the **Director / MD / Plant Head** for PO sign-off.
- Uses **TallyPrime, Busy, Zoho Books, or basic ERP** for accounting/PO release—where quotation comparison itself happens *outside* the ERP in spreadsheets.

### Buying & Decision Committee
1. **Day-to-Day User / Champion:** Purchase Manager, Sourcing Engineer, Senior Buyer, or Commercial Executive (feels the pain of re-keying quotes, checking math, normalizing freight/GST, and defending non-L1 recommendations).
2. **Approver / Economic Buyer:** Managing Director, Proprietor/Partner, Plant Head, or Procurement Head (cares about preventing overpaying, spotting hidden freight/tax errors, faster approvals, and audit records).

---

## 4. Disqualification Criteria (Who NOT to Pursue as Design Partner #1)

Avoid spending limited pilot capacity on companies with these traits:
- **Single-line commodity traders** buying 1 standard item from 1 fixed supplier via verbal phone rates.
- **100% OEM rate-contract shops** where customer-nominated prices leave zero multi-quote supplier comparison work.
- **Micro-shops (<10 staff)** where the owner places 1–2 casual orders per week without written supplier quotations or comparison records.
- **Large enterprises (>500 staff)** requiring deep bi-directional SAP/Oracle ERP integration, custom SSO/SAML, or multi-month IT security procurement committees before testing.
- **Prospects expecting full PO generation, inventory/GRN, or Tally API sync on Day 1** (would misalign expectations with QUOTEFLOW's Pre-PO scope).

---

## 5. Evidence Gaps Task 030 Discovery Must Answer First

Before finalizing pricing tiers or building automated workflows, the first 5–10 discovery calls must empirically verify:
1. How many **written** supplier quotations per week actually require side-by-side comparison vs. quick verbal rate checks?
2. How frequently do buyers get burned by **unit-of-measure, freight, packing, or GST-inclusive vs. extra** errors in supplier quotes?
3. Who actually signs off on POs (`Owner/MD` vs. `Purchase Manager`), and do they require a formal Comparative Statement (`CS`) PDF/Excel?
4. What is the **perceived monthly monetary value** of saving buyer hours and catching quoting discrepancies?
