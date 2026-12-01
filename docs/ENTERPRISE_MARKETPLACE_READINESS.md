# NORUS QUOTEFLOW — Enterprise Cloud Marketplace Readiness Audit

**Task:** Task 031 — Global Marketplace Distribution Preparation  
**Primary Focus:** **AWS Marketplace** (with secondary architectural comparison to Google Cloud Marketplace)  
**Current Verdict:** **`NOT READY — DEFER UNTIL PRODUCTION MATURITY & ENTERPRISE DEMAND`**

---

## 1. AWS Marketplace Readiness Audit (`aws.amazon.com/marketplace`)

### A. Why Buyers Use AWS Marketplace
Mid-market and enterprise manufacturing groups use AWS Marketplace so IT and procurement can purchase vetted SaaS using pre-committed AWS cloud spend (Enterprise Discount Program drawdown), consolidated AWS invoicing, standardized EULAs, and streamlined vendor risk onboarding. SME factories (`25–250` employees running TallyPrime/Busy) rarely buy Pre-PO tools through AWS Marketplace.

### B. Official Seller, Legal & India Tax Requirements (Hard Blockers Today)
Under AWS Marketplace rules for ISVs located in India transacting through **Amazon Web Services India Private Limited**:

| Requirement | Official Rule | Current QUOTEFLOW Status | Gap |
| :--- | :--- | :--- | :--- |
| **Legal Entity & Age Capacity** | Incorporated or legally competent adult business entity matching GST/PAN/bank records. | Founder under `18`; adult legal entity / guardian-managed structure not yet established for cloud marketplace contracts. | **Hard Legal Blocker** |
| **Standalone AWS Account** | Must configure a **brand-new standalone AWS account** dedicated to India Marketplace selling (cannot belong to an AWS Organizations consolidated billing structure). | Not provisioned; app currently targets Google Cloud Run + Cloud SQL. | **Missing Account** |
| **Mandatory GSTIN & E-Invoicing** | **GSTIN is mandatory regardless of turnover** + **PAN** + **GST e-invoicing enablement confirmation** + withholding-tax non-applicability agreement + authorized signatory signature. | No GSTIN or GST e-invoicing entity registered yet. | **Hard Tax Blocker** |
| **Indian Corporate Bank Account** | India-domiciled bank account required for INR disbursements; public offers priced in **USD**, private offers in USD or INR. | No adult/entity corporate current account provisioned for SaaS payouts. | **Missing Banking** |
| **Geographic Buyer Restriction** | Sellers onboarded under AWS India workflow can **only sell to buyers located in India** `[Needs Direct Confirmation for cross-border entity structure]`. | Limits international self-serve USD distribution unless a separate eligible foreign entity is used. | **Strategic Constraint** |
| **Marketplace Listing Fees** | `$0` listing fee; **3%** listing fee on pre-tax TCV for Public SaaS offers and Private Offers `< $1M` (`2%` `$1M–$10M`, `1.5%` `>= $10M` and renewals, `+0.5%` CPPO), plus GST on AWS fees. | Lowest fee for large enterprise contracts, irrelevant at `$0` MRR. | **Premature** |

### C. Technical Integration & Fulfillment Gaps (`server.ts` Inspection)
AWS Marketplace SaaS contracts/subscriptions require AWS-specific fulfillment hooks that **do not exist** in NORUS QUOTEFLOW today:
1. **No AWS Registration Token Handshake (`ResolveCustomer`):** AWS Marketplace redirects subscribing buyers to your SaaS landing URL with an `x-amzn-marketplace-token` POST parameter; QUOTEFLOW (`AuthView.tsx`, `server.ts`) has zero AWS Marketplace token exchange endpoints.
2. **No Entitlement Verification (`GetEntitlement`):** QUOTEFLOW enforces `organizations.plan_tier` (`server/usagePolicy.ts`) locally in PostgreSQL—there is zero AWS Marketplace Entitlement Service polling or entitlement-to-`plan_tier` mapping.
3. **No SNS / SQS Lifecycle Listeners:** No handlers exist for AWS Marketplace `subscribe-success`, `subscribe-fail`, `unsubscribe-pending`, `unsubscribe-success`, or `entitlement-updated` notifications.
4. **Hosting Mismatch:** QUOTEFLOW's deployment docs and SQL socket setup (`src/db/index.ts` `/cloudsql/...`) target Google Cloud Run + Cloud SQL (`asia-southeast1`), meaning AWS Marketplace integration requires maintaining cross-cloud IAM/SDK credentials solely for AWS billing hooks.

### D. Security, Legal & Operational Readiness Gaps
- **No Third-Party Security Certifications:** Public `/security` draft explicitly confirms QUOTEFLOW does **not** hold SOC 2 Type II, ISO/IEC 27001, or third-party penetration test reports—documents enterprise AWS buyers routinely demand during vendor risk review.
- **Draft Legal Terms & Support SLA:** `/terms` and `/privacy` remain **`REVIEW DRAFT — NOT FINAL LEGAL ADVICE`**, and there is no formalized enterprise EULA, DPA, or 99.9% uptime SLA.
- **Unapplied Production Infrastructure:** Task 029 staging/production cutover (Cloud SQL backups + PITR, `0000`–`0003` migrations, private S3/R2, `CSP_MODE=enforce`, live Gemini cost calibration) is not yet complete.

---

## 2. Secondary Enterprise Note: Google Cloud Marketplace

Because QUOTEFLOW is already architected around **Google Cloud Run + Cloud SQL PostgreSQL + Firebase Auth + `@google/genai` (`gemini-4-hydrogen`)**, **Google Cloud Marketplace** is a much closer technical fit than AWS Marketplace *once* enterprise demand exists—yet it remains **NOT READY** today for the exact same business/legal reasons (requires Google Cloud Partner Advantage Build-track enrollment, adult legal entity KYB, production verification, and Producer Portal SaaS provisioning hooks).

---

## 3. Exact Trigger Conditions Before Investing Engineering Effort in Enterprise Marketplaces

Do **not** write AWS `ResolveCustomer`/`GetEntitlement`/SNS code or apply to AWS Partner Central until **all four triggers** are satisfied:
1. **Verified Product-Market Fit & Production Maturity:** At least `5–10` paying manufacturing customers actively running real RFQs in hardened production (`Task 029` complete, `tokenCostVerified: true`).
2. **Adult Legal Entity & GST Compliance:** Incorporated adult-owned company with active **GSTIN**, **PAN**, **GST e-invoicing**, corporate bank account, finalized EULA/DPA/Privacy/Security policies, and commercial support SLA.
3. **Explicit Buyer Demand:** At least `1–2` mid-market/enterprise manufacturing prospects (`ACV >= $5,000–$15,000/yr`) explicitly stating *"We can only buy software if we transact through our committed AWS (or GCP) cloud marketplace spend."*
4. **Unit Economics Proven:** Gross margin after Gemini token COGS (`ai_token_usage_logs`) + cloud infra + `3%` AWS listing fee cleanly exceeds `70%+`.
