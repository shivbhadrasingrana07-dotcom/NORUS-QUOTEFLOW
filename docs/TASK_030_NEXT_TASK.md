# NORUS QUOTEFLOW — Recommended Next Task (Task 031)

**Following:** Task 030 (`B. READY WITH LIMITATIONS`)  
**Recommended Next Milestone:** **Task 031 — Staging Cutover Verification, In-App Quota UI & First 10 Customer Discovery Interviews**

---

## Objective

Close the remaining operational gap between Task 029/030 documentation and onboarding **Design Partner #1**, while collecting the first real-world buyer evidence from the Gujarat manufacturing prospect list.

---

## Track A — Non-Engineering Founder & Adult-Supervised Discovery Execution

1. **Adult Governance Alignment:** Review `docs/BUSINESS_GOVERNANCE_CHECKLIST.md` and `docs/DESIGN_PARTNER_PROGRAM.md` with the adult legal business owner / guardian-managed signatory so pilot confidentiality templates and commercial authority are established before any pilot commitment.
2. **Identify Direct Buyer Contacts (`docs/MANUFACTURING_PROSPECT_LIST.md`):** Manually verify Purchase Manager / Director contacts via polite corporate phone calls or public LinkedIn company pages for the top 10 prioritized prospects (starting with Rajkot precision engineering and Ahmedabad/Vadodara valve manufacturers, plus obtaining a corporate email for `Mechwell Engineering`).
3. **Run First 5–10 Discovery Interviews (`docs/CUSTOMER_DISCOVERY_GUIDE.md`):** Send manual, individualized outreach using `docs/BUYER_OUTREACH_PACKAGE.md`. Log every call in the Post-Call Fact Capture Scorecard without pitching prematurely or asking for confidential quotes.
4. **Run Fictional-Data Demos Only (`docs/PRODUCT_DEMO_SCRIPT.md`):** When prospects ask to see QUOTEFLOW, conduct the 7-minute walkthrough inside `DEMO_MODE` (`DEMO-RFQ-2026-101`) and test early pricing reactions (`docs/PRICING_VALIDATION_PLAN.md`) without promising live production availability prematurely.

---

## Track B — Engineering & Staging Prerequisites Before Design Partner #1 Uploads Real Quotes

1. **Execute Task 029 Staging Cutover:**
   - Push verified code to GitHub and verify green `.github/workflows/ci.yml` (`postgres:16-alpine` `0000`–`0003` + Chromium E2E).
   - Provision isolated staging Cloud SQL (automated daily backups + 7-day PITR + pre-DDL snapshot + `0000`–`0003`), private S3/R2 bucket, Resend DNS domain, Firebase Authorized Domains + Identity Toolkit IAM, `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `ERROR_WEBHOOK_URL`, and `CSP_MODE=enforce`.
   - Run `RUN_LIVE_GEMINI_TESTS=true` and sample multi-format staging extractions to verify `ai_token_usage_logs` and actual per-quote token cost (`tokenCostVerified: true`).
2. **Surface Usage Quotas in Frontend UI:** Wire `GET /api/organization/usage` into `OrganizationView.tsx` or `SettingsView.tsx` so design-partner admins can view monthly extraction and storage consumption alongside current limits.
3. **Gate #1 Pilot Entry:** Only after Tracks A and B above pass, select **1 qualified Design Partner** meeting all 5 criteria in `docs/DESIGN_PARTNER_PROGRAM.md` and begin the assisted 14-day pilot.
