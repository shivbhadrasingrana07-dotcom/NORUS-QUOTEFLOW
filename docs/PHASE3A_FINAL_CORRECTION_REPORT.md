# NORUS QUOTEFLOW — Phase 3A Final Architecture Correction & Staging Gate Audit Report

**Audit Date:** 2026-12-09 (Read-Only Engineering & Cloud Architecture Audit)  
**Product:** NORUS QUOTEFLOW (AVORA B2B Procurement Quotation Intelligence SaaS)  
**Action Boundary:** Zero cloud provisioning, zero billing activation, zero deployments, zero DNS changes, zero live Gemini calls, zero git commits/pushes.  

---

## 1. Corrections Made Across Phase 3 Documentation (Sections A–F)

| Audit Area | Flaw Identified in Initial Phase 3 Docs | Phase 3A Correction Applied Across All 8 Docs |
| :--- | :--- | :--- |
| **A. Cloud SQL Machine Selection & SLA** | Initial docs placed `db-g1-small` (shared-core) into `Tier B: Early Pilot Prod`. Shared-core tiers (`db-f1-micro`, `db-g1-small`) have **no Cloud SQL SLA** and tight `max_connections` (`25`/`50`). | Strictly separated **(1) Synthetic QA Staging** (Neon Free / `f1-micro`), **(2) Parity Staging** (`f1-micro`/`g1-small`, synthetic only), **(3a) Beta Pilot Zonal** (`db-custom-1-3840` Zonal, no HA SLA), and **(3b/4) SLA-Backed Paid Pilot & Production** (**`db-custom-1-3840` Regional HA minimum for 99.95% SLA**, scaling to `db-custom-2-7680` / `4-15360` HA). Added connection formula (`SQL_POOL_MAX=5` for small tiers). |
| **B. Private Object Storage Residency** | Initial summary implied R2 only lacked Mumbai pinning via `'auto'` hint without stating exact supported hard jurisdictions or processing exposure. | Documented official Cloudflare R2 rules: hard Jurisdictional Restrictions support **only `eu`, `us`, and `fedramp` (Enterprise)**; `apac` is a best-effort latency hint with **zero India residency guarantee**. Designated **Google Cloud Storage `asia-south1` (Mumbai)** (via existing S3 HMAC interop) as mandatory whenever Indian contractual/DPDP residency applies. |
| **C. Gemini Privacy, Retention & Pricing** | Initial docs omitted explicit API endpoint behavior (`generativelanguage.googleapis.com` vs Vertex AI) and Paid-Tier **55-day** abuse-monitoring retention policy. | Verified `server/geminiExtractor.ts:32, 153-160` uses **`gemini-4-hydrogen`** against **Gemini Developer API (`generativelanguage.googleapis.com`)**. Clarified: Paid Tier disables model training, **but retains prompts/PDFs for 55 days globally and gives NO India-only processing guarantee**. Documented `Vertex AI (vertexai: true, location: 'asia-south1')` path for Mumbai residency + ZDR. Kept per-quote cost **`UNVERIFIED`**. |
| **D. Cost Model Recalculation** | Initial model priced Pilot with shared-core `db-g1-small`, estimated `min=1` Cloud Run imprecisely (`$12–$22`), omitted explicit Cloud Run egress lines, and omitted Indian **18% GST / RCM**. | Recalculated all 5 scenarios from verified unit rates (`$0.0000025/vCPU-s` Cloud Run request-based `min=1` idle rate, `$0.0413/vCPU + $0.007/GiB` US Cloud SQL base × `~1.25` Mumbai estimate, explicit Cloud Run egress), tagged every line `[VERIFIED]` / `[ESTIMATED]` / `[UNVERIFIED]`, added **+18% GST / Foreign SaaS RCM**, and explicitly barred treating any estimate as a guaranteed bill. |
| **E. Technical Blocker Code Audit** | Initial readiness score (`86/100`) flagged `frame-src` and `.healthcheck` as watch items rather than confirming concrete code collisions in `ExtractionReviewPane.tsx`, Neon `-pooler` lock behavior, and retry token nulls. | Lowered engineering score to **82/100**. Documented exact line-level evidence for all 8 items (`E.1`–`E.8`) — **confirming `E.2` as a real open code defect** (`ExtractionReviewPane.tsx:599-600` `<iframe src={signedUrl}>` vs `server.ts:532` missing `s3Origin` in `frame-src`) and **`E.6` Neon `-pooler` advisory lock incompatibility**. Kept all 8 items **OPEN**. |
| **F. Revised Staging Gate** | Initial 13-gate table did not separate `GATE-07` (`frame-src` PDF preview), `GATE-08` (CORS + cross-origin download UX), pool sizing (`GATE-05`), or dedicated SLA DB tier (`GATE-16`). | Expanded to a 16-gate `GATE-01`..`GATE-16` acceptance matrix requiring **synthetic data ONLY in staging** until all mandatory gates pass. |

---

## 2. Evidence & Authoritative Sources Used

### 2.1 Verified Repository Code Evidence
- `server/geminiExtractor.ts:32, 153-160, 667-720, 926-939` (`GEMINI_EXTRACTION_MODEL = 'gemini-4-hydrogen'`, default `GoogleGenAI` Developer API client, `callWithTimeoutAndRetry` timeout/retry behavior).
- `server.ts:521-547, 2835-2938, 3163-3284, 3386-3451` (`buildProductionCspPolicy`, `skipInlineDataUrl: true`, reservation rollback usage logging, `/api/documents/:docId/signed-url`, `/api/ops/maintenance`, `keepAliveTimeout=65s` & `SIGTERM` drain).
- `src/components/ExtractionReviewPane.tsx:117-156, 597-615` (direct `<iframe src={resolvedDocumentUrl}>` and cross-origin `<a download>` behavior).
- `server/objectStorage.ts:244-252, 366-446` (path-style S3 signing, `response-content-disposition=inline`, `GET /.healthcheck` expecting `200`/`404`).
- `server/firebase-admin.ts:25-70` (`resolveFirebaseCheckRevoked()` mandatory `true` in production).
- `src/db/index.ts:91-233` (`SQL_POOL_MAX=10` clamped `1..50`, `isPgBouncerPoolerHost()` omitting startup `statement_timeout`).
- `server/maintenance.ts:47, 114-150` & `server/migrationRunner.ts:32` (session-level `pg_try_advisory_lock` IDs `842910384721` and `739104285109`).
- `server/pgStore.ts:4256-4323, 4632-4663` (`ai_token_usage_logs` persistence on commit & release).

### 2.2 Verified External Policy & Pricing Sources (Checked 2026-12-09)
- **Google Cloud SQL Documentation:** Shared-core (`db-f1-micro`, `db-g1-small`) explicitly excluded from Cloud SQL SLA; `99.95%` SLA requires Dedicated-Core Enterprise + Regional HA; default `max_connections` (`25` micro, `50` small, `100` at 3.75 GiB); `us-central1` Enterprise vCPU/RAM rates (`$0.0413/vCPU-hr` + `$0.007/GiB-hr` Zonal, `2×` Regional HA), with Mumbai typically ~20–30% higher.
- **Cloudflare R2 Documentation:** Jurisdictional Restrictions support `eu`, `us`, `fedramp` only; `apac` is best-effort Location Hint without border residency guarantee; `$0.015/GB-mo` rising to `$0.0185/GB-mo` in early 2027, `$0` egress.
- **Google Gemini API / Vertex AI Documentation:** Developer API (`generativelanguage.googleapis.com`) Paid Tier stops model training **but enforces 55-day global abuse-monitoring retention and lacks India-only residency / ZDR**; Vertex AI `asia-south1` provides regional residency & ZDR eligibility. Published `gemini-4-hydrogen` Global Standard rates: `$1.50/1M` input, `$0.075/1M` cached, `$7.50/1M` output (incl. thinking).
- **Cloud Run Pricing:** Tier 1 request-based billing reduces `min-instances` idle vCPU rate to `$0.0000025/vCPU-s` (vs `$0.000024` active), plus `$0.0000025/GiB-s` memory after `180k`/`360k` free monthly allowances.
- **India GST / RCM Rules:** Google Cloud India Pvt Ltd bills domestic 18% GST (ITC via GSTR-2B); non-resident foreign SaaS (Resend, R2, Neon) requires 18% IGST RCM under GSTR-3B for GST-registered businesses.

---

## 3. Updated Cost Assumptions Summary (`PHASE3_COST_MODEL.md`)

| Scenario | Primary DB Selection | Pre-Tax USD (Est.) | Pre-Tax INR (`84.5`) | +18% GST/RCM Gross Cash | Billing Guarantee |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **1. Min-Cost Synthetic Staging** | Neon Free (`aws-ap-southeast-1`) | `~$2.38/mo` | `~₹201` | `~₹237` | **Not guaranteed** (Test tokens unverified) |
| **2. Parity Staging** | Cloud SQL `db-f1-micro` (Mumbai, No SLA) | `~$12.78/mo` | `~₹1,080` | `~₹1,274` | **Not guaranteed** (Synthetic only) |
| **3a. Controlled Pilot (Beta Zonal)** | `db-custom-1-3840` Zonal (No HA SLA) | `~$86.94/mo` | `~₹7,346` | `~₹8,668` | **Not guaranteed** (Est. `1.25×` US + unverified AI) |
| **3b. Controlled Paid Pilot (SLA)** | **`db-custom-1-3840` Regional HA (99.95% SLA)** | **`~$152.44/mo`** | **`~₹12,881`** | **`~₹15,200`** | **Not guaranteed** (Recommended paid pilot floor) |
| **4. Growth (15 Orgs)** | `db-custom-2-7680` Regional HA (99.95% SLA) | `~$355.96/mo` | `~₹30,079` | `~₹35,493` | **Not guaranteed** (Verify GCP Calculator + Gemini) |
| **5. Scale (60 Orgs)** | `db-custom-4-15360` Regional HA (99.95% SLA) | `~$841.20/mo` | `~₹71,081` | `~₹83,876` | **Not guaranteed** |

---

## 4. Remaining Open Technical & Governance Blockers (8 Items)

1. **`E.1` (Open):** S3/R2 `.healthcheck` returning `403` vs `404` under `ListBucket`-omitted IAM (`server/objectStorage.ts:424-446`).
2. **`E.2` (Open — Code Fix Required):** Inline PDF `<iframe src={signedUrl}>` blocked by enforced production CSP omitting `s3Origin` from `frame-src` (`ExtractionReviewPane.tsx:599-600` vs `server.ts:532`).
3. **`E.3` (Open):** Bucket CORS configuration + cross-origin `<a download>` ignored on `inline` presigned URLs.
4. **`E.4` (Open):** Cloud Run SA `roles/firebaseauth.viewer` IAM + Firebase Authorized Domains for `checkRevoked=true`.
5. **`E.5` (Open):** Enforcing `SQL_POOL_MAX=5` on small tiers (`max_connections=25` on `db-f1-micro`).
6. **`E.6` (Open):** Avoiding Neon `-pooler` transaction pooling for session-level `pg_try_advisory_lock` in maintenance & migration jobs.
7. **`E.7` (Open):** Unexecuted PITR clone restore drill + Bucket Object Versioning recovery test.
8. **`E.8` (Open):** Live Gemini token cost benchmark (`UNVERIFIED`), `thoughtsTokenCount` inclusion check, and `45s` timeout/`429` retry null-telemetry accounting gap.
9. **Governance (`GATE-15`):** Legal counsel sign-off on DPDP Act 2023, R2 vs GCS `asia-south1`, and Gemini Developer API 55-day global logs vs Vertex AI `asia-south1`.

---

## 5. Revised Architecture Recommendations

1. **Staging (Zero Customer Data):** Cloud Run `asia-south1` (`min=0, max=3`, `SQL_POOL_MAX=5`) + Neon Free SG (`-pooler` app, direct endpoint for `ops:maintenance`/migrations) OR `db-f1-micro` Mumbai + Cloudflare R2 (with `.healthcheck` seeded + CORS configured) + Cloud Run Maintenance Job.
2. **Paid Pilot & Production:** Cloud Run `asia-south1` (`min=1`, Request-Based billing) + **Dedicated-Core Cloud SQL Regional HA (`db-custom-1-3840` HA minimum for 99.95% SLA)** + **Google Cloud Storage `asia-south1`** (if Indian residency mandated; else R2) + evaluate migrating `server/geminiExtractor.ts` to **Vertex AI (`vertexai: true, location: 'asia-south1'`)** under GCP ZDR/DPA for enterprise Indian manufacturers.

---

## 6. Final Readiness Decision: **NO-GO Today -> CONDITIONAL GO**

- **Immediate Deployment Status:** **`NO-GO`** — external infrastructure is unprovisioned and **`E.2`** (enforced production CSP blocking signed PDF `<iframe>` previews) is a confirmed open code blocker.
- **Controlled Staging Status:** **`CONDITIONAL GO`** strictly for **synthetic non-customer data** once **`E.2`** is patched, staging infrastructure (`GATE-01..GATE-12`) is provisioned per `docs/PHASE3_DEPLOYMENT_RUNBOOK.md`, and staging never touches real customer/supplier records.
- **Paid Pilot / Production Gate:** Strictly blocked (`NO-GO`) until **`GATE-13`** (live synthetic Gemini benchmark), **`GATE-14`** (isolated PITR clone drill), **`GATE-15`** (Indian legal DPDP/residency sign-off), and **`GATE-16`** (Cloud SQL Dedicated Regional HA SLA upgrade) pass.
