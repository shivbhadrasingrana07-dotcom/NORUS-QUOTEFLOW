# NORUS QUOTEFLOW — Phase 3 Cloud & AI Monthly Operating Cost Model

**Pricing Verification Date:** 2026-12-09 (Official GCP, Neon, Cloudflare R2, Firebase, Resend, and Gemini API rates)  
**Reference FX Rate:** **1 USD = INR 84.50** (matching `REFERENCE_USD_RATES.INR` in `server/geminiExtractor.ts:36`; subject to market FX)  

> **Epistemic Transparency Rule:**
> - **Verified Facts:** Cloud SKU rates, always-free allowances, storage/request prices, and `gemini-4-hydrogen` per-million token rates below are sourced from current vendor documentation.
> - **Explicit Assumptions (Unverified Until Staging Benchmark):** Workload traffic volume, average DB growth, and per-quotation Gemini token consumption (`~4,500–8,500` illustrative tokens/quote range until `docs/PHASE3_GEMINI_COST_BENCHMARK.md` executes).

---

## 1. Verified Provider Pricing & Free-Tier Allowances (Dec 2026)

| Service | Free Tier / Allowance | Paid Unit Rates (Post-Free) | Hidden / Important Limit |
| :--- | :--- | :--- | :--- |
| **Google Cloud Run (`asia-south1`, Tier 1)** | **2M** req/mo, **180k** vCPU-s, **360k** GiB-s (request-based; `240k`/`450k` instance-based) | `$0.40/1M` req; `~$0.000024/vCPU-s`; `~$0.0000025/GiB-s` (instance-based: `$0.000018/vCPU-s`, `$0.000002/GiB-s`) | Request-based `min=0` spins down; `min=1` warm instance consumes `~2.592M` vCPU-s/mo even idle. |
| **Cloud SQL PG 16 (`asia-south1`, Mumbai)** | **None** | `db-f1-micro` `~$0.0105/hr` (`~$7.67/mo`); `db-g1-small` `~$0.035/hr` (`~$25.55/mo`); SSD `~$0.17–$0.19/GiB-mo`; Backups `~$0.08/GiB-mo` | Zonal shared-core has **no financial uptime SLA**; Regional HA `>=1 vCPU` needed for 99.95% SLA (`~$90–$140+/mo`). |
| **Neon PostgreSQL (`aws-ap-southeast-1`, SG)** | **100** CU-hrs/mo, **1 GB** storage, **5 GB** egress, **6-hr** history | Launch: `$0.106/CU-hr` + `$0.35/GB-mo` storage + `$0.20/GB-mo` history (`<=7d` PITR); Scale: `$0.222/CU-hr` (`<=30d` PITR) | Free auto-suspends after **5 min** idle (`500ms–2s` wake); Singapore vs Mumbai adds `~50–70ms` DB RTT. |
| **Cloudflare R2** | **10 GB/mo** storage, **1M** Class A, **10M** Class B, **$0 egress** | `$0.015/GB-mo` (`$0.0185/GB-mo` effective Jan 1, 2027 new / Mar 15, 2027 existing); `$4.50/1M` Class A; `$0.36/1M` Class B | Location hint `'auto'`/`apac` (no strict India-only residency lock). |
| **Google Cloud Storage (`asia-south1`, Mumbai)** | None in Mumbai (Always Free is US-only) | `~$0.026/GB-mo` Standard + **`$0.085/GB` internet egress** (`0–10 TB`) | Guaranteed Mumbai residency if enterprise buyers require Indian storage. |
| **Firebase Auth** | **50,000 MAUs/mo** free (Spark & Blaze) | `$0.0055/MAU` (`50k–100k`); SAML/OIDC `50` free then `$0.015/MAU` | B2B SaaS easily remains `$0` below 50k monthly users. |
| **Google Secret Manager** | **6** active secret versions + **10k** ops/mo | `~$0.06/active version/location/mo` + `$0.03/10k` access ops | NORUS requires `~12–16` versions per env -> small `~$0.40–$0.70/mo` overage. |
| **Resend Email** | **3,000/mo** free (**100/day** hard cap) | Pro **`$20/mo`** (`50,000/mo`; `$0.90/1k` extra) | **`100/day`** limit hits hard error `429` if spikes occur. |
| **Gemini API (`gemini-4-hydrogen`)** | Staging/Prod must use Paid Tier (no training on inputs) | **`$1.50 / 1M` input tokens**, **`$7.50 / 1M` output tokens** (incl. thinking), `$0.075/1M` cached | **Per-quote token count `UNVERIFIED` until Phase 3 benchmark runs.** |
| **Cloud Logging / Monitoring / Scheduler** | Logging **50 GiB/mo** (30d); Monitoring **150 MiB/mo** + GCP metrics; Scheduler **3 jobs** | Logging `$0.50/GiB` over; Monitoring `$0.2580/MiB` custom; Scheduler `$0.10/job/mo` | Stays **`$0/mo`** at low/moderate SME usage. |

---

## 2. Usage Tier Scenarios & Explicit Modeling Assumptions

| Assumption Parameter | **Tier A: Low-Cost Staging** | **Tier B: Early Production Pilot** | **Tier C: Growth SaaS** | **Tier D: Scale SaaS** |
| :--- | :---: | :---: | :---: | :---: |
| Active Customer Orgs | 0 (1–2 QA test orgs) | 3 SME orgs | 15 SME orgs | 60 SME orgs |
| Monthly AI Extractions (`gemini-4-hydrogen`) | 100 synthetic test runs | 450 quotes | 2,500 quotes | 12,000 quotes |
| Assumed Mean Tokens / Quote *(UNVERIFIED)* | `5,000` in / `1,500` out | `5,000` in / `1,500` out | `5,000` in / `1,500` out | `5,000` in / `1,500` out |
| Assumed Illustrative Cost / Quote | `~$0.01875` (`INR 1.58`) | `~$0.01875` (`INR 1.58`) | `~$0.01875` (`INR 1.58`) | `~$0.01875` (`INR 1.58`) |
| Stored Quotation PDFs/XLSXs | `< 0.5 GB` | `3 GB` (`+2 GB/mo` net) | `25 GB` | `120 GB` |
| Monthly File Egress (Presigned Views) | `< 1 GB` | `5 GB` | `30 GB` | `150 GB` |
| Emails / Month | `< 200/mo` (`< 20/day`) | `~800/mo` (`< 50/day`) | `~4,500/mo` (`> 100/day` bursts) | `~20,000/mo` |
| DB Size & Cloud Run Traffic | `< 0.5 GB`; `< 25k` reqs | `2 GB`; `~150k` reqs (`min=0` or `min=1`) | `10 GB`; `~800k` reqs (`min=1`) | `40 GB`; `~3.5M` reqs (`min=2`) |

---

## 3. Monthly Fixed vs Variable Cost Projection (USD & INR)

| Cost Line Item | **Tier A: Min-Cost Staging** *(Neon Free + R2)* | **Tier A2: Parity Staging** *(Cloud SQL Micro + R2)* | **Tier B: Pilot Production** *(Cloud SQL Small + R2, `min=1`)* | **Tier C: Growth SaaS** *(Cloud SQL HA/Pro + R2 + Resend Pro)* | **Tier D: Scale SaaS** *(Cloud SQL HA + R2/GCS + Resend Pro)* |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Compute: Cloud Run (`asia-south1`)** | `$0.00` (Free Tier, `min=0`) | `$0.00` (Free Tier, `min=0`) | `$12.00 – $22.00` *(assumes `min=1` 1 vCPU/512MB warm instance minus free allowance)* | `$28.00 – $45.00` | `$65.00 – $95.00` |
| **Database: PostgreSQL 16** | **$0.00** (Neon Free SG) | `$9.50 – $11.50` (Cloud SQL `db-f1-micro`, 10GB + PITR) | `$29.00 – $32.00` (Cloud SQL `db-g1-small`, 20GB + PITR) | `$95.00 – $135.00` (Cloud SQL Regional HA `2vCPU/4GB` or Neon Scale) | `$160.00 – $240.00` (Cloud SQL HA `2–4vCPU` + 50GB) |
| **Storage: Private Files** | `$0.00` (R2 Free 10 GB) | `$0.00` (R2 Free 10 GB) | `$0.00` (R2 Free) *(GCS Mumbai alt: `~$0.50`)* | `$0.25 – $0.40` (R2 `$0.015–0.0185/GB`) *(GCS Mumbai alt: `~$3.20` w/ 30GB egress)* | `$2.00 – $3.00` (R2 `$0` egress) *(GCS Mumbai alt: `~$15.80` w/ 150GB egress)* |
| **Auth: Firebase Auth** | `$0.00` | `$0.00` | `$0.00` (`<50k MAU`) | `$0.00` (`<50k MAU`) | `$0.00` (`<50k MAU`) |
| **Secrets: Secret Manager** | `$0.40 – $0.70` (`~14` versions) | `$0.40 – $0.70` | `$0.40 – $0.70` | `$0.50 – $0.80` | `$0.50 – $1.00` |
| **Email: Resend** | `$0.00` (Free) | `$0.00` (Free) | `$0.00` (Free `<100/day`) | `$20.00` (Resend Pro) | `$20.00` (Resend Pro) |
| **Obs: Logging / Scheduler / Monitor** | `$0.00` | `$0.00` | `$0.00` | `$0.00 – $2.00` | `$3.00 – $10.00` |
| **Subtotal Fixed/Base Infra** | **`~$0.40 – $0.70/mo`** | **`~$9.90 – $12.20/mo`** | **`~$41.40 – $54.70/mo`** | **`~$143.75 – $203.20/mo`** | **`~$250.50 – $349.00/mo`** |
| **Variable: Gemini API *(UNVERIFIED est.)*** | `~$1.88` (100 quotes) | `~$1.88` (100 quotes) | `~$8.44` (450 quotes) | `~$46.88` (2,500 quotes) | `~$225.00` (12,000 quotes) |
| **TOTAL EST. MONTHLY (USD)** | **`~$2.30 – $2.60/mo`** | **`~$11.80 – $14.10/mo`** | **`~$50 – $63/mo`** | **`~$191 – $250/mo`** | **`~$476 – $574/mo`** |
| **TOTAL EST. MONTHLY (INR @ 84.5)** | **`~₹195 – ₹220/mo`** | **`~₹1,000 – ₹1,190/mo`** | **`~₹4,225 – ₹5,325/mo`** | **`~₹16,140 – ₹21,125/mo`** | **`~₹40,220 – ₹48,500/mo`** |

---

## 4. Sensitivity & Cost-Reduction Levers

1. **Cloud Run `min-instances=0` vs `1`:** Keeping `min-instances=0` in Pilot (`Tier B`) saves `~$12–$20/mo` (`~₹1,000–₹1,700/mo`) at the cost of a ~1.5–3s cold start on the first morning request (`server` startup + Postgres pool connect). Recommended for Staging & sub-5 customer pilots; enable `min-instances=1` once daily paying SMEs use approvals continuously.
2. **Gemini Token Sensitivity:**
   - If real 5–10 page valve/pump PDFs average `15,000` input + `4,000` output tokens instead of `5,000`/`1,500`, per-quote cost rises from `$0.019` (`₹1.60`) to **`$0.0525` (`₹4.44`)** — making Tier D AI cost `$630/mo` instead of `$225/mo`.
   - Mitigation levers built into `server/usagePolicy.ts`: `AI_MAX_PDF_PAGES` (clamp to `15`), `AI_MAX_OUTPUT_TOKENS` (`4096–8192`), `AI_MONTHLY_TOKEN_BUDGET` hard org cap, and zero-AI deterministic parsing path for `.xlsx`/`.xls`/`.csv` spreadsheets if needed.
3. **Spreadsheet Extraction Cost Advantage:** Spreadsheets parsed via `spreadsheetWorker.mjs` extract tabular text before Gemini (`input` tokens only for compact structured rows, zero multimodal PDF page rendering), making `.xlsx` quotes dramatically cheaper than scanned PDFs.
