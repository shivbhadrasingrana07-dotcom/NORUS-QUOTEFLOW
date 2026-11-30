# NORUS QUOTEFLOW — Controlled Customer Pilot Program

> **Program Type:** Controlled, Assisted 14-Day Manufacturing Evaluation Pilot
> **Cohort Size:** **1–3 manufacturing companies** (not a public self-serve launch)
> **Commercial Goal:** Validate whether real manufacturing procurement teams can reliably execute end-to-end RFQ quotation extraction, verification, landed-cost normalization, comparison, and award approval in QUOTEFLOW — and whether they are willing to pay for ongoing operational use.

---

## 1. Pilot Entry Gates (Preconditions Before Customer #1)

No external manufacturing business may upload real supplier quotes until ALL preconditions below pass:
1. **Staging / Pilot Environment Verified:** `docs/STAGING_READINESS_CHECKLIST.md` completed cleanly (`NODE_ENV=production`, `DEMO_MODE=false`, PostgreSQL `0000`–`0003` applied, private S3/R2 bucket, Resend verified domain, `CSP_MODE=enforce`, `/api/health/ready` returning `200`).
2. **Live Gemini Telemetry Verified:** At least one end-to-end extraction smoke check on `gemini-4-hydrogen` completed against **fictional sample data** with `ai_token_usage_logs` populated.
3. **Legal & Governance Pilot Sign-Off:** Adult legal business owner / guardian-managed signatory has approved pilot participation acknowledgment, privacy notice, and confidentiality handling (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`).
4. **Zero-Cold-Outreach Data Rule:** Outreach to prospective pilot companies may demonstrate QUOTEFLOW using **only fictional sample RFQs and fictional vendor quotes**. **Never request confidential vendor quotations during cold outreach** prior to formal pilot onboarding and NDA/confidentiality confirmation.

---

## 2. Target Pilot Customer Profile

Ideal Cohort (#1–#3):
- **Company Size:** 20–250 employees (precision machining, automotive components, industrial valves/hydraulics, fabrication, or OEM assembly).
- **Workflow Volume:** Processes at least **4–10 multi-line RFQs per 2 weeks**, receiving **3–5 supplier quotes per RFQ** across mixed PDF, Excel/CSV, and email/WhatsApp formats.
- **Pain Profile:** Currently compares supplier quotes in manual Excel spreadsheets with frequent UOM mismatches (`nos` vs `box`), omitted freight/packing surcharges, or GST/VAT comparison errors.
- **Champion + Approver Availability:** At least 1 active buyer/sourcing engineer and 1 manager/approver willing to participate in Day-1 onboarding, Day-7 review, and Day-14 closeout.

---

## 3. 14-Day Assisted Pilot Timeline

| Phase | Days | Activities | Deliverables / Exit Criteria |
| :--- | :---: | :--- | :--- |
| **Kickoff & Setup** | **Day 0 – 1** | Live 30-min onboarding session (`docs/PILOT_ONBOARDING_GUIDE.md`); register workspace, verify email, configure currency/tax/UOM defaults, invite `buyer` + `approver` teammates, run optional sample RFQ | Active multi-role org workspace + baseline pre-pilot comparison time recorded |
| **Assisted Live RFQs** | **Days 2 – 6** | Pilot team runs **2+ real RFQs** with 2–4 supplier quotations each; performs Verification Workspace side-by-side audit, landed-cost normalization, and award recommendation | Successful end-to-end extraction → verification → CS export on real plant RFQs |
| **Mid-Pilot Check-in** | **Day 7** | 20-min structured call (`docs/PILOT_FEEDBACK_TEMPLATE.md`) reviewing friction points, extraction accuracy, UOM/freight edge cases, and team engagement | Prioritized blocker log; minor UOM/settings tuning if needed |
| **Independent Operation** | **Days 8 – 13** | Pilot buyers operate QUOTEFLOW independently across additional RFQs & approvals without live hand-holding; telemetry tracks weekly active usage | Sustained usage without constant operator intervention |
| **Closeout & Value Review** | **Day 14** | 30-min wrap-up meeting scoring all 10 success metrics (`docs/PILOT_SUCCESS_METRICS.md`), willingness-to-pay discovery, and continued-use / renewal intent | Completed Scorecard + Keep / Iterate / Exit decision |

---

## 4. Scope, Quotas & Commercial Terms During Pilot

- **Fee During 14-Day Pilot:** **Zero fee (`$0` / `₹0`)** — no payment collection or billing activation occurs during this controlled pilot.
- **Default Technical Quota:** `starter` tier baseline (`60` AI extractions / UTC month, `5 GiB` storage), expandable via documented per-organization override if a high-volume plant legitimately needs more during the 14 days.
- **Data Ownership & Exit Guarantee:** All uploaded supplier documents and procurement records remain 100% the customer's property. If the customer declines continuation at Day 14, all organization data and private S3/R2 objects are purged cleanly upon request (verified via `storage_deletion_outbox`).
- **Demo & Training Isolation:** Whenever NORUS demonstrates QUOTEFLOW externally before or between pilots, ONLY fictional sample fixtures (such as the synthetic `Kalyani Fluid Systems Pvt. Ltd.` sample dataset) may be displayed.
