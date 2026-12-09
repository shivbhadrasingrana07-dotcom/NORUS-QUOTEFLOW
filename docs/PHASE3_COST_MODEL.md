# NORUS QUOTEFLOW — Phase 3 Cloud & AI Monthly Cost Model (Phase 3A Recalculated)

**Pricing Verification Date:** 2026-12-09  
**Reference FX Rate:** **1 USD = INR 84.50** (matching `server/geminiExtractor.ts:36`; subject to +/-5% market FX variance)  

> **MANDATORY FINANCIAL DISCLAIMER:**  
> **None of the scenarios below constitute a guaranteed monthly bill.** Actual invoices fluctuate with FX, regional GCP SKU adjustments, query volume, storage growth, egress patterns, and unverified Gemini token counts. Every table below explicitly isolates:
> - **[VERIFIED]:** Published vendor SKU rates & free-tier limits checked 2026-12-09.
> - **[ESTIMATED]:** Regional multipliers (`~1.25×` `asia-south1` Mumbai over `us-central1` Cloud SQL rates) or config assumptions — **verify exact INR/USD SKU quotes in the live Google Cloud Pricing Calculator before budget sign-off**.
> - **[UNVERIFIED]:** Illustrative traffic, storage, email, and Gemini per-quotation token consumption until `GATE-13` benchmark executes.

---

## 1. Officially Verified Unit Rates & Allowances (2026-12-09)

| Component | Tag | Free Tier / Allowance | Verified Paid Unit Rates | Important Billing / Technical Limit |
| :--- | :---: | :--- | :--- | :--- |
| **Cloud Run (`asia-south1`, Tier 1)** | **[VERIFIED]** | **2M** req/mo, **180k** active vCPU-s, **360k** GiB-s (request-based) | Requests `$0.40/1M`; Active CPU `~$0.000024/vCPU-s`; Idle `min-instances` CPU `~$0.0000025/vCPU-s`; Memory `~$0.0000025/GiB-s`; GCP Internet Egress (`~0.085–$0.12/GB`) | Request-based `min=1` (`1 vCPU / 512 MiB`) pays idle rate `~$6.48` CPU + `~$2.34` RAM net (`~$8.82/mo` idle floor) before active compute. |
| **Cloud SQL PG 16 — Shared Core** *(Dev/Parity Staging ONLY)* | **[VERIFIED / EST]** | **None** | `db-f1-micro` `~$0.0105/hr` (`~$7.67/mo`); `db-g1-small` `~$0.035/hr` (`~$25.55/mo`); SSD `~$0.17–$0.19/GiB-mo`; Backups `~$0.08/GiB-mo` | **NO Cloud SQL SLA (`max_connections`: `25` micro / `50` small). Forbidden for production or SLA pilots.** |
| **Cloud SQL PG 16 — Dedicated Core** *(Pilots & Prod)* | **[ESTIMATED ~1.25× US]** | **None** | Verified `us-central1` Enterprise base: Zonal `$0.0413/vCPU-hr` + `$0.007/GiB-hr`; Regional HA `$0.0826/vCPU-hr` + `$0.014/GiB-hr`. Applied `~1.25×` Mumbai estimate: `db-custom-1-3840` Zonal `~$61.60/mo` compute / Regional HA (`99.95% SLA`) `~$123.30/mo` compute + SSD/backups | **99.95% SLA requires Regional HA dedicated core.** Verify exact `asia-south1` SKUs in GCP Pricing Calculator. |
| **Neon PostgreSQL (`aws-ap-southeast-1`)** | **[VERIFIED]** | **100** CU-hrs, **1 GB**, **5 GB** egress, **6h** history | Launch `$0.106/CU-hr` + `$0.35/GB-mo` + `$0.20/GB-mo` history (`<=7d` PITR); Scale `$0.222/CU-hr` (`<=30d` PITR) | 5-min auto-suspend (`500ms–2s` cold wake); SG location (`~50–70ms` RTT to Mumbai). Synthetic staging ONLY. |
| **Cloudflare R2** | **[VERIFIED]** | **10 GB/mo**, **1M** Class A, **10M** Class B, **$0 egress** | `$0.015/GB-mo` (`$0.0185/GB-mo` eff. Jan 1, 2027 new / Mar 15, 2027 existing); `$4.50/1M` Class A; `$0.36/1M` Class B | Supports `eu`/`us`/`fedramp` only; **NO India-only residency** (`apac` is best-effort hint only). |
| **Google Cloud Storage (`asia-south1`)** | **[VERIFIED]** | **None in Mumbai** (Always Free is US-only) | `~$0.026/GB-mo` Standard + **`$0.085/GB`** internet egress (`0–10 TB`) | True `asia-south1` (Mumbai) object residency when contractually mandated. |
| **Firebase Auth** | **[VERIFIED]** | **50,000 MAUs/mo** (Spark & Blaze) | `$0.0055/MAU` (`50k–100k`); SAML/OIDC `50` free then `$0.015/MAU` | `$0` across all 5 B2B SME scenarios (`<50k MAUs`). |
| **Google Secret Manager** | **[VERIFIED]** | **6** versions, **10k** ops/mo | `~$0.06/active version/mo` + `$0.03/10k` ops | `~14` versions per env -> `~$0.50–$0.70/mo` overage. |
| **Resend Transactional Email** | **[VERIFIED]** | **3,000/mo** (**100/day** hard cap) | Pro **`$20.00/mo`** (`50,000/mo`; `$0.90/1k` extra) | `100/day` Free limit throws `429` during burst invite/reset days. |
| **Gemini API (`gemini-4-hydrogen`)** | **[VERIFIED RATE / UNVERIFIED USAGE]** | Staging/Prod require Paid Tier (no training) | **`$1.50/1M` input**, **`$7.50/1M` output** (incl. thinking), `$0.075/1M` cached (`generativelanguage.googleapis.com` global) | Vertex AI `asia-south1` regional rates (`UNVERIFIED` surcharge). Token usage per PDF is **`UNVERIFIED`**. |
| **Cloud Logging / Monitoring / Scheduler** | **[VERIFIED]** | **50 GiB/mo** logs (30d), **150 MiB/mo** custom metrics, **3** Scheduler jobs | Logs `$0.50/GiB` over; Monitoring `$0.2580/MiB` custom; Scheduler `$0.10/job/mo` | Stays `$0` through Growth; small overage modeled in Scale. |

---

## 2. Five-Scenario Workload & Tax Assumptions

| Scenario Parameter **[UNVERIFIED Usage Assumptions]** | **1. Min-Cost Synthetic Staging** | **2. Parity Staging (Mumbai)** | **3. Controlled Pilot** *(2 DB Variants Shown)* | **4. Growth SaaS** | **5. Scale SaaS** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Active SME Orgs / Data Policy | QA Only (Synthetic) | QA Only (Synthetic) | 3 Pilot Orgs | 15 Orgs | 60 Orgs |
| Cloud Run Configuration (`asia-south1`) | `min=0`, `max=2` | `min=0`, `max=3` | `min=1` (1 vCPU/512MB Request-based) | `min=1` (1 vCPU/1GiB) | `min=2` (2 vCPU/1GiB) |
| Cloud Run Req / Compute Active / Egress | 25k req, <1 GB egress | 40k req, <1 GB egress | 150k req, 3 GB egress | 800k req, 12 GB egress | 3.5M req, 50 GB egress |
| PostgreSQL Database Spec | Neon Free (SG, No SLA) | Cloud SQL `db-f1-micro` (Mumbai, No SLA) | **3a:** `db-custom-1-3840` Zonal (No HA SLA)<br>**3b:** `db-custom-1-3840` Regional HA (**99.95% SLA**) | `db-custom-2-7680` Regional HA (**99.95% SLA**) | `db-custom-4-15360` Regional HA (**99.95% SLA**) |
| Private Storage Volume / Monthly Egress | `<0.5 GB` / `<1 GB` | `1 GB` / `<1 GB` | `3 GB` / `5 GB` | `25 GB` / `30 GB` | `120 GB` / `150 GB` |
| Monthly AI Extractions (`5k in / 1.5k out` **[UNVERIFIED]**) | 100 test extractions | 100 test extractions | 450 quotes | 2,500 quotes | 12,000 quotes |
| Monthly Transactional Emails | `<200/mo` (<20/day) | `<200/mo` (<20/day) | `~800/mo` (<50/day) | `~4,500/mo` (>100/day bursts) | `~20,000/mo` |

---

## 3. Recalculated Monthly Cost Breakdown Across All 5 Scenarios (Pre-Tax + 18% GST/RCM)

| Cost Component | **1. Min-Cost Synthetic Staging** | **2. Parity Staging** | **3a. Pilot (Zonal Dedicated Beta)** | **3b. Pilot (Regional HA 99.95% SLA)** | **4. Growth SaaS (Regional HA)** | **5. Scale SaaS (Regional HA)** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Database** (Compute + SSD + PITR Backups) | **$0.00** *(Neon Free)* | **$10.40** *(`f1-micro`, 10GB SSD+bak — No SLA)* | **$67.00** *(Est. `1-3840` Zonal, 20GB — No HA SLA)* | **$132.50** *(Est. `1-3840` HA, 20GB — 99.95% SLA)* | **$270.00** *(Est. `2-7680` HA, 50GB — 99.95% SLA)* | **$539.00** *(Est. `4-15360` HA, 100GB — 99.95% SLA)* |
| **Compute (Cloud Run)** *(Request-based + `min-instances`)* | **$0.00** *(Free Tier)* | **$0.00** *(Free Tier)* | **$10.50** *(`min=1` idle `$8.82` + active)* | **$10.50** | **$16.00** *(1GiB + 800k req)* | **$42.00** *(`min=2` + 3.5M req)* |
| **Cloud Run Networking / Egress** *(`~0.10/GB` est.)* | **$0.00** | **$0.00** | **$0.30** | **$0.30** | **$1.20** *(12 GB)* | **$5.00** *(50 GB)* |
| **Private File Storage** *(Default R2 vs `[Alt: GCS Mumbai]`)* | **$0.00** *(R2 Free)* | **$0.00** *(R2)* `[~$0.10 GCS]` | **$0.00** *(R2 Free)* `[~$0.50 GCS]` | **$0.00** *(R2 Free)* `[~$0.50 GCS]` | **$0.38** *(R2)* `[~$3.20 GCS]` | **$2.20** *(R2)* `[~$15.87 GCS]` |
| **Transactional Email (Resend)** | **$0.00** *(Free)* | **$0.00** *(Free)* | **$0.00** *(Free)* | **$0.00** *(Free)* | **$20.00** *(Pro)* | **$20.00** *(Pro)* |
| **Secrets, Auth, Logging, Monitor, Scheduler** | **$0.50** *(Secrets)* | **$0.50** *(Secrets)* | **$0.70** *(Secrets)* | **$0.70** *(Secrets)* | **$1.50** | **$8.00** *(Logs/Metrics overage)* |
| **Base Infra Subtotal (Excl. AI & Tax)** | **`$0.50`** | **`$10.90`** | **`$78.50`** | **`$144.00`** | **`$309.08`** *(R2)* | **`$616.20`** *(R2)* |
| **Gemini API COGS `[UNVERIFIED est. @ $0.01875/quote]`** | `$1.88` | `$1.88` | `$8.44` | `$8.44` | `$46.88` | `$225.00` |
| **Pre-Tax Total (USD)** | **`~$2.38`** | **`~$12.78`** | **`~$86.94`** | **`~$152.44`** | **`~$355.96`** | **`~$841.20`** |
| **Pre-Tax Total (INR @ `84.50`)** | **`~₹201`** | **`~₹1,080`** | **`~₹7,346`** | **`~₹12,881`** | **`~₹30,079`** | **`~₹71,081`** |
| **+18% Indian GST / RCM Gross Cash Outflow** *(Claimable as ITC if B2B GSTIN registered)* | **`~₹237`** | **`~₹1,274`** | **`~₹8,668`** | **`~₹15,200`** | **`~₹35,493`** | **`~₹83,876`** |

---

## 4. Indian GST, Reverse Charge Mechanism (RCM) & Sensitivity Notes

1. **Google Cloud India Pvt Ltd (Cloud Run, Cloud SQL, GCS Mumbai, Secret Manager, Cloud Logging):** Issues domestic INR tax invoices with **18% GST** (enter your company GSTIN in the Cloud Billing Payments profile *before* invoice generation to claim **100% B2B Input Tax Credit via GSTR-2B**).
2. **Foreign Vendors (Resend, Cloudflare R2, Neon, Non-Resident AI Studio Billing):** Foreign SaaS invoices omit Indian GST, triggering **18% IGST under Reverse Charge Mechanism (RCM)** in GSTR-3B for GST-registered Indian businesses (requiring monthly cash IGST payment before claiming matching ITC; uncredited entities absorb `+18%` permanently).
3. **Token Sensitivity:** If real SME multi-page valve/pump PDFs average `15,000` input + `4,000` output tokens (`~$0.0525/quote`), Scale AI COGS jumps from `$225/mo` to **`$630/mo` (`₹53,235` pre-tax)**. Always enforce `AI_MAX_PDF_PAGES` and `AI_MONTHLY_TOKEN_BUDGET` from `GATE-13` telemetry.
