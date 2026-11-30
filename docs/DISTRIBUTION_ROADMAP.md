# Global Distribution Roadmap (NORUS QUOTEFLOW)

**Audit Date:** 2026-11-30  
**Commercial Mandate:** Prioritize recurring B2B revenue, validated buyer demand, sustainable gross margins, and legal compliance over vanity traffic, premature marketplace badges, or unpaid feature bloat.

---

## Anti-Vanity Discipline
- A listing on G2, Capterra, or Product Hunt **does not** generate recurring customers by itself.
- Launching paid ads or directories before having a public website, legal policies, adult-owned MoR billing, live staging infrastructure, and at least 1–3 proven customer case studies converts traffic into **0% MRR**.

---

## Phase 0 — Legal Supervision, CI Closure & Staging Proof (Pre-Commercial Gate)
**Goal:** Establish legal authority to operate commercially and prove the production stack works end-to-end with real Gemini telemetry.

### Non-Engineering / Legal Track
1. **Adult Legal Entity / Guardian Ownership:** Establish legal/banking/tax authority via an adult (18+) parent/guardian sole proprietorship or incorporated entity (with Chartered Accountant guidance on GST/export compliance).
2. **GitHub Push Authorization:** Explicitly authorize pushing locally verified Tasks 021–027 code/CI changes so GitHub Actions executes `.github/workflows/ci.yml` (`postgres:16-alpine` `0000`–`0003` + `17` PG tests + both Chromium E2E checks).

### Engineering & Infrastructure Track
3. **Provision Staging Services:**
   - Managed Cloud SQL backup + `0001_tenant_integrity_preflight.sql` + `0001`, `0002`, and `0003` migrations.
   - `npm run org:bootstrap-owner` for `org-kalyani-hydraulics`.
   - Cloudflare R2 / AWS S3 private bucket (`STORAGE_PROVIDER=s3`), verified Resend sending domain, distinct `SESSION_SECRET` + `RATE_LIMIT_HMAC_SECRET`, `APP_URL`, `ALLOWED_ORIGINS`, Firebase Authorized Domains + Identity Toolkit IAM permission, `ERROR_WEBHOOK_URL`, and post-staging `CSP_MODE=enforce`.
4. **Live Gemini Telemetry Calibration:** Execute `RUN_LIVE_GEMINI_TESTS=true` + real sample industrial PDFs/XLSXs on staging to convert `tokenCostVerified: false` → `true` with actual `ai_token_usage_logs`.

---

## Phase 1 — Design-Partner Pilots & Manual Revenue (Months 1–2)
**Goal:** Acquire **1–3 real manufacturing procurement teams** manually before writing automated billing code or applying to marketplaces.

1. **Direct Outbound Prospecting (India Wedge + English Global SMEs):**
   - Target Pune, Coimbatore, Rajkot, Ahmedabad, Chennai, and NCR precision-engineering, valve/pump, and auto-component SMEs (prospecting via LinkedIn, industrial directories, warm founder/family manufacturing networks).
   - Offer a **14-day assisted Pre-PO pilot**: buyer sends/uploads 1 real live RFQ (`3–5` supplier quotes) and compares QUOTEFLOW's landed-cost Comparative Statement against their existing Excel sheet.
2. **Manual Invoicing / Commercial Validation:**
   - Quote a clear pilot-to-paid conversion offer (billed via manual bank transfer / GST invoice through the adult/entity account).
   - Measure real Gemini tokens/doc, seat mix (`buyer` vs `approver`), PDF/Excel export reliability, and actual willingness-to-pay (`₹2,999–₹7,999/mo` or international `$49–$149/mo`).
   - Collect **written customer quotes/testimonials** and concrete workflow time metrics from happy pilots.

---

## Phase 2 — Owned Sales, Trust & Self-Serve Billing Surface (Task 028–029)
**Goal:** Make NORUS QUOTEFLOW independently understandable, legally compliant, and transactable on its own domain.

1. **Public Commercial & Legal Website (Task 028):**
   - Public landing page (`/`), product workflow overview, pricing page (updated from Phase 1 pilot data), live isolated public sandbox link (`demo.*`), `/privacy`, `/terms`, `/refund-policy`, `/security` (factual, no fabricated compliance badges), `/contact`, and `support@...`.
   - Surface `/api/organization/usage` quota & plan meters inside `OrganizationView.tsx`.
2. **Merchant of Record Integration (Post-Adult KYC Approval):**
   - Integrate **Dodo Payments** (strongest dual India UPI/INR + global USD MoR) or **Paddle Billing** (strongest US/EU B2B card + invoice MoR) strictly under the adult/entity MoR account.
   - Wire signed MoR webhooks (`subscription.active`, `subscription.updated`, `subscription.canceled`) to update `organizations.plan_tier`, add plan seat/org limits if gated, and verify clean upgrade/cancellation handling.

---

## Phase 3 — Controlled Public Launch & Review Directories
**Goal:** Amplify an already-converting owned website using free, high-signal channels.

1. **Product Hunt Launch (1-day coordinated spike):**
   - Prerequisite: Public landing page, transparent pricing, frictionless interactive demo + trial signup, 60–90s product walkthrough video, and real early-user feedback.
   - Launch from personal maker profile at 12:01 AM PT strictly following anti-upvote-solicitation rules.
2. **G2 & Capterra / Gartner Digital Markets (Free Profiles First):**
   - Prerequisite: Live commercial GA website, clear pricing/support pages, and **>= 5 real pilot/paying customers**.
   - Claim free basic profiles on G2 (`my.G2`) and Capterra (which syndicates across GetApp & Software Advice `[Needs Direct Confirmation]`), and invite verified customers sentiment-neutrally to leave honest reviews.
   - Defer paid G2 contracts (~$2,999+/yr) and Capterra category PPC until customer LTV and website conversion rates are proven.

---

## Phase 4 — Selective Ecosystem & Enterprise Expansion (Only When Triggered)
- **TrustRadius:** Add once >= 10 active mid-market users can write deep qualitative reviews.
- **Google Cloud Marketplace / AWS Marketplace:** Invest engineering + GST/e-invoicing/Producer Portal/AWS `ResolveCustomer` integration **only** if mid-market/enterprise buyers explicitly require procuring through pre-committed GCP or AWS cloud budgets.
- **AppSumo:** Keep **off the roadmap** unless a tightly capped non-loss-making plan (strict monthly AI doc ceiling) is desired for low-cost marketing—never offer uncapped lifetime AI usage.
