# NORUS QUOTEFLOW — Phase 3 Master Completion Report (Phase 3A Corrected)

**Prepared:** 2026-12-09 (Phase 3A Independent Technical Audit & Architecture Correction — Read-Only)  
**Target Market:** Indian Manufacturing SMEs (Valves & Pumps, Precision Engineering, Auto-Components)  

---

## 1. Repository State & Verification Boundaries

- **Local Workspace State (`/app/applet`):** `.git` is absent (`NO_GIT_REPO`); contains Phase 2 hardening, `Dockerfile` (`node:22-bookworm-slim`), `.github/workflows/ci.yml` (`npm ci --include=dev`), and `reports/phase2-handoff/` atop reported pre-Phase-2 baseline `a999193c62a81a2cf05581ef1fa541070b2622b8`.
- **Verification Scope:** Remote GitHub Actions runs (`verify`, `browser-e2e`, `prod-csp-pg-e2e`, `docker-smoke`) are **owner-reported**. Local TypeScript lint (`tsc --noEmit`), Vite build, `npm test` (exit `0`, `0` failures offline), and `staging:verify --mode=synthetic` passed locally; live cloud connectivity and real Gemini extraction costs remain **`UNVERIFIED`**.

---

## 2. Readiness Score: **82 / 100** (Engineering) | **NO-GO Today -> CONDITIONAL GO**

*(Phase 3A revised engineering score from 86/100 to **82/100** after confirming a real code collision between `ExtractionReviewPane.tsx:599-600` direct `<iframe src={signedUrl}>` rendering and `server.ts:532` omitting `s3Origin` from enforced `frame-src`, alongside `E.1` `.healthcheck` `403/404`, `E.5` `SQL_POOL_MAX=10` vs `db-f1-micro` `25` limits, `E.6` Neon `-pooler` advisory lock incompatibility, and `E.8` timeout/retry token logging gaps.)*

---

## 3. Summary of Major Phase 3A Architecture Corrections

1. **Cloud SQL Machine Selection & SLA Exclusion (Sec A):** Shared-core instances (`db-f1-micro`, `db-g1-small`) carry **NO Cloud SQL SLA** and low `max_connections` (`25`/`50`). Restricted strictly to non-customer staging/parity; paid pilots and production require **Dedicated-Core Enterprise (`db-custom-1-3840` Regional HA minimum for 99.95% SLA)**, with Zonal dedicated (`~$67/mo` est.) permitted only for explicit non-SLA beta waivers.
2. **Object Storage Residency (Sec B):** Corrected Cloudflare R2 capability — R2 hard jurisdictions cover **only `eu`, `us`, `fedramp`**, while `apac` is a best-effort latency hint with **zero India-only guarantee**. Designated **Google Cloud Storage `asia-south1` (Mumbai)** via S3 HMAC interop as the required target when Indian data residency applies.
3. **Gemini Privacy, Retention, Residency & Pricing (Sec C):** Verified `server/geminiExtractor.ts:32, 153-160` pins **`gemini-4-hydrogen`** on **Gemini Developer API (`generativelanguage.googleapis.com`)**, NOT Vertex AI `asia-south1`. Clarified that Paid-Tier API keys disable model training **but retain inputs/PDFs for 55 days globally for abuse monitoring and give NO India-only processing guarantee**. Marked per-extraction cost **`UNVERIFIED`**.
4. **Recalculated 5-Tier Cost Model + Taxes (Sec D):** Recomputed all 5 tiers using request-based Cloud Run `min=1` idle vCPU pricing (`$0.0000025/vCPU-s`), dedicated-core Cloud SQL estimates (`~1.25×` US baseline), Cloud Run egress, and **18% Indian GST / Foreign SaaS RCM** (`~₹237` min staging -> `~₹15,200` SLA pilot -> `~₹83,876` scale gross cash outflow pre-ITC; **not guaranteed bills**).
5. **16-Gate Staging Matrix & Open Blockers (Sec E & F):** Replaced the 13-gate table with the 16-gate `GATE-01`..`GATE-16` framework, keeping all 8 open technical items (`E.1`–`E.8`) honestly marked **OPEN** until code fixes (`E.2`), bucket/IAM configs (`E.1, E.3, E.4`), or live drills (`E.6, E.7, E.8`) complete.

---

## 4. Recalculated Cost Snapshot (2026-12-09 SKUs + Unverified Usage Assumptions)

| Scenario | Database Tier | Pre-Tax Total (USD) | Pre-Tax INR (`84.5`) | +18% GST/RCM Cash |
| :--- | :--- | :---: | :---: | :---: |
| **1. Min-Cost Synthetic Staging** | Neon Free (SG, No SLA) | `~$2.38` | `~₹201` | `~₹237` |
| **2. Parity Staging (Mumbai)** | Cloud SQL `db-f1-micro` (No SLA) | `~$12.78` | `~₹1,080` | `~₹1,274` |
| **3a. Controlled Pilot (Zonal Beta)** | `db-custom-1-3840` Zonal (No HA SLA) | `~$86.94` | `~₹7,346` | `~₹8,668` |
| **3b. Controlled Paid Pilot (SLA)** | **`db-custom-1-3840` Regional HA (99.95% SLA)** | **`~$152.44`** | **`~₹12,881`** | **`~₹15,200`** |
| **4. Growth SaaS (15 SMEs)** | `db-custom-2-7680` Regional HA (99.95% SLA) | `~$355.96` | `~₹30,079` | `~₹35,493` |
| **5. Scale SaaS (60 SMEs)** | `db-custom-4-15360` Regional HA (99.95% SLA) | `~$841.20` | `~₹71,081` | `~₹83,876` |

---

## 5. Final Gate Decision: **CONDITIONAL GO for synthetic staging** *(Phase 3B Updated: `89 / 100`)*

- **Phase 3B Addendum (`docs/PHASE3B_MASTER_COMPLETION_REPORT.md`):** Local code blockers (`E.2` CSP `frame-src`, `E.3` attachment downloads, `E.5` staging pool guards, `E.6` `-pooler` advisory-lock guards, `E.7` PITR drill runbook, `E.8` null failure telemetry logging) are resolved and verified (`133/133` active unit tests pass; `6/6` Phase 3B checks pass).
- **Controlled Staging Status:** **`CONDITIONAL GO for synthetic staging`** strictly using synthetic non-customer data once external staging cloud resources (`docs/PHASE3_DEPLOYMENT_RUNBOOK.md` & `docs/PHASE3B_REMAINING_BLOCKERS.md`) are provisioned. Live cutover & paid customer pilots remain **`NO-GO`** until `GATE-13` (Gemini benchmark), `GATE-14` (PITR clone drill), `GATE-15` (DPDP legal review), and `GATE-16` (Dedicated SLA DB tier) are passed.
