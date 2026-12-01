# NORUS QUOTEFLOW — Global Marketplace Evaluation Matrix

**Task:** Task 031 — Global Marketplace Distribution Preparation  
**Date:** 2026-11-30  
**Evaluation Basis:** Authoritative repository inspection (`src/components/public/`, `server.ts`, `server/usagePolicy.ts`, `README.md`, Tasks `027`–`030`) paired with live policy/documentation checks across all 13 platforms.  
**Rule:** Items marked `[Needs Direct Confirmation]` represent dynamic vendor-portal terms (such as checkout fee tiers or PPC minimum bids) that must be re-verified inside the active logged-in portal before submission.

---

## 1. Platform-by-Platform Individual Evaluation (`13` Platforms)

### 1. Product Hunt (`producthunt.com`)
- **Target audience and buyer intent:** Early-adopter founders, tech-savvy operators, SaaS enthusiasts, and indie builders browsing new tools for curiosity, workflow ideas, or immediate self-serve trials (low-to-moderate direct manufacturing buyer density).
- **Product eligibility:** Live, functional digital web apps ready for immediate use; waitlist-only or broken/locked sites are excluded from featuring.
- **Account and seller requirements:** Personal Maker profile (real name, photo, bio, verified email, prior organic community activity; brand/bot accounts prohibited). Strictly no upvote buying, trading rings, or direct *"upvote us"* solicitation.
- **Submission requirements:** Launch name, concise tagline (~60 chars), product description, direct public URL, square logo, 3+ gallery screenshots (plus optional walkthrough video/GIF), launch tags/categories, pricing clarity, and Maker's first comment; scheduled for `12:01 AM PT` launch window with 24-hour live founder Q&A.
- **Costs (officially documented):** **`$0`** to launch; `0%` revenue share.
- **Eligible today?** **No.**
- **Exact blockers:**
  1. No deployed custom production/public marketing domain (`APP_URL` not live; only internal AI Studio preview URLs exist).
  2. No hosted public interactive demo URL (`DEMO_MODE` fails closed in `NODE_ENV=production`, so `/demo` redirects to contact form in prod unless an isolated public demo subdomain exists).
  3. Draft legal pages (`/privacy`, `/terms`, `/refund-policy`) still show `REVIEW DRAFT` banners and `Resend` live contact delivery is unconfigured.
  4. Gallery screenshots and walkthrough video have not yet been captured/edited.
- **Recommended submission priority:** **Phase 2 (`Prepare next`)** — Launch only once owned public website, isolated public sandbox, pricing clarity, and media assets are live.
- **Official policy / source URLs:** `https://www.producthunt.com/launch` and Product Hunt Maker/Posting Guidelines (`https://help.producthunt.com/`).

---

### 2. SaaSHub (`saashub.com`)
- **Target audience and buyer intent:** Global software researchers and SMB buyers comparing SaaS categories and software alternatives via organic search.
- **Product eligibility:** Released SaaS/PaaS/web apps in English on a **custom domain**. Rejects agencies, unreleased coming-soon pages, private betas, and free hosting subdomains (e.g., `*.vercel.app`, `*.run.app` preview URLs).
- **Account and seller requirements:** Free SaaSHub account; ownership verification after approval requires an email matching the product's custom domain plus quarterly check-ins to maintain active status.
- **Submission requirements:** Product name, custom domain URL, tagline, detailed description, categories, logo, screenshots, and **mandatory list of existing competitors/alternatives** (omitting competitors drops submissions to the bottom of the review queue). Submitted solely via web form (`saashub.com/services/submit`).
- **Costs (officially documented):** **`$0`** standard submission and listing. Optional paid featured/homepage promotional placements exist `[Needs Direct Confirmation inside portal]`.
- **Eligible today?** **No.**
- **Exact blockers:**
  1. No custom production domain (`APP_URL`) deployed yet (preview subdomains risk rejection).
  2. Domain-matching corporate email (`@yourdomain`) and live DNS/Resend not yet configured for domain ownership verification.
  3. Final marketing screenshots not yet captured.
- **Recommended submission priority:** **Phase 1/2 transition (`Prepare next`)** — High priority free directory immediately after custom domain, domain email, and public landing/demo pages go live.
- **Official policy / source URLs:** `https://www.saashub.com/services/submit` and SaaSHub FAQ/Guidelines (`https://www.saashub.com/`).

---

### 3. AlternativeTo (`alternativeto.net`)
- **Target audience and buyer intent:** Global users and SMB operators actively searching for alternatives to expensive ERP/P2P suites or manual spreadsheet workflows.
- **Product eligibility:** Fully released software or open public betas that legitimately serve as an alternative to established software. Rejects unreleased/private tools, thin AI wrappers lacking standalone workflow substance, or hyper-local-only utilities.
- **Account and seller requirements:** Registered user account with verified email address.
- **Submission requirements:** Application name, official website URL, supported platforms (`Web`), license model (`Commercial`), tagline, detailed description (**strictly zero URLs, emails, or phone numbers inside text fields**), tags, and high-res PNG/SVG square icon. After approval, link product manually via *"Suggest Alternatives"* on competitor pages.
- **Costs (officially documented):** **`$0`** standard review queue (can take several months). Optional one-time **paid priority review** (~`$5` `[Needs Direct Confirmation at checkout]`, non-refundable if rejected) speeds review to ~1–2 business days without guaranteeing approval.
- **Eligible today?** **No.**
- **Exact blockers:**
  1. No live custom production URL (`APP_URL`) or live public access/open sandbox for moderator verification.
  2. Must position clearly as a Pre-PO procurement workflow alternative (not a generic AI wrapper) backed by live public `/product` and `/features` pages.
- **Recommended submission priority:** **Phase 2 (`Prepare next`)** — Low-cost organic discovery once custom domain and public product/demo surface are live.
- **Official policy / source URLs:** `https://alternativeto.net/` (Account Registration & "Suggest new application" / Contribution Guidelines).

---

### 4. G2 (`g2.com` / `sell.g2.com`)
- **Target audience and buyer intent:** High-intent B2B software buyers, procurement managers, and mid-market evaluators comparing shortlisted tools and reading verified peer reviews.
- **Product eligibility:** Strictly B2B standalone software that is **Generally Available (GA)** (alpha/beta rejected), with a live reachable official website, matching legal/market name (no marketing slogans in product title), and US sanctions/trade compliance.
- **Account and seller requirements:** Submit via `g2.com/products/new` (`3–5` business days vetting), then claim profile in `my.G2` using a **matching corporate domain email** or verified LinkedIn (`1–3` business days). Paid G2 contracts require an adult/corporate legal representative.
- **Submission requirements:** Official product name, live website URL, accurate category placement, factual product description, logo, screenshots, and pricing model disclosure. Free profile omits outbound *"Visit Website"* CTA buttons.
- **Costs (officially documented):** **`$0`** basic profile listing and `$0` revenue share. Paid G2 Starter/Pro upgrade contracts for outbound CTAs and badge licensing require sales quote (`~$2,999/yr+` publicly cited `[Needs Direct Confirmation via G2 Sales]`).
- **Eligible today?** **No.**
- **Exact blockers:**
  1. Product is not yet live at GA on a custom corporate domain (`APP_URL` + matching corporate domain email missing).
  2. Draft legal pages (`REVIEW DRAFT`) and uncalibrated live Gemini/production deployment fail GA maturity expectations.
  3. **`0` real external customers and `0` verified reviews** (a 0-review G2 profile without outbound website CTA yields near-zero conversion).
- **Recommended submission priority:** **Phase 3 (`Defer until production maturity`)** — Submit free profile only after GA production launch + `>= 5` verified manufacturing customers.
- **Official policy / source URLs:** `https://sell.g2.com/`, `https://www.g2.com/products/new`, and G2 Research/Vendor Eligibility Guidelines (`https://research.g2.com/`).

---

### 5. Capterra (`capterra.com` — G2 / Digital Markets Network)
- **Target audience and buyer intent:** High-intent SMB and mid-market B2B buyers searching category comparison grids (e.g., *Procurement Software*, *Purchasing Software*, *RFQ Software*) with active purchase intent.
- **Product eligibility:** Commercially available, actively supported B2B software matching Capterra categories. Unreleased or prototype software is rejected.
- **Account and seller requirements:** Vendor account in the unified `my.G2` / Digital Markets vendor portal (following G2's acquisition of Capterra, GetApp, and Software Advice), verified corporate domain, and authorized adult corporate signatory for any paid PPC agreement.
- **Submission requirements:** Official product/vendor name, live public website, transparent pricing overview, deployment model (`Cloud/SaaS`), feature matrix, logos, screenshots, optional 2–5 min demo video; manual moderation typically takes `4–6` weeks.
- **Costs (officially documented):** **`$0`** basic vendor listing (`0%` revenue share). Optional Pay-Per-Click (PPC) category bidding via unified shared ad budget (`~$2.00+/click` historic category floors `[Needs Direct Confirmation inside my.G2 ad portal]`).
- **Eligible today?** **No.**
- **Exact blockers:**
  1. Not yet commercially available on a live public domain with active customer support and finalized pricing/legal terms.
  2. `0` verified customer reviews and `0` live MoR/billing conversion flow (paying for PPC clicks at `$0` conversion infrastructure wastes capital).
  3. Adult/entity corporate representative needed for commercial vendor onboarding.
- **Recommended submission priority:** **Phase 3 (`Defer until production maturity`)** — Claim free profile once GA production, live pricing/support, and first `5+` real user reviews exist.
- **Official policy / source URLs:** `https://www.capterra.com/vendors` and `https://my.g2.com/` (vendor inquiries: `listings@g2digitalmarkets.com`).

---

### 6. GetApp (`getapp.com` — G2 / Digital Markets Network)
- **Target audience and buyer intent:** Global cloud-first SMB buyers filtering SaaS tools by integrations, deployment model, pricing, and verified user ratings.
- **Product eligibility:** Commercially available B2B SaaS aligned with Procurement / Operations categories; synced under the unified `my.G2` / Digital Markets ecosystem alongside Capterra and Software Advice.
- **Account and seller requirements:** Same unified `my.G2` vendor verification, corporate domain email, and adult business signatory for paid PPC.
- **Submission requirements:** Centralized vendor submission via `my.G2` with live website URL, pricing clarity, cloud capability details, screenshots, and verified reviews (shared across network).
- **Costs (officially documented):** **`$0`** free basic directory profile; optional shared-budget PPC click campaigns `[Needs Direct Confirmation inside vendor portal]`.
- **Eligible today?** **No.**
- **Exact blockers:** Identical to Capterra — no live GA domain/deployment, draft legal pages, `0` integrations (`Tally/Zoho/SAP` absent, though export works), `0` customer reviews, and no adult-entity billing.
- **Recommended submission priority:** **Phase 3 (`Defer until production maturity`)** — Managed jointly with Capterra via `my.G2` post-GA and post-first `5` customers.
- **Official policy / source URLs:** `https://www.getapp.com/` and unified vendor ecosystem `https://my.g2.com/`.

---

### 7. Software Advice (`softwareadvice.com` — G2 / Digital Markets Network)
- **Target audience and buyer intent:** Mid-market and time-constrained B2B buyers requesting shortlist recommendations and advisor-assisted vendor matching across Procurement/ERP alternatives.
- **Product eligibility:** Actively supported, commercially available B2B software with proven buyer fit and transparent pricing/deployment details.
- **Account and seller requirements:** Managed through `my.G2` / Digital Markets vendor portal with verified corporate domain and authorized business contact; lead/PPC participation requires commercial billing setup.
- **Submission requirements:** Validated B2B SaaS profile, category fit review (`4–6` weeks typical moderation), screenshots, optional 2–5 min walkthrough video, and authentic reviews.
- **Costs (officially documented):** **`$0`** basic directory listing via unified submission; optional paid PPC/CPL lead programs `[Needs Direct Confirmation inside portal]`.
- **Eligible today?** **No.**
- **Exact blockers:** No GA production domain/support SLA, `0` customer reviews, missing finalized legal/pricing pages, and no adult legal/billing entity.
- **Recommended submission priority:** **Phase 3 (`Defer until production maturity`)** — Activated alongside Capterra/GetApp once GA maturity and customer reviews exist.
- **Official policy / source URLs:** `https://www.softwareadvice.com/` and `https://my.G2.com/`.

---

### 8. GitHub (`github.com`)
- **Target audience and buyer intent:** Technical evaluators, CTOs, software engineers, self-hosters, and developer-founders inspecting architecture, security hygiene, database migrations, and code quality.
- **Product eligibility:** Public or private repositories complying with GitHub Acceptable Use Policies and Terms of Service (no leaked secrets, malware, or IP violations). Note that QUOTEFLOW's repo (`https://github.com/shivbhadrasingrana07-dotcom/NORUS-QUOTEFLOW`) already exists (`visibility` controlled by owner).
- **Account and seller requirements:** Standard GitHub user/organization account (`>= 13` / compliant with GitHub Terms); clean repo metadata (`Description`, `Topics`, `Website URL`) and `README.md`.
- **Submission requirements:** Accurate `README.md`, clean repository description (`<= 350` chars), topic tags, architecture/docs links, and strictly zero committed secrets or `.env` files.
- **Costs (officially documented):** **`$0`** (GitHub Free tier supports public & private repositories).
- **Eligible today?** **Yes (Owned Asset — Pending Owner Push Authorization).**
- **Exact blockers:**
  1. Local Tasks `021`–`031` commits still await explicit owner authorization to push to GitHub (and `README.md` line 32 still cites stale `17` tables instead of `21` tables post-`0003` + misses Task 028–031 doc links).
  2. Never treat GitHub stars/visitors as commercial manufacturing buyer demand (most Gujarat SME buyers do not shop via GitHub).
- **Recommended submission priority:** **Phase 1 (`Submit / Update now` upon push authorization)** — High trust asset for technical due diligence and Show HN readiness.
- **Official policy / source URLs:** `https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies` and `https://docs.github.com/en/site-policy/github-terms/github-terms-of-service`.

---

### 9. LinkedIn (`linkedin.com`)
- **Target audience and buyer intent:** Manufacturing owners, Managing Directors, Plant Heads, Purchase Managers, and Procurement Heads—**highest direct B2B buyer overlap** among all non-directory social platforms.
- **Product eligibility:** Real business/product represented accurately without spam or misrepresentation.
- **Account and seller requirements:** To create a **LinkedIn Company Page**, LinkedIn requires an established personal profile listing current association, administrative authorization confirmation, and typically a **confirmed official company email address matching your custom domain**.
- **Submission requirements:** Company Page name, custom slug (`linkedin.com/company/norus-quoteflow`), website URL, industry (`Software Development`), size, square logo, cover banner, tagline, factual `About` copy, and launch/educational posts.
- **Costs (officially documented):** **`$0`** Company Page and organic posts. Optional LinkedIn Ads (Sponsored Content / InMail) are paid `[Needs Direct Confirmation in Campaign Manager; avoid until conversion funnel works]`.
- **Eligible today?** **Partially / Conditionally Blocked on Custom Domain Email.** *(Personal founder/adult-team posting works today, but a domain-verified LinkedIn Company Page requires the custom domain + email setup.)*
- **Exact blockers:**
  1. Custom domain (`APP_URL`) and matching company email (`@norus...`) are not yet provisioned for official Company Page domain verification.
  2. Public landing URL must be live before linking from Company Page CTA.
- **Recommended submission priority:** **Phase 1 (`Prepare next` — Priority #1 right after custom domain + email DNS go live).**
- **Official policy / source URLs:** `https://www.linkedin.com/help/linkedin/answer/a548152` (LinkedIn Pages Eligibility/Creation) and `https://www.linkedin.com/legal/user-agreement`.

---

### 10. YouTube (`youtube.com`)
- **Target audience and buyer intent:** Procurement leads, SME owners, and technical evaluators searching for software walkthroughs, RFQ comparison tutorials, and proof that the UI actually works before booking a call.
- **Product eligibility:** Brand Account or channel complying with YouTube Community Guidelines, Terms of Service, and link-safety rules (intermediate/advanced features like clickable Shorts links or longer verification may require channel history or valid ID/video verification; monetization not required for B2B product demos).
- **Account and seller requirements:** Google Account + YouTube Brand Account (`Settings -> Add or manage channel(s)`), 2-Step Verification recommended, channel handle (`@...`), banner/icon, and factual video descriptions.
- **Submission requirements:** Recorded 60–120s high-resolution walkthrough video using **strictly fictional `DEMO_MODE` data** (`DEMO-RFQ-2026-101`), clear audio/captions, accurate description without fake accuracy metrics, and link to public website/demo once live.
- **Costs (officially documented):** **`$0`** to host and publish product demo videos.
- **Eligible today?** **Yes (Owned Asset — Can record & host `DEMO_MODE` walkthrough now).**
- **Exact blockers:**
  1. Demo video has not yet been recorded/edited from the storyboard (`docs/MARKETPLACE_LISTING_PACKAGE.md`).
  2. External clickable website/demo CTA in video descriptions should point to the live custom domain once deployed (until then, avoid linking broken/dev URLs).
  3. Under-18 account governance should ensure channel/Brand Account ownership follows adult/guardian Google Workspace governance for business continuity.
- **Recommended submission priority:** **Phase 1 (`Submit / Record now`)** — Embedded directly into `/product`, outreach emails, Product Hunt, Capterra, and LinkedIn.
- **Official policy / source URLs:** `https://support.google.com/youtube/answer/4628007` (Brand Accounts) and `https://support.google.com/youtube/answer/9288567` (Community Guidelines / Verification).

---

### 11. Hacker News / Show HN (`news.ycombinator.com/show`)
- **Target audience and buyer intent:** Software engineers, technical founders, startup operators, and CTOs evaluating technical craft, architecture, and interesting vertical problems (low direct manufacturing buyer density, high developer/early-adopter feedback signal).
- **Product eligibility:** Software you personally built that readers can **directly test or run right now** (interactive web app or runnable open repo). **Explicitly off-topic:** marketing landing pages, contact-only forms, sign-up waitlists, or thin AI wrappers.
- **Account and seller requirements:** Personal human Hacker News username (corporate/brand usernames prohibited), personal backstory comment, active founder replies, strictly **zero** upvote solicitation or marketing jargon.
- **Submission requirements:** Title starting strictly with `Show HN: `, direct URL pointing to a frictionless testable demo or runnable repository (minimal signup barrier), and factual engineering backstory comment.
- **Costs (officially documented):** **`$0`**.
- **Eligible today?** **No.**
- **Exact blockers:**
  1. Currently no hosted public frictionless `DEMO_MODE` sandbox URL exists (production `/` with `DEMO_MODE=false` requires login or `/contact` request, which violates Show HN's *"users must be able to try it immediately"* rule unless linking directly to a public GitHub repo).
  2. Local Tasks `021`–`031` commits are not yet pushed to GitHub (`README.md` still outdated).
  3. Zero marketing hype rule requires stripping commercial pitch language and focusing purely on technical architecture (deterministic arithmetic gate + PG tenant isolation + UOM/tax normalization).
- **Recommended submission priority:** **Phase 2 (`Prepare next`)** — Only after public isolated `DEMO_MODE` sandbox URL and updated public GitHub repo are live.
- **Official policy / source URLs:** `https://news.ycombinator.com/showhn.html` and `https://news.ycombinator.com/newsguidelines.html`.

---

### 12. BetaList (`betalist.com`)
- **Target audience and buyer intent:** Early tech adopters, startup scouts, newsletter readers, and founders exploring newly launched B2B/consumer web apps (low manufacturing procurement buyer density; mainly early visibility & backlink).
- **Product eligibility:** Technology startup on a **custom domain** (free subdomains like `*.vercel.app`, `*.run.app`, `*.netlify.app` strictly rejected), clear value proposition, and working signup/access path.
- **Account and seller requirements:** BetaList user account + online payment checkout for submission (no free submission tier remains).
- **Submission requirements:** Startup name, tagline, description, custom domain URL, screenshots, category tags, and paid plan selection at end of submission form.
- **Costs (officially documented):** **Paid only** (`$0` free tier discontinued; exact current tier fees are displayed at end of logged-in submission checkout `[Needs Direct Confirmation]`; automatic full refund if rejected by editors, non-refundable once featured; optional paid weekly Boost add-ons).
- **Eligible today?** **No.**
- **Exact blockers:**
  1. No custom domain (`APP_URL`) deployed yet (preview URLs automatically rejected).
  2. Paid submission fee requires adult-controlled payment method and has low ROI compared to direct Gujarat manufacturing outreach (`Task 030`) until self-serve onboarding and website conversion work.
- **Recommended submission priority:** **Phase 2 (`Prepare next` — Optional / Low Priority)** — Only consider after custom domain, isolated sandbox, and self-serve trial signup are live and budgeted.
- **Official policy / source URLs:** `https://betalist.com/submit` and `https://betalist.com/faq`.

---

### 13. AWS Marketplace (`aws.amazon.com/marketplace`)
- **Target audience and buyer intent:** Enterprise and mid-market IT/procurement teams procuring vetted SaaS via committed AWS cloud spend (Enterprise Discount Program drawdown) with consolidated AWS billing and procurement compliance.
- **Product eligibility:** Production-grade, multi-tenant SaaS integrated technically with AWS Marketplace SaaS APIs (`ResolveCustomer`, `GetEntitlement`, Amazon SNS/SQS subscription notifications), customer support SLA, EULA, and security review.
- **Account and seller requirements (India Seller Rules):**
  - Onboarding via **Amazon Web Services India Private Limited** requires a **brand-new standalone AWS account** (must NOT be part of an AWS Organizations consolidated billing structure).
  - **Mandatory GSTIN** (regardless of revenue threshold) + **PAN** + legal business name & registered address + authorized signatory signature + **GST e-invoicing enablement confirmation** + withholding-tax non-applicability agreement + **Indian bank account** for INR disbursements.
  - Note: Under AWS India seller registration, sellers can **only sell to buyers located in India** `[Needs Direct Confirmation for international cross-border entity expansion]`.
- **Submission requirements:** AWS Partner Central + AWS Marketplace Management Portal (AMMP) listing, technical SaaS fulfillment/entitlement endpoint, public pricing in **USD** (private offers USD or INR), EULA, support SLA, and tax/banking verification.
- **Costs (officially documented):** `$0` upfront listing fee; **3%** listing fee on pre-tax Total Contract Value (TCV) for Public SaaS offers and Private Offers `< $1M` (`2%` for `$1M–$10M`; `1.5%` for `>= $10M` and all Private Offer renewals; `+0.5%` uplift for Channel Partner Private Offers / CPPO), plus applicable GST on AWS fees.
- **Eligible today?** **No.**
- **Exact blockers:**
  1. **No incorporated GST-registered adult business entity** with GSTIN, PAN, e-invoicing, and corporate Indian bank account (founder < 18).
  2. **Architectural mismatch & missing APIs:** App runs on Express + Google Cloud Run / Cloud SQL and implements **zero** AWS `ResolveCustomer` / `GetEntitlement` / SNS entitlement webhooks.
  3. **Zero enterprise demand or compliance proof:** No SOC 2 / ISO 27001, no enterprise SLA, `REVIEW DRAFT` EULA/Terms, and `0` live customers.
- **Recommended submission priority:** **Phase 4 (`Defer until production maturity`)** — Revisit only after GST/e-invoicing adult company registration, production customers, and explicit enterprise buyer request to procure via AWS spend.
- **Official policy / source URLs:** `https://docs.aws.amazon.com/marketplace/latest/userguide/saas-products.html` and AWS Marketplace India Seller Tax/Registration docs (`https://docs.aws.amazon.com/marketplace/latest/userguide/india-seller-registration.html`).

---

## 2. Executive Comparison Table

| Platform | Category | Free Tier? | Eligible Today? | Primary Blocker(s) | Submission Bucket |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **GitHub** | Developer / Repo | Yes (`$0`) | **Yes** *(post-push)* | Push authorization + `README.md` sync | **Submit now** *(Owned)* |
| **YouTube** | Video / Walkthrough | Yes (`$0`) | **Yes** *(fictional demo)* | Record video; hold live CTA URL until domain live | **Submit now** *(Owned)* |
| **LinkedIn** | B2B Social / Brand | Yes (`$0`) | **Conditional** | Custom domain + matching company email needed for Page | **Prepare next** |
| **SaaSHub** | Software Directory | Yes (`$0`) | **No** | Custom domain + domain email verification + screenshots | **Prepare next** |
| **AlternativeTo** | Software Directory | Yes (`$0`; ~$5 fast) | **No** | Live custom domain + public open demo/access | **Prepare next** |
| **BetaList** | Startup Launch | **No** (Paid only) | **No** | Custom domain + paid checkout + low manufacturing ROI | **Prepare next** |
| **Product Hunt** | Product Launch | Yes (`$0`) | **No** | Custom domain, live public demo sandbox, legal finalization, media | **Prepare next** |
| **Hacker News / Show HN** | Dev Launch | Yes (`$0`) | **No** | Frictionless live sandbox or pushed public repo; zero-hype rewrite | **Prepare next** |
| **G2** | B2B Review Grid | Yes (`$0` basic) | **No** | GA custom domain, live product, `>= 5` real reviews, corporate email | **Defer until prod maturity** |
| **Capterra** | B2B Directory | Yes (`$0` basic) | **No** | GA custom domain, live pricing/support, `>= 5` reviews, adult signatory | **Defer until prod maturity** |
| **GetApp** | B2B Directory | Yes (`$0` basic) | **No** | GA custom domain, live SaaS, `>= 5` reviews, unified `my.G2` vetting | **Defer until prod maturity** |
| **Software Advice** | B2B Advisory Dir. | Yes (`$0` basic) | **No** | GA custom domain, live support SLA, `>= 5` reviews, adult entity | **Defer until prod maturity** |
| **AWS Marketplace** | Enterprise Cloud | `$0` list (`3%` TCV) | **No** | Adult GST+e-invoicing entity, standalone AWS acct, `ResolveCustomer`/SNS | **Defer until prod maturity** |
