# NORUS QUOTEFLOW — Phase 3 Master Completion Report

**Prepared:** 2026-12-09 (Read-Only Engineering & Cloud Architecture Audit)  
**Target Market:** Indian Manufacturing SMEs (Valves & Pumps, Precision Engineering, Auto-Components)  

---

## 1. Repository HEAD & CI Evidence

- **Local Workspace State (`/app/applet`):** Contains the complete Phase 2 security, dependency, Docker (`node:22-bookworm-slim`), and GitHub Actions (`npm ci --include=dev`) updates on top of the previously reported baseline `a999193c62a81a2cf05581ef1fa541070b2622b8`, plus handoff bundles in `reports/phase2-handoff/`.
- **Git History / Remote Boundary:** `.git` is **absent** in `/app/applet` (`NO_GIT_REPO`), so live `git rev-parse HEAD` and remote GitHub Actions API status cannot be fetched from this sandbox. Remote CI completion (`verify`, `browser-e2e`, `prod-csp-pg-e2e`, `docker-smoke`) is **owner-reported**, while local TypeScript lint, offline test suite, and Vite production build are verified directly on disk.

---

## 2. Technical Readiness Score: **86 / 100** (Engineering) — **NO-GO Today -> CONDITIONAL GO**

- **Application & Packaging Readiness (`86 / 100`):** Strong fail-closed runtime configuration guards (`DEMO_MODE`, secrets, storage, Resend), consolidated PostgreSQL `0000`–`0004` migrations with tenant integrity FKs, non-root `node:22-bookworm-slim` container, `spreadsheetWorker.mjs` sandbox, AI reservation/token budget controls, advisory-locked cleanup, and graceful `SIGTERM` drain (`65s` keepAlive).
- **Cloud Environment Readiness (`0 / 100` today):** Zero staging cloud services are provisioned yet (`Cloud Run`, `PostgreSQL`, `R2`/`GCS`, `Secret Manager`, `Resend DNS`, `Firebase Authorized Domains`, `Cloud Scheduler`), and Gemini token cost/live S3-CSP preview behavior remain unmeasured.

---

## 3. Blocking Issues Before Staging Sign-Off

| ID | Blocker | Impact | Documented Resolution |
| :--- | :--- | :--- | :--- |
| **BLK-01** | **Zero Cloud Infrastructure Provisioned** | Staging cannot run live; DB, bucket, secrets, DNS, and scheduler do not exist yet. | Execute `docs/PHASE3_DEPLOYMENT_RUNBOOK.md` Phases A–D. |
| **BLK-02** | **Firebase Domain & SA IAM Unconfigured** | Google Sign-In popup and `checkRevoked=true` token check will fail in staging. | Add `staging.<domain>` to Firebase Authorized Domains + grant Cloud Run SA Identity Toolkit read IAM. |
| **BLK-03** | **Gemini Cost Per Extraction `UNVERIFIED`** | Unit economics (`Starter`/`Pro`/`Business` tiers) and `AI_MONTHLY_TOKEN_BUDGET` lack empirical token data. | Execute 10-fixture synthetic benchmark (`docs/PHASE3_GEMINI_COST_BENCHMARK.md`). |
| **BLK-04** | **Two Storage/CSP Live Edge Cases Untested** | (1) Missing `.healthcheck` object returns `403` instead of `404` on `/api/health/ready` if IAM omits `ListBucket`; (2) `buildProductionCspPolicy()` omits `s3Origin` from `frame-src`. | Seed 0-byte `.healthcheck` object + test PDF preview/bucket CORS live in Gate `SEC-04` / `SEC-05`. |
| **BLK-05** | **Legal & Data Residency Review Pending** | DPDP Act 2023 + cross-border subprocessors (Gemini global inference, R2 global hint, Resend US) need counsel sign-off before real SME data. | Obtain qualified Indian legal review prior to pilot customer onboarding (`docs/PHASE3_SECURITY_AND_DATA_FLOW.md`). |

---

## 4. Recommended Infrastructure Architecture

- **Web/API Compute:** Google Cloud Run (`asia-south1`, Mumbai), single consolidated `node:22-bookworm-slim` service serving Vite `dist/` + Express API (`min-instances=0` in staging, `min=1` in pilot/growth production; `MAINTENANCE_INTERVAL_MINUTES=0`).
- **Database (PostgreSQL 16):**
  - *Minimum-Cost Ephemeral Staging:* **Neon PostgreSQL Free** (`aws-ap-southeast-1` Singapore, `-pooler` auto-supported by `src/db/index.ts`, 6h history, `$0/mo`; synthetic data only).
  - *Parity Staging & Production:* **Cloud SQL PG 16 (`asia-south1` Mumbai)** — `db-f1-micro` (`~$10/mo`) for parity staging; `db-g1-small` (`~$29–$32/mo`) for early pilot; **Regional HA (`>=2 vCPU`)** for `99.95%` SLA growth production.
- **Private Storage:** **Cloudflare R2** (`10 GB` free, `$0.015–$0.0185/GB-mo`, `$0` egress) default; swap env vars to **Google Cloud Storage `asia-south1` Mumbai** (`~$0.026/GB-mo` + `$0.085/GB` egress) when India-only object residency is contractually required.
- **Auth, Email, AI, Secrets, Ops:** Firebase Auth (`checkRevoked=true`), Resend (verified domain SPF/DKIM/DMARC), Gemini Paid-Tier API (`gemini-4-hydrogen`), Google Secret Manager (`STG_*`/`PROD_*`), and Cloud Scheduler triggering an isolated Cloud Run Job (`npm run ops:maintenance`) every 6 hours.

---

## 5. Monthly Cost Summary (2026-12-09 Verified Pricing + Illustrative AI Assumptions)

| Tier | Infra Base / Mo | Illustrative Gemini COGS *(UNVERIFIED)* | Estimated Total (USD) | Estimated Total (INR @ `84.5`) |
| :--- | :---: | :---: | :---: | :---: |
| **Tier A: Min-Cost Staging** *(Neon Free + R2 Free + Cloud Run `min=0`)* | `~$0.40 – $0.70` | `~$1.88` (100 test quotes) | **`~$2.30 – $2.60`** | **`~₹195 – ₹220`** |
| **Tier A2: Parity Staging** *(Cloud SQL `db-f1-micro` Mumbai + R2)* | `~$9.90 – $12.20` | `~$1.88` (100 test quotes) | **`~$11.80 – $14.10`** | **`~₹1,000 – ₹1,190`** |
| **Tier B: Early Pilot Prod** *(Cloud SQL `db-g1-small` + `min=1` Cloud Run)* | `~$41.40 – $54.70` | `~$8.44` (450 quotes) | **`~$50 – $63`** | **`~₹4,225 – ₹5,325`** |
| **Tier C: Growth SaaS** *(15 orgs, Regional HA PG, Resend Pro, R2)* | `~$144 – $203` | `~$46.88` (2,500 quotes) | **`~$191 – $250`** | **`~₹16,140 – ₹21,125`** |
| **Tier D: Scale SaaS** *(60 orgs, Scaled HA PG, Resend Pro, R2)* | `~$251 – $349` | `~$225.00` (12,000 quotes) | **`~$476 – $574`** | **`~₹40,220 – ₹48,500`** |

*(Gemini token assumptions of `5,000` input / `1,500` output tokens @ `$1.50/$7.50` per 1M tokens are **illustrative only** and unverified until Phase 3 benchmark runs.)*

---

## 6. Deliverable Index

1. `docs/PHASE3_STAGING_READINESS_AUDIT.md` — 14-domain engineering audit & blocker register.
2. `docs/PHASE3_INFRASTRUCTURE_ARCHITECTURE.md` — Topology, Cloud SQL vs Neon, R2 vs GCS, component matrix.
3. `docs/PHASE3_SECURITY_AND_DATA_FLOW.md` — Sensitive inventory, data-flow table, DPDP/residency flags, 13 security gates.
4. `docs/PHASE3_DATABASE_BACKUP_RESTORE.md` — RPO/RTO, pre-migration snapshot rules, PITR restore drill, SQL checks.
5. `docs/PHASE3_GEMINI_COST_BENCHMARK.md` — 10 synthetic SME quote fixtures, token cost equations, budget calibration.
6. `docs/PHASE3_COST_MODEL.md` — Verified Dec 2026 vendor SKUs, fixed vs variable breakdown across 5 tiers.
7. `docs/PHASE3_DEPLOYMENT_RUNBOOK.md` — Step-by-step staging build, migration, `--no-traffic` deploy, scheduler & rollback commands.
8. `docs/PHASE3_MASTER_COMPLETION_REPORT.md` — Consolidated Phase 3 executive summary and decision gate.

---

## 7. Final Readiness Decision: **NO-GO Today -> CONDITIONAL GO**

- **Immediate Deployment Status:** **`NO-GO`** until external infrastructure prerequisites (`BLK-01`, `BLK-02`) are provisioned.
- **Controlled Staging Status:** **`CONDITIONAL GO`** — codebase and Docker packaging are ready for staging provisioning following `docs/PHASE3_DEPLOYMENT_RUNBOOK.md`, provided:
  1. **Zero real customer/supplier data** enters staging;
  2. Paid-tier Gemini billing, Secret Manager, private R2/GCS (`.healthcheck` seeded + CORS configured), Firebase Authorized Domains, and Cloud Scheduler maintenance are configured;
  3. All 13 security gates (`SEC-01`..`SEC-13`), the 10-fixture Gemini cost benchmark, and one isolated PITR clone restore drill pass cleanly **before** any customer pilot onboarding.
