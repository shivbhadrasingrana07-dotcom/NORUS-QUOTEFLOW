# Task 027 Next Action Plan (Engineering & Non-Engineering)

**Prepared:** 2026-11-30  
**Status Preceding This Plan:** Task 026 local verification complete; Task 027 commercial/marketplace audit concluded **`C. NOT READY — ADDITIONAL PRODUCT OR BUSINESS WORK REQUIRED.`**

---

## Part 1 — Exact Next Engineering Task (Task 028 — Scoped Commercial & Staging Foundation)

**Do NOT build billing webhooks, AppSumo codes, or AWS Marketplace entitlement hooks yet.**  
First close the staging runtime verification gap (from Task 026) and build the missing owned product/legal/usage visibility foundation (identified in Audits A & E) so the domain can convert and pass legal/MoR reviews once adult/entity registration is ready.

### Task 028 Engineering Scope (Small, Safe & Focused)
1. **Verify Remote CI + Staging Runtime (Once Authorized & Provisioned):**
   - Trigger `.github/workflows/ci.yml` (`postgres:16-alpine` `0000`–`0003` + `17` PG tests + Chromium E2E).
   - Run `RUN_LIVE_GEMINI_TESTS=true` on staging with real industrial quote fixtures and inspect `ai_token_usage_logs` to calibrate true cost per extraction (`tokenCostVerified: true`).
2. **Separate Public Product Landing Surface From Bare Login Screen:**
   - Render a clean public **Product Overview, Workflow Walkthrough, Pricing Preview (clearly marked Early Access / Pilot Tiers), and Live Interactive Demo / Request Pilot CTA** at `/` when unauthenticated (moving `AuthView` to `/login` or `/app` tab), preserving all existing `tests/browserAuthInvitationE2E.mjs` and `?invite=` / `?verify=` / `?reset=` URL token flows.
3. **Add Essential Legal, Security & Support Static Routes:**
   - `/privacy` (explicitly covering uploaded quote storage, Gemini API extraction scope, Firebase Auth cookies, and deletion rights).
   - `/terms` (using adult/entity operator placeholder clearly configurable via env/config until finalized).
   - `/refund-policy` (clear cancellation/refund policy required for Paddle/Dodo/Polar review).
   - `/security` (factual summary of tenant isolation, encryption in transit, private S3 storage, `scrypt`/CSRF—with zero unverified compliance claims).
   - `/contact` + visible `support` contact path.
4. **Surface In-App Quota & Plan Tier UI (`OrganizationView.tsx` / `SettingsView.tsx`):**
   - Fetch existing backend `GET /api/organization/usage` (`server.ts:1577`) and render current plan tier, monthly AI extractions used/remaining (`60`/`250`/`800` or `legacy`), UTC reset date, and private storage usage bar.

---

## Part 2 — Exact Non-Engineering Launch Tasks (Owner / Adult Guardian Execution)

These tasks cannot be solved by writing code and directly gate paid acquisition and marketplaces:

1. **Establish Adult Legal & Financial Ownership (Critical Prerequisite):**
   - Designate an **18+ parent/legal guardian** or incorporate a legal entity with an adult authorized signatory.
   - Consult a Chartered Accountant (CA) regarding Indian sole proprietorship / company structure, PAN, business bank account, GST registration / LUT for software exports, and minor founder governance.
2. **Execute Staging & Production Cutover Operations:**
   - Authorize pushing locally verified code to GitHub to run remote PG16 CI.
   - Provision staging/prod Cloudflare R2 or AWS S3 bucket, Resend verified sender domain, Firebase Authorized Domains + Identity Toolkit IAM permission, Secret Manager keys (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `GEMINI_API_KEY`), Cloud SQL backup + `0001`–`0003` migrations, and `org:bootstrap-owner` (`org-kalyani-hydraulics`).
3. **Recruit 1–3 Design-Partner Manufacturing Pilots:**
   - Contact 10–20 SME procurement/purchase managers (precision engineering, valves/pumps, auto-components, machinery) for assisted 14-day pilots using real multi-supplier RFQs.
   - Record real extraction friction, landed-cost match vs. buyer Excel, willingness-to-pay in INR & USD, and secure permission for anonymized/named testimonials.
4. **Apply for Adult-Owned MoR Onboarding (After Public Pages Live):**
   - Under the verified adult/entity account, apply to **Dodo Payments** (if prioritizing India UPI/INR + global USD) or **Paddle Billing** (if prioritizing US/EU USD B2B) once the public landing, pricing, Privacy Policy, Terms, and Refund Policy URLs are live on the production domain.
5. **Defer Marketplace Listings Until Gates Are Met:**
   - **Product Hunt:** Schedule only after public landing + interactive demo + self-serve signup work cleanly.
   - **G2 & Capterra:** Claim free profiles only after **>= 5 real pilot/paying users** can leave verified reviews.
   - **AWS / GCP Marketplace & AppSumo:** Remain deferred until enterprise demand (for cloud marketplaces) or validated unit margins + high support capacity (for LTDs) exist.
