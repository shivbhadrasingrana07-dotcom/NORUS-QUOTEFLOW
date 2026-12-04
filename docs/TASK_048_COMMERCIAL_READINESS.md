# NORUS QUOTEFLOW — TASK 048: Commercial, Legal Governance & Unit Economics Audit

**Audit Date:** 2026-12-04  
**Commercial Readiness Gate:** `NO-GO (PRE-PILOT / GOVERNANCE & BILLING BLOCKED)`  
**Legal Constraint:** Founder is under 18 years of age — **mandatory adult (18+) legal signatory / guardian or properly formed corporate entity required** before commercial contracting, payment collection, marketplace publishing, tax registration, or payout accounts.

---

## 1. Mandatory Founder Age & Legal Governance Gate

| Legal / Commercial Surface | Current State | Mandatory Pre-Launch Requirement |
| :--- | :--- | :--- |
| **Contracting Entity & Signatory** | Individual / unverified founder under age 18 (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`). | Contracts, Terms of Service, Privacy Policy, DPA, and enterprise pilot agreements **must** be executed by an authorized adult (18+) parent/guardian/co-founder or incorporated entity (`Pvt. Ltd.` / `LLP` / foreign corporation). |
| **Merchant of Record & Bank Payouts** | Zero payment gateway, Stripe/Razorpay/Paddle/LemonSqueezy account, or payout integration connected. | Payment processor / Merchant of Record (MoR), bank account, and marketplace payout KYC **must** be registered under the adult guardian or incorporated business entity. |
| **Tax / GST / Invoice Compliance** | Indian B2B SaaS + international export hypothesis documented (`docs/UNIT_ECONOMICS_VALIDATION.md`); GSTIN / LUT not yet verified/registered. | Obtain tax/GST registration as applicable (and LUT for zero-rated SaaS exports outside India if selling internationally via non-MoR invoicing) with adult/corporate tax advisor sign-off. |
| **Public Legal Pages (`Terms`, `Privacy`, `Security`)** | Public routes (`/terms`, `/privacy`, `/security`) live in UI and explicitly labeled **`REVIEW DRAFT`** with legal counsel review pending (`docs/TRUST_AND_LEGAL_REVIEW.md`). | Qualified counsel / adult legal owner must replace `REVIEW DRAFT` notices, populate real registered entity address, grievance officer details (India DPDP Act alignment), subprocessor list (GCP, Resend, Gemini, S3/R2), and finalize Privacy/Terms/DPA before charging customers or publishing publicly. |

---

## 2. Commercial Infrastructure & Plan Enforcement Audit

| Commercial Capability | Repo Implementation Status | Gap Blocking Paid Self-Serve Launch |
| :--- | :--- | :--- |
| **Public Pricing & Positioning** | `/pricing` renders transparent starter/growth/pro tiers (`PROPOSED` pricing hypothesis: ₹2,999 / ₹7,999 / ₹19,999 per month; clearly labeled no self-serve checkout yet). | Pricing willingness-to-pay is **unvalidated** (`0` paying customers, `0` completed pilot interviews). Requires assisted pilot validation first. |
| **Usage Quotas & Token Telemetry** | **Implemented:** `organization_usage`, `usage_reservations`, `gemini_usage_logs` + `UsageQuotaPanel.tsx` + `DashboardView.tsx` 80%/100% alert banner track monthly extractions, token counts, and document storage bytes transactionally. | **Gap:** Seat counts listed on public pricing cards (`3` / `10` / `25` users) are **not yet enforced** server-side against `organization_members` + pending `organization_invitations` during invite creation or acceptance. |
| **Online Billing & Subscription Lifecycle** | **Not Implemented:** No Stripe/Razorpay/Paddle webhooks, checkout flow, plan upgrade/downgrade mutations, GST tax invoicing, or dunning state machine. | Self-serve paid launch blocked until MoR/billing webhook integration and plan-seat enforcement ship. Manual founder-assisted invoicing (under adult/entity bank account) is viable only for private assisted pilots. |
| **AI Extraction Unit Economics (`COGS`)** | `gemini_usage_logs` records prompt/candidate/total token counts (`UsageQuotaPanel.tsx` displays telemetry). | `costVerified: false` — zero empirical Gemini API token consumption benchmarks run against real multi-page supplier PDFs (`GEMINI_API_KEY` unconfigured locally). **Gross margin numbers must be treated as unverified model estimates** until measured in staging (`TASK_046`). |

---

## 3. Recommended Commercial Execution Sequence

1. **Private Assisted Pilot Track (Zero Public Marketplace Publishing):**
   - Complete adult/entity legal sign-off and update `/terms` + `/privacy` entity details.
   - Provision staging & production cloud environments (`TASK_046`, `TASK_047`).
   - Run 3–5 controlled Indian manufacturing design partners on free/manual pilot agreements while measuring real Gemini extraction tokens (`gemini_usage_logs`) and buyer time-savings.
2. **Public Paid Launch Track:**
   - Implement server-side seat quota enforcement matching active pricing tiers.
   - Integrate Merchant of Record (e.g., Paddle/Razorpay/Stripe with adult/corporate KYC) and automated plan provisioning.
   - Finalize public pricing validated from pilot data before directory/marketplace submission.
