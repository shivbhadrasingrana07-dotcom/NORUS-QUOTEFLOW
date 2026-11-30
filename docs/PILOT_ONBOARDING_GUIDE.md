# NORUS QUOTEFLOW — Pilot Customer Onboarding Guide

> **Audience:** Pilot Champions, Sourcing Buyers, and Procurement Approvers at participating manufacturing companies (Days 0–14).
> **Note:** Examples below use **strictly fictional sample data** (`Apex Industrial Fasteners` / `Sample Valve RFQ`). Replace with your plant's actual RFQ details only inside your own authenticated workspace after pilot onboarding sign-off.

---

## Step 1 — Create & Verify Your Organization Account (5 Minutes)

1. Open the staging/pilot URL provided by your NORUS pilot lead.
2. Choose **Create Workspace** (Email + Password) or **Continue with Google**:
   - Enter your company name (e.g., *Precision Components Pvt. Ltd.*) — you automatically become the workspace **Owner**.
   - If registering with email/password, open the verification email from NORUS and click **Verify Email**. *(Email verification is required before uploading documents or inviting teammates.)*
3. Bookmark your workspace URL — you will never see sample demo accounts mixed with your company workspace.

---

## Step 2 — Configure Plant Commercial Defaults (3 Minutes)

Go to **Settings** in the top navigation:
1. **Default Currency:** Select your primary RFQ currency (`INR`, `USD`, `GBP`, or `EUR`). Multi-currency supplier quotes automatically convert to your RFQ baseline currency.
2. **Tax Regime & Creditability:**
   - Choose `INDIA_GST`, `VAT`, or `NONE`.
   - Set **Default Tax Creditable (Input Tax Credit / Reclaimable VAT)**:
     - Checked (`true`): Net landed cost excludes reclaimable GST/VAT so suppliers quoting different tax inclusions compare fairly on true plant cost.
     - Unchecked (`false`): Non-creditable tax is included in effective landed cost.
3. **Shop-Floor UOM Aliases:** Add common supplier shorthand (e.g., `nos -> pcs`, `kgs -> kg`, `mtrs -> m`) so extracted units align cleanly with your RFQ lines.

---

## Step 3 — Invite Your Procurement Team (`Team & Invitations`, 3 Minutes)

Invite colleagues with least-privilege roles:
- **Buyer:** Creates RFQs, adds suppliers, uploads quotes, verifies extracted line items, and submits award recommendations.
- **Approver:** Reviews verified comparison matrices, checks non-L1 justifications, and approves or rejects purchase awards.
- **Viewer:** Read-only access for Finance, Quality, or Audit observers.

> **Security Tip:** Each teammate receives a single-use invite link restricted strictly to their email address. Never share passwords across buyers and approvers—the audit trail records each individual's verification and approval sign-off.

---

## Step 4 — Practice with a Fictional Sample RFQ (Optional, 5 Minutes)

If you want to explore before uploading live plant quotes:
1. Click **Load Sample RFQ** to generate an isolated fictional sample RFQ inside your workspace.
2. Open the **Verification Workspace** to see how QUOTEFLOW flags:
   - **Matched vs. Alternate Spec vs. Not Quoted** items
   - **Printed Arithmetic Discrepancies** (`mathValid: false` when `Qty × Rate − Discount` does not equal the vendor's printed line total)
   - **Omitted Freight / Packing Warning** (`missingFreightWarning`)
3. Mark sample lines verified and export the 4-sheet **Comparative Statement Excel** and **Landscape PDF** to share internally.

---

## Step 5 — Run Your First Real Plant RFQ Workflow

1. **Create RFQ (`RFQs -> New RFQ`):** Enter title, currency, Incoterms (`EXW`, `FOB`, `CIF`, `FOR Destination`), delivery plant, deadline, and line items (`SKU`, `Description`, `Qty`, `UOM`, optional `Target Price`).
2. **Upload 2–4 Supplier Quotes:** Supported formats:
   - PDF (`application/pdf`, up to `25 MB`)
   - Spreadsheets (`.xlsx`, `.xls`, `.csv`, up to `10 MB` / `250` rows)
   - Images (`.png`, `.jpg`, `.webp`)
   - Pasted **Email / WhatsApp Quote Text**
3. **Human-in-the-Loop Verification (`Verify Quote`):**
   - Inspect each highlighted line side-by-side against the source PDF/sheet snippet.
   - Fix any OCR ambiguity, verify pack/box **UOM Conversion Factor** (e.g., `10` if quoted per Box of 10 pcs), confirm freight/packing/other charges, and resolve any math discrepancy flags.
   - Click **Mark Quote Verified** *(QUOTEFLOW intentionally blocks verification while unresolved line math discrepancies remain)*.
4. **Compare Landed Cost & Recommend Award (`Comparison`):**
   - Review item-by-item normalized unit landed cost, L1/L2 rankings, freight/overhead allocation, and **Item Price Memory** (last awarded price variance).
   - Select either **Single-Package Award** or **Split Award** across suppliers. If choosing a non-L1 supplier, enter a brief **Non-L1 Justification** (e.g., shorter lead time or urgent tooling readiness).
   - Submit for approval (`buyer` / `admin` / `owner`), have your `approver` approve, and export the **Excel / PDF Comparative Statement**.

---

## Support During Your 14-Day Pilot

- **Questions or Extraction Edge Cases:** Contact your assigned NORUS Pilot Lead via your dedicated pilot channel. Please reference the **RFQ Number** (not raw email attachments outside the app) whenever possible.
- **Confidentiality:** Your uploaded supplier files stay encrypted in your organization's private storage prefix and are never visible to other organizations or used in external demos.
