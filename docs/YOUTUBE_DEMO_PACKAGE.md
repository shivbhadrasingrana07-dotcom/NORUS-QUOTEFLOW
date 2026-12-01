# NORUS QUOTEFLOW — YouTube Product Demo Launch Package

**Task:** Task 032 — Owned Distribution Channels & Launch Asset Completion  
**Recording Environment:** Isolated Local / Sandbox `DEMO_MODE=true` **ONLY**  
**Strict Data Rule:** Record **100% synthetic sample data** (`Meridian Industrial Demo Works (Sample)` and `DEMO-RFQ-2026-101`). Never display real customer workspaces, real vendor documents, API keys, `.env` files, or Cloud SQL consoles on camera.

---

## 1. Mandatory Pre-Recording Disclosure & Hygiene Checklist

- [ ] Verify header banner visibly shows `DEMO MODE` / `Meridian Industrial Demo Works (Sample)` (`NODE_ENV=development`, `DEMO_MODE=true`).
- [ ] Reset demo session cleanly before recording (`Refresh` / fresh browser profile at `1440×900` or `1920×1080` scaled cleanly at `110%` browser zoom so table typography stays razor-sharp).
- [ ] Hide browser bookmarks bar, developer console, personal tabs, and OS notifications.
- [ ] Keep narration strictly grounded in verified product behavior—never cite unverified `% AI accuracy`, `hours saved` claims without a measured baseline, live Tally/SAP integration, or SOC 2 certifications.

---

## 2. Exact 90-Second Storyboard (`DEMO-RFQ-2026-101`)

| Segment | Time | Screen & Exact UI Click Sequence | Visual Callout / Zoom |
| :--- | :---: | :--- | :--- |
| **1. Hook & Problem** | `0:00 – 0:12` | Start on `Dashboard` (`Pre-PO Quotation Command Center`) showing `Meridian Industrial Demo Works (Sample)`. Briefly pan/show the 3 incoming vendor formats side-by-side (`Northstar_Demo_Quote_NSQ-401.pdf`, `Vanguard_Demo_Commercial_Offer.xlsx`, `Crestline_Demo_Email_Quote.txt`), then click `DEMO-RFQ-2026-101` (`Sample Batch — SS316L Process Valves & Flange Hardware (Demo)`) -> `Overview & BOM`. | Lower-third banner: **`Synthetic Sample Data (DEMO_MODE)`**. Highlight 4 BOM lines (`DEMO-VLV-316`, `DEMO-BLT-M16`, `DEMO-GSK-PTFE`, `DEMO-GAU-160`). |
| **2. Arithmetic Gate & Source Trace** | `0:12 – 0:32` | Click tab **`Extraction Review`**. Select **`Vanguard Fasteners & Hardware (Demo)`** (`Vanguard_Demo_Commercial_Offer.xlsx`). Point mouse at the red **`Arithmetic Verification Gate`** alert and disabled **`Mark Quote Verified`** button. Click Line 3 (`Spiral Wound PTFE Gasket DN50`, `80 × 115`) showing `Demo_Offer!E4:F4` (`10,400` printed vs. `9,200` expected) and Line 4 (`REGRET / NOT QUOTED`). Correct Line 3 total to `9200` and click **`Mark Quote Verified`**. | Zoom on `Demo_Offer!E4:F4` spreadsheet trace on the left + red arithmetic banner on the right -> green verified state after correction. |
| **3. UOM, Tax & Landed-Cost Matrix** | `0:32 – 0:52` | Click **`Crestline Fluid Controls (Demo)`** briefly to show the pasted email quote (`CF8M Alternate Grade` badge + missing freight `To-Pay` flag), then click tab **`Compare Matrix`**. Toggle between **`Base Ex-Tax`**, **`Landed Cost`**, and **`Gross Payable`**. Hover/point to **`Northstar Precision CNC (Demo)`** Line 2 (`Pack (20 pcs)` -> normalized per-piece rate) and show Vanguard marked ineligible for single-package `L1` due to incomplete BOM (`REGRET`). | Highlight `Base Ex-Tax` vs. `Landed Cost` shift (`freight + packing + 18% GST ITC`) and clean `L1` vs. `Excluded` badge logic. |
| **4. Split-Award & Approval Governance** | `0:52 – 1:10` | Toggle **`Split-Award Simulator`** on in `Compare Matrix`, assign optimal verified lines across suppliers, and click **`Proceed with Split Award`**. On tab **`Approval & Export`**, point to the mandatory rationale field (for Non-L1 / alternate-grade / commercial exceptions) and **`Approve Award & Update Price Memory`** button. | Call out: **Mandatory human justification & audit log lock before PO handoff**. |
| **5. Audit Exports & Honest Scope Close** | `1:10 – 1:30` | Click **`Download Multi-Sheet CS Excel (with Formulas)`** (flash clean preview of `Summary` / `Line_Matrix` / `Exceptions` / `Audit_Log`) or **`Download A4 PDF`**, then briefly click **`CS Archive & Audit`** (`DEMO-RFQ-2026-100`). End on clean title card (`NORUS QUOTEFLOW` + repository / website placeholder). | End-card caption: **`Pre-PO Comparative Statements for Manufacturing Teams · Try Sample Mode Locally`**. |

---

## 3. Complete Word-for-Word Narration Script (~220 Words · `~90 Seconds`)

> **[0:00 – 0:12]**  
> "Manufacturing buyers don't lose hours typing Purchase Orders into Tally or an ERP. They lose hours *before* the PO—turning messy supplier PDFs, Excel sheets, and email or WhatsApp quotes into a clean comparison. Here is **NORUS QUOTEFLOW**, running in its built-in fictional sample workspace."
>
> **[0:12 – 0:32]**  
> "In **DEMO-RFQ-2026-101**, we have four valve and flange items quoted in completely different formats. Opening **Vanguard's** Excel offer in **Extraction Review**, QUOTEFLOW links every number back to the source sheet cell—and stops verification with a hard **Arithmetic Verification Gate** because Line 3 prints `10,400` when `80 × 115` is `9,200`. Once a buyer reconciles the error against the source file, the quote can be verified."
>
> **[0:32 – 0:52]**  
> "Next, in **Compare Matrix**, QUOTEFLOW normalizes units of measure—converting **Northstar's** `Pack of 20` bolts directly to a per-piece rate—unwinds GST-included versus GST-extra pricing, allocates packing and freight proportionally, and automatically excludes incomplete or unconfirmed-freight quotes from **L1** ranking."
>
> **[0:52 – 1:10]**  
> "Need to split an order across two suppliers? The **Split-Award Simulator** calculates package totals accurately and moves straight to **Approval & Export**, where Non-L1, alternate-grade, or commercial exceptions require a written justification before sign-off."
>
> **[1:10 – 1:30]**  
> "Finally, export a **4-sheet formula-driven Excel workbook** or **Landscape A4 PDF Comparative Statement**—with every edit recorded in **CS Archive & Audit**—ready for your team to raise the final PO in your existing accounting or ERP software."

---

## 4. Video Metadata (Copy-Ready for YouTube Studio)

### Recommended Video Title (`84` chars — clear, searchable, factual)
`NORUS QUOTEFLOW Demo: Compare Supplier PDF, Excel & WhatsApp Quotes by Landed Cost`

*(Alternative short title `69` chars: `NORUS QUOTEFLOW: Pre-PO Supplier Quote Comparison Demo (Sample RFQ)`)*

### Copy-Ready Video Description
```text
90-second product walkthrough of NORUS QUOTEFLOW using fictional sample valve & flange procurement data (DEMO-RFQ-2026-101).

NORUS QUOTEFLOW is Pre-PO supplier quotation intelligence and procurement decision software for small and medium manufacturing teams. Instead of forcing suppliers onto a vendor portal or manually copying PDFs, Excel files, and WhatsApp quotes into fragile spreadsheets, buyers can:
• Ingest mixed vendor formats (PDF, .xlsx, CSV, images, email/WhatsApp text)
• Audit extracted rows side-by-side against source document highlights & Excel cells
• Block sign-off when supplier line math fails (Qty × Rate - Discount check)
• Normalize Pack-vs-Piece UOMs, GST/VAT creditability, freight, packing & FX into Landed Cost
• Simulate Split Awards with mandatory Non-L1 & alternate-spec justifications
• Export 4-sheet formula-backed Excel workbooks and Landscape A4 PDF Comparative Statements

Chapters:
0:00 Problem & Sample RFQ Setup (DEMO-RFQ-2026-101)
0:12 Arithmetic Verification Gate & Source Cell Traceability
0:32 UOM, GST & Landed-Cost Comparison Matrix
0:50 Split-Award Simulator & Mandatory Approval Governance
1:10 4-Sheet Formula Excel Export & Audit Trail
1:20 Scope & How to Explore Locally

Important Disclosures:
• All companies, part codes, prices, and documents shown in this video (including "Meridian Industrial Demo Works (Sample)") are 100% synthetic sample fixtures generated in DEMO_MODE.
• NORUS QUOTEFLOW is a Pre-PO evaluation and decision-support tool requiring human verification; it does not replace procurement teams or push automated POs into Tally, SAP, or ERPs today.
• Repository: https://github.com/shivbhadrasingrana07-dotcom/NORUS-QUOTEFLOW
```

*(Add the live custom domain link at the top of the description once `APP_URL` is deployed.)*

---

## 5. Thumbnail Design Brief (`1280 × 720` PNG)

- **Layout:** Clean two-panel industrial SaaS look on crisp white/slate background (`#F8FAFC`) with deep industrial navy (`#0F4C81`) header accents and subtle high-contrast alert highlights (amber/red gate badge).
- **Left Half (`~40%` width):** Bold, maximum **4-word** headline in clean sans-serif:  
  **`Fix Messy Vendor Quotes`**  
  Sub-label below in smaller pill-free dark slate text: `PDF · Excel · WhatsApp -> Landed Cost`
- **Right Half (`~60%` width):** Crisp UI crop of `Compare Matrix` or `Extraction Review` showing `Base Ex-Tax` vs. `Landed Cost` columns and the **`Arithmetic Verification Gate`** alert box (`Qty × Rate` check)—no tiny unreadable text.
- **Strictly Avoid:** Clickbait arrows, fake `% saved` numbers (`"Save 22%!"`), stock photos of smiling people, or cluttered multi-line paragraphs.

---

## 6. Suggested YouTube Tags (`<= 500` chars total)

```text
supplier quotation comparison, procurement software manufacturing, comparative statement excel, rfq management software, landed cost calculator, pre po procurement, vendor quote comparison, manufacturing purchasing tool, norus quoteflow, bom rfq comparison
```

---

## 7. Remaining Manual Production Steps (Cannot Be Executed From Code Sandbox)

1. Run `npm run dev` locally (`DEMO_MODE=true`), capture clean `1080p` screen recording (`OBS` / `Screen Studio` / `Loom`) following Section 2.
2. Record dry voiceover using Section 3 script and edit cleanly to ~90 seconds (`16:9`, `1920×1080`).
3. Design `1280×720` thumbnail following Section 5.
4. Create/verify Brand Account channel under authorized Google/adult account governance and upload video with Section 4 title, description, chapters, and tags.
5. Paste the resulting YouTube URL back into `README.md`, `/demo`, and marketplace packages (`Product Hunt`, `SaaSHub`, `G2` later).
