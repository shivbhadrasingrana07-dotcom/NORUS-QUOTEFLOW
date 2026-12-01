# Owned Commercial Website Architecture & Conversion Flow (`Task 028`)

**Product:** NORUS QUOTEFLOW  
**Last Updated:** 2026-11-30  
**Scope:** Public B2B website, product/pricing/demo/contact routes, and preserved authenticated/demo workspace behavior.

---

## 1. Public Route Map & Workspace Routing Behavior

| Path | Audience & Purpose | Rendering Behavior |
| :--- | :--- | :--- |
| **`/`** | Public Landing Page (unauthenticated, non-demo mode) | Renders `PublicLandingPage` when `DEMO_MODE=false` and visitor is unauthenticated without auth tokens (`?invite=`, `?verify=`, `?reset=`). If authenticated in non-demo mode, opens workspace directly. In `DEMO_MODE=true`, `/` opens the isolated Demo Workspace directly so local evaluation and existing demo tests work out of the box (with a direct link to `/home` to preview the public landing page). |
| **`/product`** | Product Overview & Architecture | Deep walkthrough of the 6-step Pre-PO workflow, Arithmetic Verification Gate preview, Comparative Statement preview, and explicit Pre-PO boundary statement. |
| **`/features`** | Verified Capabilities Index | Lists only capabilities currently implemented in `server.ts`, `server/normalization.ts`, `src/lib/exporters.ts`, and `src/components/`. |
| **`/pricing`** | Proposed Pricing & Quotas | Presents `Starter (₹2,999/mo)`, `Pro (₹7,999/mo)`, and `Business (₹18,999/mo)` mapped to `server/usagePolicy.ts` (`60`, `250`, `800` AI extractions/mo; `5`, `25`, `100` GiB storage), clearly labeled as **unvalidated hypotheses** with **no online checkout**. |
| **`/demo`** | Evaluation Experience | Integrates `GET /api/public/config` awareness: offers one-click `"Launch Interactive Demo Workspace"` when `demoModeEnabled === true`, or directs safely to `"Request Guided Demo"` (`/contact?topic=demo`) when `DEMO_MODE` is off in production. |
| **`/contact`** | Demo & Pilot Inquiry Form | Collects Name, Business Email, Company, Role, Country, Inquiry Topic, optional Context, and required Consent checkbox via `POST /api/public/contact`. |
| **`/privacy`** | Draft Privacy Policy | Product-specific draft disclosure clearly marked **REVIEW DRAFT — NOT FINAL LEGAL ADVICE**. |
| **`/terms`** | Draft Terms of Service | Product-specific draft terms clearly marked **REVIEW DRAFT — NOT FINAL LEGAL ADVICE**. |
| **`/refund-policy`** | Draft Refund & Cancellation Policy | Product-specific draft refund terms clearly marked **REVIEW DRAFT — NOT FINAL LEGAL ADVICE**. |
| **`/security`** | Draft Security & Data Handling Overview | Summarizes actual implemented controls and explicitly states SOC 2 / ISO 27001 certifications are **not** currently held. |
| **`/login`, `/signup`, `/app`** | Authentication & Workspace Gateway | Routes directly into `AuthView` (or active workspace when authenticated) while preserving `?invite=`, `?verify=`, and `?reset=` links on `/`. |

---

## 2. Public API Endpoints (`server.ts` & `server/publicContact.ts`)

### `GET /api/public/config`
- Unauthenticated read-only configuration summary exposing **only safe booleans**:
  - `demoModeEnabled`: whether the isolated demo workspace is active.
  - `contactEmailConfigured`: `true` only if `ResendEmailProvider` is active, sender is valid, and `CONTACT_NOTIFICATION_EMAIL` is set to a valid non-placeholder inbox.
  - `emailProviderMode`: `'resend' | 'dev_outbox'`.
  - `googleAuthEnabled`: whether Firebase client configuration is present.
- Exposes **zero** secrets, API keys, recipient email addresses, or tenant data.

### `POST /api/public/contact`
- **Validation & Sanitization:** Enforces field presence/length limits, valid email format without CR/LF injection, HTML escaping in outbound notification templates, and `consentAccepted === true`.
- **Spam Protection:** Hidden `website` / `companyWebsite` honeypot trap (rejects bots with HTTP `400` and zero email emission) plus multi-key rate limiting (`public:ip:contact` + `public:ip-email:contact` via `PostgresRateLimitStore` when SQL is configured or `MemoryRateLimitStore` otherwise).
- **Safe Non-PII Logging:** `logEvent('info', 'public_contact_inquiry_submitted', ...)` logs only `requestId`, `inquiryType`, `country`, `hasMessage`, `providerMode`, and `deliveryStatus`—never logging submitted names, emails, companies, or message bodies.
- **Honest Delivery Status:**
  - When Resend and `CONTACT_NOTIFICATION_EMAIL` are configured: sends inquiry email and returns `201` (`deliveredByEmail: true, deliveryStatus: 'sent'`), or `502` if provider send fails.
  - When running with `DevOutboxEmailProvider` or missing recipient address: returns `202` (`deliveredByEmail: false`) and explicitly informs the user that live outbound email delivery is not configured in the current environment.

---

## 3. UI Components Created & Updated
- `src/lib/publicRoutes.ts` — Path normalization, explicit public subpage matching, and per-route `<title>` / `<meta name="description">` definitions.
- `src/components/public/PublicLayout.tsx` — 3-zone responsive header (`NORUS QUOTEFLOW`, 5 nav links, single primary CTA), mobile drawer, and 4-column editorial footer.
- `src/components/public/GenuineUiPreview.tsx` — Code-rendered UI frames matching `DEMO-RFQ-2026-101` Comparative Matrix and Arithmetic Verification Gate.
- `src/components/public/PublicLandingPage.tsx` — Hero, pain points, 6-step workflow, verification proof, Honest Scope Transparency (`Verified` vs `Demo Only` vs `Not Yet Available`), FAQ, and conversion CTA.
- `src/components/public/PublicProductAndFeaturesPages.tsx` — `/product` and `/features` pages.
- `src/components/public/PublicPricingPage.tsx` — `/pricing` page with proposed tier cards (`Starter`, `Pro`, `Business`) and hypothesis/no-billing disclosures.
- `src/components/public/PublicDemoPage.tsx` — `/demo` page integrating live `demoModeEnabled` awareness.
- `src/components/public/PublicContactPage.tsx` — `/contact` accessible inquiry form with honest delivery UI states.
- `src/components/public/PublicTrustLegalPages.tsx` — `/privacy`, `/terms`, `/refund-policy`, `/security` review drafts.
- `src/components/public/PublicSiteRouter.tsx` — Unified router wrapper used in both `src/App.tsx` and SSR verification tests.

---

## 4. Automated & Browser E2E Verification (`Task 035` CI Integration)
- **Unit & SSR Coverage (`tests/publicWebsiteTask028.test.ts`):** Verifies canonical path matching, `<title>`/`<meta name="description">` per route, `GET /api/public/config` safe boolean exposure, and `POST /api/public/contact` field validation, honeypot rejection, and rate limiting.
- **Headless Chromium E2E (`tests/browserPublicWebsiteE2E.mjs`):** Wired into `.github/workflows/ci.yml` (`browser-e2e` job via `node --import tsx tests/browserPublicWebsiteE2E.mjs`) reusing the production `dist/` bundle. Verifies all public routes (`/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/security`) across desktop (`1440x900`) and mobile (`390x844`) viewports with zero horizontal overflow, review-draft legal disclosures, `/demo` sandbox gating, and `/contact` inquiry submission with zero console or page errors.

