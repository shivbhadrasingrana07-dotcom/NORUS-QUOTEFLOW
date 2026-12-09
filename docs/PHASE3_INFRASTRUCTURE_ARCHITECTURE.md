# NORUS QUOTEFLOW — Phase 3 Infrastructure Architecture Blueprint

**Target Market:** Indian Manufacturing SMEs (Valves & Pumps, Precision Engineering, Auto-Components)  
**Target Compute Region:** `asia-south1` (Mumbai, India)  
**Pricing Baseline Date:** 2026-12-09 (Official Vendor Documentation)  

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
|  Image: node:22-bookworm-slim (UID 1000, Port 3000, min-instances: 0 stg / 1 prod)    |
|  - Serves Vite dist/ static SPA + Express /api/*                                     |
|  - keepAliveTimeout=65s, headersTimeout=66s, TRUST_PROXY_HOPS=1                       |
|  - Isolated Node child worker for XLSX/XLS/CSV (env stripped)                       |
|  - Secrets injected at runtime via Google Cloud Secret Manager                        |
+------+--------------------+--------------------+--------------------+-----------------+
       |                    |                    |                    |
       | Unix Socket / TLS  | HTTPS + SigV4      | HTTPS JSON API     | HTTPS REST API
       | (SQL_PG_BOUNCER)   | Presigned URLs     |                    |
       v                    v                    v                    v
+--------------+   +------------------+  +---------------+   +------------------+
| PostgreSQL16 |   | Private Storage  |  | Gemini API    |   | Transactional    |
| Option A:    |   | Staging:         |  | gemini-4-     |   | Email: Resend    |
|  Neon (SG)   |   |  Cloudflare R2   |  | hydrogen      |   | Verified Custom  |
| Option B:    |   | Prod / India-    |  | (Server-only  |   | Domain (SPF,     |
|  Cloud SQL   |   | strict Alt:      |  | GEMINI_API_   |   | DKIM, DMARC)     |
|  (Mumbai)    |   |  GCS asia-south1 |  | KEY)          |   |                  |
+------+-------+   +------------------+  +---------------+   +------------------+
       ^
       | pg_try_advisory_lock(842910384721)
+------+-----------------------------------------------------------------------+
|  Cloud Scheduler (0 */6 * * *)  --->  Cloud Run Job: npm run ops:maintenance |
|  (Sets MAINTENANCE_INTERVAL_MINUTES=0 on web containers)                     |
+------------------------------------------------------------------------------+
       ^
       | Firebase Auth Identity (checkRevoked=true via Identity Toolkit IAM)
+------+-----------------------------------------------------------------------+
|  Firebase Authentication (Google OAuth + Email/Password + Authorized Domains)|
|  Cloud Logging (50 GiB free) + Cloud Monitoring (/api/health/ready uptime)   |
|  Optional ERROR_WEBHOOK_URL (3s timeout, secret-redacted 500 alerts)         |
+------------------------------------------------------------------------------+
```

---

## 2. Database Comparison: Cloud SQL PostgreSQL 16 vs Neon PostgreSQL

| Evaluation Criterion | **Option A: Neon PostgreSQL (Free / Launch)** | **Option B: GCP Cloud SQL PG 16 (`db-f1-micro` / `db-g1-small`)** |
| :--- | :--- | :--- |
| **India Region Availability** | **No Mumbai region.** Closest Asia region is Singapore (`aws-ap-southeast-1`). | **Yes — `asia-south1` (Mumbai)** co-located with Cloud Run. |
| **Network Latency to `asia-south1` Compute** | **~50–70 ms RTT** across public TLS (`SQL_SSL=true`) per query roundtrip. | **< 2 ms** over private Cloud SQL Auth Proxy Unix socket (`/cloudsql/...`). |
| **Connection Pooling** | Built-in PgBouncer (`-pooler` hostname). Supported natively by `src/db/index.ts` (`isPgBouncerPoolerHost` omits startup `statement_timeout`). | Direct socket/private IP pool (`SQL_POOL_MAX=10`, clamped `1..50`) with Cloud SQL Auth Proxy. |
| **Cold Start / Auto-Suspend** | Free tier suspends compute after 5 min idle (**~500ms–2s wake latency**). Paid Launch allows disable/longer idle. | Always running (no cold suspend on Cloud SQL; billed continuously). |
| **Point-in-Time Recovery (PITR) & Backups** | Free: **6-hour** restore history (`1 GB` storage cap, `100 CU-hr/mo`). Launch: **up to 7 days** PITR (`$0.35/GB-mo` + `$0.20/GB-mo` history). Scale: up to 30 days. | Configurable **7–35 days** automated daily backups + continuous WAL PITR (`~$0.08/GB-mo` backups, `~$0.17–$0.19/GiB-mo` SSD). |
| **Uptime SLA** | Free/Launch: No financial SLA; Enterprise/Scale custom/higher availability. | Zonal `db-f1-micro` / `db-g1-small`: **No financial uptime SLA**; **Regional HA (Enterprise/Plus `>=1 vCPU`)**: **99.95% SLA**. |
| **Verified Baseline Monthly Cost** | **$0/mo** (Free tier) for early staging; **$5–$25/mo** (Launch low usage at `$0.106/CU-hr`). | **`~$9–$12/mo`** (`db-f1-micro` + 10 GB SSD + backups); **`~$28–$31/mo`** (`db-g1-small` zonal); **`~$90–$140+/mo`** dedicated Regional HA. |
| **Recommended Environment Fit** | **Low-cost Ephemeral / Early QA Staging** (zero fixed DB bill while validating flows). | **Pre-Production Staging Parity & Production** (Indian residency, `<2ms` latency, Cloud IAM Auth Proxy). |

> **Architecture Decision:**
> - **Minimum-Cost Staging Path:** Cloud Run (`asia-south1`, `min-instances=0`) + **Neon Free (`aws-ap-southeast-1`)** + **Cloudflare R2 Free** + **Resend Free** + **Firebase Auth Free** = **~$0.50/mo** (essentially Secret Manager tiny overage + negligible Cloud Run/Gemini test tokens). Accept 50–70ms DB RTT and 6h free PITR strictly for non-customer synthetic staging.
> - **Production-Ready & Enterprise-Parity Staging Path:** Cloud Run (`asia-south1`, `min-instances=1` in prod) + **Cloud SQL PG 16 (`asia-south1`)** (`db-f1-micro` in staging, `db-g1-small` or Regional HA `db-custom` in production) + **Cloudflare R2** (or **GCS `asia-south1` Mumbai** when Indian data-residency is contractually required).

---

## 3. Storage Comparison: Cloudflare R2 vs GCS (`asia-south1`) vs AWS S3 (`ap-south-1`)

`server/objectStorage.ts` speaks standard AWS Signature V4 (`S3CompatibleStorageProvider`), making R2, GCS (via S3 Interoperability HMAC keys), and AWS S3 interchangeable through environment variables.

| Dimension | **Cloudflare R2 (Recommended Low-Cost Default)** | **Google Cloud Storage `asia-south1` (India Residency Option)** | **AWS S3 `ap-south-1` (Mumbai Alternative)** |
| :--- | :--- | :--- | :--- |
| **India Region Pinning** | Default `'auto'` location hint (`apac` hint available, **no strict Mumbai country lock**). | **Guaranteed `asia-south1` (Mumbai)** India residency. | **Guaranteed `ap-south-1` (Mumbai)** India residency. |
| **Free Tier** | **10 GB/mo** storage, **1M** Class A ops, **10M** Class B ops, **$0 egress**. | 5 GB-mo Always Free applies only to `us-east1`/`us-west1`/`us-central1` (**none in Mumbai**). | 12-month new-account free tier only (`5 GB`). |
| **Unit Cost (Dec 2026 Verified)** | **$0.015/GB-mo** (`$0.0185/GB-mo` effective Jan 1, 2027 new / Mar 15, 2027 existing); **$0.00 egress**. | **`~$0.026/GB-mo`** Standard Mumbai + **`$0.085/GB`** internet egress (0–10 TB). | `~$0.025/GB-mo` Standard Mumbai + `$0.109/GB` internet egress (`>100 GB`). |
| **Integration Notes** | Path-style URLs work natively (`https://<ACCT>.r2.cloudflarestorage.com`); configure CORS `GET` from `APP_URL`. | Requires GCS **Cloud Storage Interoperability HMAC keys** (`https://storage.googleapis.com`, path-style works cleanly). | Native path-style/SigV4; beware `ListBucket` omission causing `403` vs `404` on `.healthcheck`. |

---

## 4. Component-by-Component Specification & Environment Matrix

| Component | Staging Baseline Config | Production Baseline Config | Key Security & Ops Controls | Failure Mode & Fallback |
| :--- | :--- | :--- | :--- | :--- |
| **Compute (Cloud Run)** | `asia-south1`, 1 vCPU, 512 MiB–1 GiB RAM, `min=0`, `max=3`, concurrency `40`, req timeout `120s`, `MAINTENANCE_INTERVAL_MINUTES=0`. | `asia-south1`, 1–2 vCPU, 1 GiB RAM, `min=1`, `max=10`, concurrency `50`, `--cpu-boost`, `MAINTENANCE_INTERVAL_MINUTES=0`. | Non-root UID `1000`, `NODE_ENV=production`, `DEMO_MODE=false`, `CSP_MODE=enforce`, `COOKIE_SAMESITE=lax`, `TRUST_PROXY_HOPS=1`. | Container crash/unhealthy -> Cloud Run routes to healthy instance; `SIGTERM` drains up to 10s + `pool.end()`. |
| **Database (PostgreSQL 16)** | Neon Free (`-pooler`) OR Cloud SQL `db-f1-micro` (`asia-south1`), 10 GB SSD, `SQL_POOL_MAX=10`. | Cloud SQL PG 16 (`db-g1-small` pilot -> Regional HA 2 vCPU+ for SLA), 20+ GB SSD autoscale, 7–30d PITR. | Dedicated non-superuser app role (`SQL_USER`); separate admin role (`SQL_ADMIN_USER`) for DDL only; TLS or Unix socket. | `SQL_QUERY_TIMEOUT_MS=30000` prevents pileups; PgBouncer auto-detected on `-pooler`. |
| **Private Storage** | Cloudflare R2 bucket `norus-quoteflow-staging`, Block Public Access ON, bucket CORS `GET` from staging `APP_URL`. | R2 `norus-quoteflow-prod` (or GCS `asia-south1` if India lock required), Object Versioning ON, lifecycle rules. | Keys scoped `orgs/<org>/docs/<doc>/<file>`; signed GET `300s`; `storage_deletion_outbox` retries failures. | Outbox retries up to 10x with DB reference guard; upload rollback deletes object on DB error. |
| **Auth (Firebase)** | Existing project `favorable-emblem-zxq1s`; add `staging.<domain>` to Authorized Domains; SA Identity Toolkit IAM. | Dedicated production Firebase project recommended (clean tenant/user isolation from staging QA testers). | `FIREBASE_CHECK_REVOKED=true` mandatory in `server/firebase-admin.ts`; token `aud`/`iss` strictly checked. | Revoked Google user rejected immediately; Identity Toolkit outage falls back to valid existing Postgres session cookies. |
| **Secrets (Secret Manager)** | Staging secrets prefix `STG_*` (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `SQL_PASSWORD`, `S3_*`, `RESEND_API_KEY`, `GEMINI_API_KEY`, `MAINTENANCE_WEBHOOK_TOKEN`, `ERROR_WEBHOOK_URL`). | Distinct `PROD_*` secrets with zero overlap; separate IAM accessor service accounts (`sa-stg-app` vs `sa-prod-app`). | `staging:preflight` aborts if `PROD_*` variables collide with staging values; `logEvent()` redacts secret keys. | Missing secret blocks Cloud Run revision startup (fail-closed) rather than silently downgrading security. |
| **Email (Resend)** | Verified subdomain e.g. `mail.staging.<domain>`; `APPROVED_TEST_EMAILS` restricted during QA; Free tier (`3k/mo`, `100/day`). | Verified primary domain (`mail.<domain>`); SPF + DKIM + DMARC `p=quarantine`/`reject`; Pro (`$20/mo`) above `100/day`. | Rejects `@example.com` / `.local`; `10s` timeout + `2` retries; non-blocking invite/contact audit logging. | `100/day` Free cap hits HTTP `429` if exceeded -> upgrade to Pro (`50,000/mo`) before customer spikes. |
| **AI Extraction (Gemini)** | `GEMINI_API_KEY` (Paid Tier billing project, tight budget alert), `AI_MONTHLY_TOKEN_BUDGET` cap set from Phase 3 benchmark. | Paid Tier `GEMINI_API_KEY` with per-org quotas (`60` Starter / `250` Pro / `800` Business) + `AI_EXTRACTION_ENABLED` kill-switch. | Prompt excludes app secrets; spreadsheets parsed inside env-stripped `spreadsheetWorker.mjs`. | Toggle `AI_EXTRACTION_ENABLED=false` for instant `503` degradation; deterministic UI/manual entry keeps operating. |
| **Scheduled Ops (Cloud Scheduler + Job)** | Cloud Run Job executing `node --import tsx scripts/run-maintenance.ts`, triggered every 6h (`0 */6 * * *`) by Cloud Scheduler. | Same isolated Cloud Run Job pattern (preferred over HTTP webhook for zero ingress exposure and `>60s` safe execution). | Advisory lock `842910384721` prevents overlapping runs cleanly. | Missed run -> next 6h trigger catches up in batches of `500`; zero silent corruption. |
| **Observability** | Cloud Logging (JSON stdout via `logEvent`), 1 uptime check on `/api/health/ready`, `ERROR_WEBHOOK_URL` to staging Slack channel. | Cloud Logging (30d+ retention), Cloud Monitoring alert on `/api/health/ready != 200`, HTTP `5xx > 1%`, Cloud SQL CPU/disk `>80%`, outbox permanent failure alert. | `X-Request-Id` end-to-end correlation; all secrets & SQL URIs stripped before logs/webhooks. | Webhook unreachable -> `3s` abort without crashing request path; logs still persisted in Cloud Logging. |
