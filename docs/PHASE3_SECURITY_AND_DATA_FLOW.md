# NORUS QUOTEFLOW — Phase 3 Security Architecture, Data Flow & Revised Staging Gate (Phase 3A)

**Strict Staging Rule:** **Staging MUST use synthetic data ONLY (zero real supplier GSTINs, BOMs, quotes, or customer emails) until every applicable Gate (`GATE-01`..`GATE-16`) passes.**  

---

## 1. Sensitive Data Inventory & Exposure Boundaries

| Category | Examples | Primary Store | Third-Party Processing Exposure |
| :--- | :--- | :--- | :--- |
| **Commercial Pricing & BOMs** | Unit rates, line totals, discounts, P&F, freight, split awards, price history | Cloud SQL / Neon PG 16 (`quotations`, `awards`, `price_history`) | **Gemini API** receives line descriptions, UOMs & document contents during extraction. |
| **Supplier Tax & Contact PII** | Indian **GSTIN**, supplier names, phone/email contacts | PG 16 (`suppliers`) | Transmitted in quotation documents sent to Gemini API & stored in Object Storage (`R2`/`GCS`). |
| **Uploaded Quotation Files** | PDFs, scanned JPG/PNG/WEBP, XLSX/XLS/CSV, email quote text | Object Storage (`orgs/<org>/docs/<doc>/<file>`) | Sent as base64 inline data (PDF/image) or extracted sheet text (`.xlsx`/`.csv`) to Gemini API. |
| **User Auth & Audit Data** | User emails, password hashes, session IDs, CSRF tokens, audit logs | PG 16 (`users`, `sessions`, `audit_logs`) + Firebase Auth | **Firebase Auth** (Google Identity Toolkit); **Resend** (invite/reset/verification/contact emails). |
| **Cryptographic & API Secrets** | `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `SQL_PASSWORD`, `S3_*`, `RESEND_API_KEY`, `GEMINI_API_KEY` | Google Cloud Secret Manager (`STG_*` / `PROD_*`) | Stripped from `spreadsheetWorker.mjs` (`env: { NODE_OPTIONS: '' }`); scrubbed by `logEvent()` / `redactSensitiveText()`. |

---

## 2. Gemini API Privacy, Data Retention, Residency & Pricing Audit (Section C)

**Exact Verified Code Configuration (`server/geminiExtractor.ts`):**
- **Model Identifier (`line 32`):** `GEMINI_EXTRACTION_MODEL = 'gemini-4-hydrogen'`.
- **Client Initialization (`lines 153-160`):** `new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } })` — omits `vertexai: true` and `location`, so it targets the **Gemini Developer API (`generativelanguage.googleapis.com`)**, NOT Google Cloud Vertex AI.

| Policy / Pricing Dimension | Verified Fact for Current Code (`Gemini Developer API — Paid Tier`) | Vertex AI Alternative (`vertexai: true, location: 'asia-south1'`) |
| :--- | :--- | :--- |
| **Paid-Tier Data-Use Policy** | Google states Paid-Tier API inputs and outputs are **not used to train or fine-tune foundation models** (unlike Free Tier). | Never used to train Google foundation models under Google Cloud Enterprise terms. |
| **Data Retention & Abuse Monitoring** | **NOT Zero Data Retention (ZDR).** Paid-tier prompts, uploaded quotation PDFs, and model outputs are retained by Google for **55 days** for safety/abuse monitoring; flagged items may undergo authorized human review. | Supports formal **ZDR workflows** and project-controlled logging policies under Google Cloud enterprise agreements. |
| **Temporary Processing & Storage** | Prompts/files may be processed and transiently cached/stored globally wherever Google or its agents operate. | Compute/processing and data-at-rest pinned to **`asia-south1` (Mumbai)** when explicitly configured (`GOOGLE_CLOUD_LOCATION=asia-south1`). |
| **India-Only Residency Guarantee** | **NO.** Paid-tier `generativelanguage.googleapis.com` data protection (non-training) **DOES NOT guarantee India-only processing**. | **YES** (Mumbai regional processing commitment under Google Cloud regional terms & Cloud DPA). |
| **Official Model Pricing (`gemini-4-hydrogen`)** | Verified Global Standard Paid-Tier rates: **$1.50 / 1M input tokens**, **$0.075 / 1M cached input**, **$7.50 / 1M output tokens** (including reasoning/thinking tokens). | Vertex AI regional endpoints may incur slight regional premiums (**exact regional adjustment `UNVERIFIED`** until GCP calculator check). |
| **Token Usage & Per-Quote Cost** | **`UNVERIFIED`** (`costVerified: false`; zero live Gemini calls executed). Also note `server.ts` logs `usageAvailable: false` (`null`) on `45s` timeouts (`504`) and intermediate retry failures (`429`/`503`). | **`UNVERIFIED`** until benchmarked with real/synthetic fixtures. |

---

## 3. Cloudflare R2 vs GCS `asia-south1` Data Residency & Privacy Summary (Section B)

- **Cloudflare R2:** Official jurisdictional restrictions support **ONLY `eu`, `us`, and `fedramp` (Enterprise)**. **`apac` is a best-effort latency Location Hint only**, providing **no India-only residency or legal border guarantee**. S3 API access and metadata handling pass through Cloudflare's global edge/US corporate entity.
- **Google Cloud Storage (`asia-south1` Mumbai):** Guarantees physical storage inside Mumbai zones under Google Cloud India billing/DPA, interoperable with existing `S3CompatibleStorageProvider` via Cloud Storage HMAC keys (`https://storage.googleapis.com`). Recommended whenever Indian buyer contracts or DPDP Act 2023 counsel guidance mandate India-locked document storage.
- **DPDP Act 2023 Legal Gate:** Neither engineering team nor this audit makes legal compliance determinations; **qualified Indian legal counsel must approve cross-border subprocessors** (Gemini Developer API 55d global retention, R2 global routing, Resend US/global delivery) before real customer/supplier data is accepted.

---

## 4. Revised Staging Readiness & Security Gate Table (Section F)

> **Policy:** Staging operates strictly with synthetic fixtures only until `GATE-01` through `GATE-16` achieve **PASS** (with `GATE-13`, `GATE-14`, `GATE-15` required before customer pilot promotion).

| Gate ID | Requirement | Evidence Needed | Pass Criteria | Current Status | Blocking Severity |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **GATE-01** | Canonical Staging Infra Isolation | `npm run staging:preflight -- --env=staging` JSON + Cloud resource list | Zero overlap with `PROD_*` DB, bucket, secret names, or `APP_URL`; `failed === 0`. | **NOT RUN** *(Zero cloud infra)* | **Blocker** |
| **GATE-02** | `DEMO_MODE` Strictly Off & Auth Enforced | Live HTTP `GET /api/public/config` + unauth `GET /api/workspace` | `demoModeEnabled: false`; unauthenticated workspace API returns `401`. | **SYNTHETIC ONLY** | **Blocker** |
| **GATE-03** | Fail-Closed Secrets & Transport Security | Secret Manager IAM audit + HTTPS response header inspection | Distinct `>=32`-char `SESSION_SECRET` & `RATE_LIMIT_HMAC_SECRET`; `HSTS` + `SameSite=Lax; Secure; HttpOnly` present; zero `VITE_*` secrets in `dist/`. | **SYNTHETIC ONLY** | **Blocker** |
| **GATE-04** | Enforced CSP (Zero `unsafe-eval` / Wildcards) | HTTP `Content-Security-Policy` header check + Playwright DevTools console | Enforced CSP header active on `GET /`; zero inline eval or `*` wildcards. | **SYNTHETIC ONLY** | **Blocker** |
| **GATE-05** | Database Schema `0000`–`0004` & Pool Sizing | `db:migrate:schema -- --status --target=staging` + Cloud Run `SQL_POOL_MAX` env | All 5 versions `applied` (`healthy: true`); `(max_instances * SQL_POOL_MAX + 10) <= 0.8 * DB max_connections`. | **NOT RUN** | **Blocker** |
| **GATE-06** | Storage Health & Least-Privilege IAM (`.healthcheck`) | `GET /api/health/ready` + unsigned `curl` against bucket | `/api/health/ready` returns `200 ready` (`storage.ok: true`, avoiding missing-key `403` failure); unsigned bucket `GET` returns `403`/`401`. | **OPEN (`E.1` Gap)** | **Blocker** |
| **GATE-07** | **Inline PDF Preview Under Enforced CSP (`frame-src`)** | Live browser load of uploaded PDF in `ExtractionReviewPane` (`NODE_ENV=production`, `CSP_MODE=enforce`) | Signed PDF renders cleanly inside preview UI with **zero CSP `frame-src` console errors** (`E.2` CSP `frame-src` fixed in Phase 3B; verify live). | **CODE FIXED / LIVE PROBE PENDING** | **Blocker** |
| **GATE-08** | **Bucket CORS & Signed Download UX** | Bucket CORS XML/JSON export + live PDF preview/download browser test | Bucket CORS permits `GET`/`HEAD` from exact `APP_URL`; `300s` presigned GET succeeds; direct download saves cleanly (`?disposition=attachment` fixed in Phase 3B; configure bucket CORS live). | **CODE FIXED / BUCKET CORS PENDING** | **High / Blocker** |
| **GATE-09** | Firebase Authorized Domains & Revocation Check | Google Sign-In live test + `staging:verify --firebase-test-token=...` | Staging origin accepted by Firebase; Cloud Run SA passes `verifyIdToken(token, true)` via Identity Toolkit IAM. | **NOT RUN (`E.4`)** | **Blocker** |
| **GATE-10** | Transactional Email & Allowlist Guard | Resend domain DNS status (`Verified`) + test invite/reset to `APPROVED_TEST_EMAILS` | `SPF`/`DKIM`/`DMARC` verified; approved internal QA mailbox receives invite & reset email. | **NOT RUN** | **Blocker** |
| **GATE-11** | Tenant Isolation, RBAC & CSRF Enforcement | `npm run staging:verify -- --mode=live-staging --confirm-live-staging` | Missing `X-CSRF-Token` -> `403`; evil `Origin` -> `403`; Viewer write -> `403`; cross-org ID -> `404`. | **SYNTHETIC ONLY** | **Blocker** |
| **GATE-12** | Scheduled Maintenance Job & Pooler Lock Safety | Manual `gcloud run jobs execute norus-maintenance-staging` log + SQL check | Exits `0` (`ops_maintenance_cli_succeeded`); advisory lock `842910384721` executes on direct PG session (NOT Neon `-pooler`). | **NOT RUN (`E.6`)** | **Blocker** |
| **GATE-13** | Live Gemini Cost Benchmark & Timeout Telemetry | `ai_token_usage_logs` SQL export across `BM-01`..`BM-10` synthetic suite | `>=95%` clean accuracy, `0%` silent fabrication, `costVerified: true`, timeout/retry telemetry (`unavailableEventsCount`) measured & `AI_MONTHLY_TOKEN_BUDGET` set. | **UNVERIFIED (`E.8`)** | **Pre-Pilot Blocker** |
| **GATE-14** | Isolated Backup & PITR Clone Restore Drill | Timed `gcloud sql instances clone --point-in-time` / Neon branch restore + SQL suite | All 22 tables + `0001` FKs validated; RPO/RTO measured & recorded; drill clone deleted afterward. | **NOT RUN (`E.7`)** | **Pre-Pilot Blocker** |
| **GATE-15** | DPDP Act 2023 & Residency Legal Sign-Off | Written review memo from qualified Indian legal counsel | Approved customer DPA / privacy notice covering Gemini global 55d retention & R2 vs GCS `asia-south1`, OR Vertex AI + GCS Mumbai migration executed. | **PENDING** | **Pre-Pilot Blocker** |
| **GATE-16** | Cloud SQL Dedicated SLA Tier Upgrade (Pilots/Prod) | GCP Cloud SQL instance tier verification (`db-custom-1-3840` Regional HA or explicit pilot waiver) | Zero shared-core (`db-f1-micro`/`db-g1-small`) instances in production or SLA-backed customer pilots. | **NOT APPLICABLE YET (Staging)** | **Production / Paid Pilot Blocker** |
