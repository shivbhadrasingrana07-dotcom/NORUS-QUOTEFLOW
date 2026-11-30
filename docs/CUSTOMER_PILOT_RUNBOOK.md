# Customer Pilot Runbook — NORUS QUOTEFLOW

> **Purpose:** Day-to-day operational playbook for NORUS team members running the controlled, assisted 14-day pilot with 1–3 manufacturing businesses.
> **Scope Boundary:** Pilot onboarding requires staging/pilot environment verification first (`docs/STAGING_READINESS_CHECKLIST.md`) and written pilot participation sign-off (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`). No real cold-outreach emails may request confidential vendor quotes, and no paid billing is collected during the pilot.

---

## 1. Prerequisites & Responsible Roles

- **Prerequisites:**
  - Verified environment (`NODE_ENV=production`, `DEMO_MODE=false`, `S3`, `Resend`, `PostgreSQL` with `0000`–`0003` applied, `CSP_MODE=enforce`, `RUN_LIVE_GEMINI_TESTS` telemetry check completed).
  - Signed Pilot Evaluation Participation Consent & NDA/Confidentiality acknowledgment by an authorized representative of the participating manufacturer and the adult legal business owner / guardian-managed entity on the NORUS side.
- **Responsible Roles:**
  - **Pilot Program Lead (Founder + Adult Legal Signatory Oversight):** Customer onboarding call, daily check-in, Day-7 & Day-14 structured feedback interview.
  - **Technical Operations Support:** Monitoring `/api/health/ready`, verifying extraction telemetry (`ai_token_usage_logs`), triaging parser edge cases (`422`), and managing plan overrides if needed.

---

## 2. Pre-Onboarding Readiness Checks (Before Pilot Customer #1)

1. Confirm `/api/health/ready` returns `200 OK` (`ready`).
2. Confirm `DEFAULT_NEW_ORG_PLAN="starter"` (`60` extractions / UTC month, `5 GiB` storage) or adjust per-organization override intentionally (`monthly_extraction_limit_override` / `storage_limit_bytes_override`) after documenting the pilot allowance.
3. Note on `org-kalyani-hydraulics`: Remember that `org-kalyani-hydraulics` is the legacy sample manufacturing workspace (`Kalyani Fluid Systems Pvt. Ltd.`). Keep it isolated for internal/demo validation or authorized founder claim (`npm run org:bootstrap-owner`) — **never** place an external pilot customer inside `org-kalyani-hydraulics`. Each pilot customer MUST create or receive its own dedicated organization (`organizations` row).

---

## 3. Assisted Onboarding Workflow (Day 0 – Day 1)

1. **Workspace Creation & Verification (30-min live kickoff call):**
   - Customer primary champion registers via Email + Password or verified Google Sign-In at `<APP_URL>`.
   - Confirm email verification link arrives from verified `EMAIL_FROM` domain and is clicked (`emailVerified: true`).
2. **Organization Settings Setup (`Settings` View):**
   - Set **Company Name**, **Default Currency** (`INR` / `USD` / `GBP` / `EUR`), **Tax Regime** (`INDIA_GST` or `VAT` / `NONE`), **Default Tax Creditable** (`true` for GST ITC-eligible raw materials/components; `false` if non-creditable), and common shop-floor **UOM Aliases** (`nos -> pcs`, `kgs -> kg`, `mtrs -> m`).
3. **Team RBAC Setup (`Team & Invitations` View):**
   - Invite 1–3 colleagues using appropriate roles:
     - `buyer` for sourcing engineers uploading quotes and verifying line items.
     - `approver` for plant/procurement manager approving awards.
     - `viewer` for finance/audit observers if needed.
   - Confirm invite links work cleanly (if invitee uses a different email, UI preserves their session and explains the mismatch safely).
4. **First Live Assisted RFQ Walkthrough:**
   - Optionally start with **Load Sample RFQ** (`POST /api/rfqs/load-sample`) on a throwaway sample RFQ to demonstrate side-by-side verification, **OR** immediately create Pilot Customer's first real 5–15 line RFQ and upload 2–3 real supplier quotations (PDF/XLSX/CSV/image/email text).

---

## 4. Daily Pilot Support Cadence (Days 2 – 13)

| Cadence | Operational Action | Expected Outcome |
| :--- | :--- | :--- |
| **Daily (5 min)** | Inspect Cloud Monitoring `/api/health/ready`, `ERROR_WEBHOOK_URL`, and `ai_token_usage_logs` failures (`outcome = 'failed'` or `422` parser rejections) | Proactive outreach before customer hits repeated friction |
| **Day 3 Check-in** | Review Customer's first verified comparison & landed-cost normalization (freight allocation, GST ITC toggle, UOM conversion multiplier, arithmetic discrepancy flags) | Confirm buyer understands **Verification Workspace** human-in-the-loop sign-off |
| **Day 7 Mid-Pilot Review** | Conduct 20-min review call using `docs/PILOT_FEEDBACK_TEMPLATE.md`; capture time-to-compare baseline vs. Excel | Identify top blockers, parser quirks, or missing operational fields |
| **Day 14 Wrap-up** | Complete final structured scorecard (`docs/PILOT_SUCCESS_METRICS.md`), review weekly usage & willingness-to-pay | Clear Go / Iterate / Stop decision for Customer #1 |

---

## 5. Handling Common Pilot Issues Safely

- **Supplier PDF is scanned/low-DPI or returns partial lines:** Guide buyer to check confidence flags (`needs_review`) in the side-by-side viewer, fill or correct flagged fields directly (recording `humanEdited: true`), and mark line verified. Capture the anonymized failure pattern (never copy confidential PDF files out of the tenant's authorized storage!).
- **Vendor arithmetic mismatch flagged (`mathValid: false`):** Explain that QUOTEFLOW deliberately preserves printed vendor totals and blocks `isVerified: true` until a human resolves or accepts the mathematical discrepancy — this prevents silent PO overbilling.
- **Customer reaches `starter` monthly cap (`429 MONTHLY_EXTRACTION_QUOTA_EXCEEDED`) mid-pilot:** If warranted for a legitimate active pilot evaluation, the founder/operator may grant a documented temporary `monthly_extraction_limit_override` in PostgreSQL and record it in the pilot log.
- **Customer exits pilot and requests data deletion:** Delete the organization's documents/workspace through authorized admin controls, verify `storage_deletion_outbox` empties via `npm run ops:maintenance`, and provide written deletion confirmation.

---

## 6. Security & Confidentiality Precautions During Assisted Support

- **Never ask for a pilot user's password.**
- **Never request confidential vendor quotes during cold outreach** prior to a signed pilot onboarding agreement.
- **Never download tenant documents onto personal local machines** unless explicitly authorized in writing by the customer for a time-boxed parser debugging ticket — and delete temporary diagnostic copies immediately once resolved.
- **Never showcase Customer A's real vendor names, prices, or quotations** when demoing to Customer B; use strictly fictional sample data (`Load Sample RFQ` / `DEMO_MODE` synthetic fixtures).
