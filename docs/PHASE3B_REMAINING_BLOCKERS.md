# NORUS QUOTEFLOW — Phase 3B Remaining External & Pre-Pilot Blockers

**As Of:** 2026-12-09 (Post-Phase 3B Local Code Resolution)  
**Scope Note:** All **local code-level** defects from Phase 3A (`E.2` CSP `frame-src`, `E.3` attachment download flow, `E.5` pool tier guards, `E.6` `-pooler` advisory-lock guards, `E.7` drill runbook, `E.8` null failure telemetry logging) are now patched and locally tested. The blockers below require **live cloud provisioning, external credentials/IAM, or legal sign-off** and therefore remain **OPEN**.

---

## 1. Remaining Staging Cutover Blockers (`BLK-01`..`BLK-04`)

| ID | Blocker | Impacted Gate(s) | Exact External Action Required to Close |
| :---: | :--- | :---: | :--- |
| **EXT-01** | **Unprovisioned Staging Cloud Resources & Secret Manager** (`E.5`) | `GATE-01..05`, `GATE-10..12` | Provision dedicated staging PostgreSQL (`Neon Free` or Cloud SQL `db-f1-micro`/`g1-small` with `SQL_POOL_MAX=5` and `max-instances<=3`), private S3/R2/GCS bucket, Resend DNS (`SPF`/`DKIM`/`DMARC`), Secret Manager secrets, and Cloud Scheduler job executing `ops:maintenance` on a **direct (non-`-pooler`)** host (`docs/PHASE3_DEPLOYMENT_RUNBOOK.md`). |
| **EXT-02** | **Bucket `.healthcheck` Marker + `GET`/`HEAD` CORS Live Probe** (`E.1`, `E.3`) | `GATE-06`, `GATE-07`, `GATE-08` | Apply least-privilege bucket IAM (`GetObject`, `PutObject`, `DeleteObject`, omitting `ListBucket`), upload 0-byte `.healthcheck` marker, configure `GET`/`HEAD` CORS for exact `APP_URL` only, verify `GET /api/health/ready -> 200`, and confirm PDF `<iframe>` + Attachment Download UX in browser under `NODE_ENV=production` + `CSP_MODE=enforce`. |
| **EXT-03** | **Firebase SA Identity Toolkit IAM & Authorized Domains** (`E.4`) | `GATE-09` | Grant Cloud Run SA `roles/firebaseauth.viewer` (+ `roles/serviceusage.serviceUsageConsumer` if cross-project) and register staging/prod domains in Firebase Console Authorized Domains for project `favorable-emblem-zxq1s`; run `staging:verify --mode=live-staging` with real token test. |
| **EXT-04** | **GitHub / Local `.env` Live Integration Verification Suite** | `GATE-01..12` | Execute `npm run staging:verify -- --mode=live-staging --confirm-live-staging` against provisioned staging (closing the `12` `NOT_RUN` checks) and confirm zero live `FAIL` items. |

---

## 2. Pre-Pilot & Production Blockers (`GATE-13`..`GATE-16`)

| ID | Blocker | Impacted Gate(s) | Exact Verification Required Before Paid Customer Pilots |
| :---: | :--- | :---: | :--- |
| **PRE-01** | **Live Synthetic Gemini Extraction Cost & Token Benchmark** (`E.8`) | `GATE-13` | Execute `RUN_LIVE_GEMINI_TESTS=true` across `10–25` synthetic manufacturing quotes (PDF, XLSX, JPG, WhatsApp text); verify `thoughtsTokenCount` billing inclusion vs disjointness, measure actual cost/quote (`UNVERIFIED` today), check `ai_token_usage_logs`, and calibrate `AI_MONTHLY_TOKEN_BUDGET`. |
| **PRE-02** | **Executed PITR Clone Restore & Versioned Object Drill** (`E.7`) | `GATE-14` | Execute the synthetic-data restore runbook in `docs/PHASE3_DATABASE_BACKUP_RESTORE.md` Section 3 against live staging, verify `RPO`/`RTO`, inspect all `22` tables and `0001` FKs, and record signed evidence in Section 5 before deleting the drill clone. |
| **PRE-03** | **Indian DPDP Act 2023 & Data Residency Legal Review** | `GATE-15` | Obtain qualified Indian legal counsel sign-off covering Cloudflare R2 (no India residency guarantee) vs **GCS `asia-south1`** and Gemini Developer API 55-day global retention vs **Vertex AI (`asia-south1`)** before onboarding real supplier GSTINs or customer RFQ BOMs. |
| **PRE-04** | **Dedicated-Core Cloud SQL Regional HA SLA Upgrade** | `GATE-16` | Upgrade paid pilot and production databases from shared-core staging tiers (`db-f1-micro`/`db-g1-small` — **no Cloud SQL SLA**) to minimum **Dedicated-Core `db-custom-1-3840` Regional HA** (`99.95%` SLA). |
| **TECH-05** | **Non-Blocking Backlog Items** | Backlog | Vite client bundle splitting (`vite.config.ts` manual chunks, `React.lazy` views, and dynamic PDF/XLSX exporter import) is **RESOLVED** locally (`dist/assets/index-*.js` ~`111 kB`, `0` chunk-size warnings). Remaining: monitor `firebase` transitive `@grpc/grpc-js` advisories (`4` high in `npm audit --omit=dev`; `@firebase/firestore` unused in app runtime). |
