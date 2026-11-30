# Business, Legal & Governance Readiness Checklist — NORUS QUOTEFLOW

> **Important Disclaimer:** This checklist is an **operational and governance preparation guide only** — **NOT legal, tax, financial, or regulatory advice**. Consult qualified Indian Chartered Accountants (CA), corporate/privacy legal counsel, and authorized banking/payment compliance specialists before signing commercial contracts, collecting money, or launching publicly.

> **Founder Age & Authority Principle:** Because the founder is **under 18**, all binding commercial contracts, business entity ownership/directorship roles, bank accounts, tax registrations, Merchant-of-Record / payment gateway onboarding, and customer data-processing commitments **must be executed legitimately through an authorized adult legal owner, parent/guardian, or duly incorporated adult-managed legal entity**. **Never attempt to misrepresent age, falsify KYC/KYB records, or bypass age/eligibility controls.**

---

## 1. Two-Stage Governance Separation (Pilot vs. Paid Launch)

| Stage | What Is Permitted | Hard Governance Gate |
| :--- | :--- | :--- |
| **Stage A: Controlled Unpaid Pilot (Current Scope)** | Onboarding 1–3 known manufacturing companies on a `$0` / `₹0`, 14-day evaluation basis | Adult legal owner/guardian sign-off on pilot participation agreement, confidentiality/NDA, and reviewed Privacy/Security notice (`DPDPA 2023` readiness) |
| **Stage B: Paid Commercial Launch (Future Milestone)** | Charging recurring subscriptions domestically or internationally (`INR` / `USD` / `GBP` / `EUR`) | Full entity registration, CA tax/GST/export compliance, legal counsel finalization of Terms/Privacy/Refund/DPA, adult KYB/KYC payment gateway or MoR approval, and business bank settlement |

---

## 2. Mandatory Legal, Tax & Governance Checklist

### A. Business Entity, Guardian Oversight & Contractual Authority
- [ ] **Section 11 Contract Compliance (Indian Contract Act, 1872):** Confirm that every customer pilot agreement, vendor SaaS contract (GCP, Cloudflare, Resend, MoR), and commercial Terms of Service names and is signed by a **legally competent adult** (`>= 18` years) or duly formed business entity controlled by an adult legal owner / authorized guardian.
- [ ] **Formal Entity Structure Selection (Consult CA / CS):** Decide with a qualified professional between:
  - Adult-owned Sole Proprietorship (simpler initial pilot/domestic setup)
  - Partnership / LLP / Private Limited Company (recommended before scaling international SaaS or multi-investor contracts; note Indian corporate law minimum age `18` for directors/partners).
- [ ] **Clear IP & Asset Assignment Documented:** Ensure domain names (`APP_URL`), GitHub repository access, Cloud accounts, and Resend/S3 accounts are cleanly documented under the authorized business/guardian governance arrangement so operational continuity is protected.

### B. Website Legal & Trust Pages Review (`/privacy`, `/terms`, `/refund-policy`, `/security`)
*(Task 028 created these 4 public routes explicitly marked as **REVIEW DRAFTS** in `docs/TRUST_AND_LEGAL_REVIEW.md`.)*
- [ ] **Replace Placeholder Entity & Contact Details:** Populate verified registered legal entity name, registered business address, jurisdiction, and working official mailboxes (`privacy@`, `security@`, `support@` — must deliver to actively monitored inboxes, never dead aliases).
- [ ] **Legal Counsel Sign-Off on Draft Policies:**
  - `/terms` — Confirm liability caps, pilot/beta disclaimers, AI-assisted extraction human-verification responsibility clause, governing law/venue, and suspension rights.
  - `/privacy` — Confirm accurate sub-processor disclosures (Google Cloud / Cloud SQL, Google Gemini API, Firebase Authentication, Cloudflare R2 / S3, Resend), retention timelines, and deletion SLAs.
  - `/refund-policy` — Ensure exact alignment with chosen Payment Gateway / Merchant-of-Record cancellation and refund terms before accepting any payment.
  - `/security` — Confirm every architectural claim matches reality (`CSP_MODE=enforce`, S3 private storage, encryption in transit, deletion process) without overstating uncertified compliance (e.g., never claim SOC 2 or ISO 27001 unless formally audited and certified).
- [ ] **Remove "Review Draft" Banners Only After Sign-Off:** Keep draft status clear until qualified counsel approves final wording.

### C. Customer Data Handling & Privacy (India DPDPA 2023 & International Buyers)
- [ ] **Data Processing Clarity:** Manufacturing customers upload supplier quotation PDFs/spreadsheets that may contain supplier contact names, emails, phone numbers, GSTINs, and commercial pricing. Clarify in customer agreements that:
  - The **Customer** acts as Data Fiduciary / Controller for vendor data uploaded into their workspace.
  - **NORUS** acts strictly as Data Processor handling files solely to provide quotation extraction and comparison services.
- [ ] **No Unauthorized AI Model Training / Cross-Tenant Sharing:** Confirm Gemini API enterprise/paid API terms (verify data-logging/zero-training settings on the paid GCP/Gemini API key used in staging/prod) and ensure customer data is strictly isolated per `organization_id`.
- [ ] **Deletion & Breach Notification SLA:** Verify operational execution of data export and deletion upon pilot exit (`storage_deletion_outbox` + DB purge) and document DPDPA/contractual breach notification timelines in `INCIDENT_RESPONSE_RUNBOOK.md`.

### D. Tax, GST, International Sales & Banking Readiness (Consult Indian CA)
*(Required BEFORE enabling paid plans — do not activate billing without CA sign-off.)*
- [ ] **Indian GST Assessment:** Review with a Chartered Accountant whether domestic SaaS turnover requires GST registration (`SAC 998314` / OIDAR rules) or falls under applicable thresholds, and configure compliant tax invoicing.
- [ ] **International Export of SaaS Services (USD/GBP/EUR):** Review **Letter of Undertaking (LUT)** for zero-rated GST exports, **FEMA / FIRC / e-BRC** foreign inward remittance documentation, and **Direct Tax / Section 195 / Equalization Levy** implications with your CA.
- [ ] **Business Current Account & Payout Compliance:** Open a dedicated business bank account under the adult-owned entity/guardian-managed business with clean PAN, GST (if applicable), and authorized signatory verification.

### E. Payment Gateway / Merchant-of-Record (MoR) Onboarding Readiness
*(Deferred until post-pilot Stage B — strictly NO bypassing of age/KYC rules.)*
- [ ] **Domestic vs. International Strategy:** Evaluate with adult business signatory + CA whether to use:
  - **Merchant of Record (e.g., Paddle, Lemon Squeezy, Dodo Payments)** for global USD/GBP/EUR SaaS tax/VAT compliance, and/or
  - **Indian Payment Gateway (e.g., Razorpay / Cashfree)** for domestic INR recurring/invoice collection.
- [ ] **Honest KYB/KYC Package Ready:** Prepare adult legal owner PAN/Aadhaar/passport, entity registration proof, business bank details, live commercial website (`/pricing`, `/terms`, `/privacy`, `/refund-policy`, `/contact`), and truthful SaaS product description — submitting strictly as the authorized adult signatory/entity without any misrepresentation.
