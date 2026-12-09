# NORUS QUOTEFLOW — Phase 3 Infrastructure Architecture Blueprint (Phase 3A Corrected)

**Target Market:** Indian Manufacturing SMEs (Valves & Pumps, Precision Engineering, Auto-Components)  
**Target Compute Region:** `asia-south1` (Mumbai, India)  
**Pricing & Policy Baseline:** 2026-12-09  

---

## 1. End-to-End Topology Diagram

```
                        +---------------------------------------+
                        |   Indian SME Buyers / Approvers       |
                        |   (Browser — React 19 SPA + HTTPS)    |
                        +-------------------+-------------------+
                                            |
                          TLS 1.3 + Enforced CSP + SameSite=Lax
                                            |
                                            v
+---------------------------------------------------------------------------------------+
|  Google Cloud Run Service (asia-south1, Mumbai) — NORUS QUOTEFLOW Monolith            |
|  Image: node:22-bookworm-slim (UID 1000, Port 3000, min=0 staging / min=1 pilot+prod) |
|  - Serves Vite dist/ static SPA + Express /api/*                                     |
|  - keepAliveTimeout=65s, headersTimeout=66s, TRUST_PROXY_HOPS=1                       |
|  - Isolated Node child worker for XLSX/XLS/CSV (env stripped)                       |
|  - Secrets injected via Google Cloud Secret Manager; SQL_POOL_MAX sized to DB limit   |
+------+--------------------+--------------------+--------------------+-----------------+
       |                    |                    |                    |
       | Unix Socket / TLS  | HTTPS + SigV4      | HTTPS JSON API     | HTTPS REST API
       |                    | Presigned URLs     |                    |
       v                    v                    v                    v
+--------------+   +------------------+  +---------------+   +------------------+
| PostgreSQL16 |   | Private Storage  |  | Gemini API    |   | Transactional    |
| Tiers:       |   | Option 1 (Cost): |  | Current code: |   | Email: Resend    |
| 1. Neon Free |   |  Cloudflare R2   |  |  Developer API|   | Verified Custom  |
|   (Synth QA) |   |  (NO India lock) |  |  (Global, 55d |   | Domain (SPF,     |
| 2. Cloud SQL |   | Option 2 (India  |  |  abuse logs)  |   | DKIM, DMARC)     |
|   Shared     |   |  Residency):     |  | India/ZDR Opt:|   |                  |
|   (Parity    |   |  GCS asia-south1 |  |  Vertex AI    |   |                  |
|   Stg ONLY)  |   |  (Mumbai S3-HMAC)|  |  (asia-south1)|   |                  |
| 3. Cloud SQL |   +------------------+  +---------------+   +------------------+
|   Dedicated  |
|   Zonal/HA   |
|  (Pilot/Prod)|
+------+-------+
       ^
       | pg_try_advisory_lock(842910384721)  [Direct session / Cloud SQL ONLY]
+------+-----------------------------------------------------------------------+
|  Cloud Scheduler (0 */6 * * *)  --->  Cloud Run Job: npm run ops:maintenance |
|  (Web containers set MAINTENANCE_INTERVAL_MINUTES=0)                         |
+------------------------------------------------------------------------------+
```

---

## 2. Environment-Tiered Database Architecture & Cloud SQL SLA Correction (Section A)

**Critical Google Cloud SQL SLA Rule:** Shared-core instances (`db-f1-micro` and `db-g1-small`) are **explicitly excluded from the Google Cloud SQL SLA** (zero financial uptime guarantee, throttled shared CPU, low `max_connections`: **`25`** and **`50`** respectively). **Shared-core instances MUST NOT be used for paying customer pilots or production.** Formal **99.95% SLA** requires **Dedicated-Core Cloud SQL Enterprise configured with Regional High Availability (HA)** (`Enterprise Plus` HA offers `99.99%`).

| Environment Stage | Recommended Database | Machine / Tier Spec | `max_connections` & App `SQL_POOL_MAX` | SLA Coverage | Estimated Infra Delta / Reasoning |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **1. Synthetic Dev / Ephemeral QA Staging** | **Neon Free** (`aws-ap-southeast-1`, SG) *(OR Cloud SQL `db-f1-micro` if zero SG cross-border needed)* | `1 GB` storage, `100` CU-hrs/mo, 5-min auto-suspend | Neon `-pooler` (`SQL_POOL_MAX=5`); direct host for `ops:maintenance` | **None** | **$0/mo** (Neon Free). Strictly synthetic data only; `~50–70ms` SG RTT and 6-hour history limit. |
| **2. Parity Staging (Pre-Cutover Mirror)** | **Cloud SQL PG 16 (`asia-south1`)** | `db-f1-micro` (`~0.6 GB` RAM) or `db-g1-small` (`~1.7 GB` RAM), 10 GB SSD | `25` (`f1-micro`) / `50` (`g1-small`); set **`SQL_POOL_MAX=5`**, `max-instances <= 3` | **None (Shared-core excluded)** | **`~$10–$31/mo`** (`f1-micro` `~$7.67` compute / `g1-small` `~$25.55` + SSD/PITR). Mirrors Cloud SQL Auth Proxy Unix socket & `<2ms` Mumbai latency without real customer data. |
| **3a. Controlled Pilot (Internal / Beta Tolerance)** | **Cloud SQL PG 16 (`asia-south1`) — Dedicated Zonal** | **`db-custom-1-3840`** (`1` dedicated vCPU, `3.75 GiB` RAM, 20 GB SSD, 7d PITR) | **`100`** default; set `SQL_POOL_MAX=8`, `max-instances <= 6` | **Zonal Dedicated (No Regional HA 99.95% SLA)** | **`~$67–$71/mo`** *(Est. `~1.25×` US base `$0.0413/vCPU-hr + $0.007/GiB-hr` + SSD/PITR)*. Eliminates noisy-neighbor CPU throttling; acceptable ONLY if pilot agreement explicitly allows zonal maintenance/outage windows. |
| **3b. Controlled Paid Pilot (SLA-Backed) & Production Pilot** | **Cloud SQL PG 16 (`asia-south1`) — Dedicated Regional HA** | **`db-custom-1-3840` Regional HA** (`1` vCPU, `3.75 GiB` RAM, active standby across 2 Mumbai zones, 14d PITR) | **`100`** default; `SQL_POOL_MAX=8` | **Yes — 99.95% Cloud SQL SLA** | **`~$132–$138/mo`** *(Est. `2×` zonal compute for active HA standby + HA SSD/backups)*. **Minimum recommended baseline for SLA-committed paying SMEs.** |
| **4. Growth / Scale Production** | **Cloud SQL PG 16 (`asia-south1`) — Dedicated Regional HA** | **Growth:** `db-custom-2-7680` HA (`2` vCPU, `7.5 GiB` RAM)<br>**Scale:** `db-custom-4-15360` HA (`4` vCPU, `15 GiB` RAM) | Growth **`200+`** / Scale **`400+`** *(tune flag + RAM safely)*; `SQL_POOL_MAX=10` | **Yes — 99.95% Cloud SQL SLA** | Growth **`~$260–$275/mo`**; Scale **`~$520–$560/mo`** *(Est. Mumbai dedicated rates; verify exact SKUs in GCP Calculator)*. |

> **Connection Pool Sizing Formula (`src/db/index.ts:91-233`):** Always enforce `(Cloud Run max_instances * SQL_POOL_MAX) + 10 (jobs/admin CLI) <= (DB max_connections * 0.80)`. Using default `SQL_POOL_MAX=10` on `db-f1-micro` (`max_connections=25`) with `max-instances=3` risks `too many clients` crashes; set **`SQL_POOL_MAX=5`** on small staging containers.

---

## 3. Object Storage & Jurisdiction Comparison (Section B)

`server/objectStorage.ts` implements generic AWS Signature V4 (`S3CompatibleStorageProvider`), making Cloudflare R2 and Google Cloud Storage (GCS via S3 Interoperability HMAC keys) interchangeable via env vars.

| Evaluation Dimension | **Cloudflare R2** | **Google Cloud Storage — `asia-south1` (Mumbai)** |
| :--- | :--- | :--- |
| **Hard Jurisdictional Restrictions Supported** | **ONLY `eu` (EU), `us` (United States), and `fedramp` (Enterprise only).** | **Native regional bucket pinning in `asia-south1` (Mumbai, India)** with GCP Cloud DPA & Organization Policy location constraints. |
| **India Residency Status** | **NO India-only residency guarantee.** `apac` is a **Location Hint only** (best-effort latency routing across Asia-Pacific). Does not legally or technically restrict storage/edge processing to India. | **Guaranteed India (`asia-south1`) at-rest residency** inside Mumbai zones (dual-zone/regional). |
| **Processing & Edge Exposure** | S3 API termination and Cloudflare edge network may handle metadata/requests outside India; Cloudflare bills from US/global entity (18% GST RCM consideration for Indian B2B). | Direct regional endpoint within Google Cloud India architecture; billed by Google Cloud India Pvt Ltd (domestic 18% GST with ITC). |
| **Free Tier** | **10 GB/mo**, **1M** Class A, **10M** Class B ops, **$0 egress**. | Always Free (`5 GB`) applies **only to `us-east1`/`us-west1`/`us-central1` — NO free tier in Mumbai (`asia-south1`)**. |
| **Verified Pricing (Dec 2026)** | `$0.015/GB-mo` (`$0.0185/GB-mo` eff. Jan 1, 2027 new / Mar 15, 2027 existing); `$4.50/1M` Class A; `$0.36/1M` Class B; **$0 egress**. | **`~$0.026/GB-mo`** Standard Mumbai + **`$0.085/GB`** internet egress (`0–10 TB` tier) + Class A/B ops (`$0.05/10k` Class A, `$0.004/10k` Class B). |
| **Code & CORS Behavior (`server/objectStorage.ts`)** | Supports path-style (`endpoint/bucket/key`). Requires bucket CORS `GET`/`HEAD` from `APP_URL` and seeding `0`-byte `.healthcheck` object if `ListBucket` omitted. | Works via `https://storage.googleapis.com` with GCS Interoperability HMAC keys; requires bucket CORS `GET`/`HEAD` from `APP_URL` and `.healthcheck` seeding check. |
| **Recommended Use** | **Minimum-Cost Synthetic Staging** and SMEs with **no India-residency contractual clause**. | **India-Residency Strict Production / Enterprise Indian SMEs** requiring Mumbai-locked document storage. |

---

## 4. AI Extraction Endpoint Architecture (Section C Summary)

- **Current Repo Implementation (`server/geminiExtractor.ts:32, 153-160`):**
  - Model ID: **`gemini-4-hydrogen`**.
  - Client call: `new GoogleGenAI({ apiKey })` -> defaults to **Gemini Developer API (`generativelanguage.googleapis.com`)**, **NOT** Vertex AI `asia-south1`.
  - **Consequence:** Paid-Tier Google AI Studio keys stop model training on prompts, **but retain requests for 55 days globally for abuse monitoring and provide NO India-only processing guarantee.**
  - **India-Residency / Zero Data Retention Upgrade Path:** If enterprise Indian buyers mandate Mumbai AI processing and zero 55-day retention logs, upgrade `getGeminiClient()` to **Vertex AI (`vertexai: true, location: 'asia-south1'`)** via Cloud Run ADC IAM + GCP Zero Data Retention approval (`PHASE3_SECURITY_AND_DATA_FLOW.md`).

---

## 5. Recommended Architecture Decision Matrix

| Track | Compute | Database (PG 16) | Private Storage | AI Endpoint | Estimated Monthly Base (Excl. Tax) |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **Track 1: Min-Cost Synthetic Staging** | Cloud Run `asia-south1` (`min=0`) | Neon Free (`aws-ap-southeast-1`, synthetic only) | Cloudflare R2 Free (`apac` hint, synthetic only) | Gemini Paid Dev API (`AI_MONTHLY_TOKEN_BUDGET` cap) | **`~$0.40 – $0.70` + test Gemini** |
| **Track 2: Parity Staging (Mumbai)** | Cloud Run `asia-south1` (`min=0`) | Cloud SQL `db-f1-micro` (`asia-south1`, synthetic only) | Cloudflare R2 Free OR GCS `asia-south1` (1 GB test) | Gemini Paid Dev API | **`~$10 – $13` + test Gemini** |
| **Track 3: Production / SLA-Backed Paid Pilot** | Cloud Run `asia-south1` (`min=1`) | **Cloud SQL `db-custom-1-3840` Regional HA** (`99.95% SLA`) *(or Zonal only with explicit pilot downtime waiver)* | **GCS `asia-south1`** (India residency) OR **R2** (zero-egress SME default) | **Vertex AI `asia-south1`** (if ZDR/India lock required) or Gemini Paid Dev API | **`~$148 – $160` + AI usage** *(HA)* / `~$82 – $93` *(Zonal non-SLA beta)* |
