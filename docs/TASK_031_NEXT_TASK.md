# NORUS QUOTEFLOW — Recommended Next Task (Task 032)

**Following:** Task 031 (`Global Marketplace Distribution Preparation` — Verdict: `NOT READY`)  
**Recommended Next Milestone:** **Task 032 — Pre-Distribution Infrastructure, README/Usage UI Closure & Owned Media Production**

---

## Objective

Close the concrete technical, legal, and asset gaps that currently block `LinkedIn`, `SaaSHub`, `AlternativeTo`, `Product Hunt`, and `Show HN` eligibility—without prematurely touching G2/Capterra or AWS Marketplace.

---

## Step-by-Step Execution Plan

### 1. Engineering & Deployment Prerequisites (Resolves "Submit Now" & "Prepare Next" Technical Gates)
1. **Sync `README.md` & Push to GitHub (Upon Owner Push Approval):**
   - Update `README.md` (`21` PostgreSQL tables post-`0003`, Task 028 public routes, Task 029–031 docs index, honest Pre-PO non-goals) and update GitHub repository description/topics (`docs/SOFTWARE_DIRECTORY_SUBMISSION_PACKAGE.md`).
   - Push verified Tasks `021`–`031` commits and confirm green remote `.github/workflows/ci.yml` (`postgres:16-alpine` + Chromium E2E).
2. **Surface In-App Quota UI (`GET /api/organization/usage`):**
   - Add a clean monthly AI extraction & storage usage indicator inside `OrganizationView.tsx` or `SettingsView.tsx` so buyers never hit `429` blindly.
3. **Provision Custom Domain, Task 029 Staging/Prod & Isolated Public Sandbox:**
   - Provision custom domain (`APP_URL`), corporate email DNS (`RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`), Cloud SQL backups/PITR + `0000`–`0003`, private S3/R2, `RATE_LIMIT_HMAC_SECRET`, Firebase Authorized Domains, `CSP_MODE=enforce`, and live Gemini calibration (`RUN_LIVE_GEMINI_TESTS=true`).
   - Provision an isolated public sandbox domain (`demo.<domain>` running `DEMO_MODE=true` with zero prod DB/Gemini keys) so `/demo`, Product Hunt, and Show HN visitors can test `DEMO-RFQ-2026-101` instantly.

### 2. Owned Media Assets (Can Begin Immediately Alongside Discovery)
4. **Capture Clean UI Screenshots & Record 90s YouTube Walkthrough:**
   - Using `DEMO-RFQ-2026-101` (`DEMO_MODE=true`), capture the 6 media checklist items and record the 90-second walkthrough storyboard (`docs/MARKETPLACE_LISTING_PACKAGE.md`) onto the YouTube Brand Account.

### 3. Adult Legal Governance & Real Buyer Proof (Unlocks Phase 2 & Phase 3)
5. **Adult Legal Sign-Off on Public Policies:**
   - Confirm adult legal business owner / guardian-managed entity details, obtain CA/legal counsel sign-off on `/privacy`, `/terms`, `/refund-policy`, and `/security`, and remove `REVIEW DRAFT` notices (`docs/TRUST_AND_LEGAL_REVIEW.md`).
6. **Execute Task 030 Discovery & First Assisted Pilot:**
   - Run 5–10 Gujarat buyer discovery calls (`docs/CUSTOMER_DISCOVERY_GUIDE.md`) and complete Pilot #1 (`docs/DESIGN_PARTNER_PROGRAM.md`) to calibrate pricing (`₹2,999`/`₹7,999`/`₹18,999`) and collect real testimonials before submitting Phase 2 directories (`SaaSHub`, `AlternativeTo`, `Product Hunt`, `Show HN`) or Phase 3 review portals (`G2`/`Capterra`).
