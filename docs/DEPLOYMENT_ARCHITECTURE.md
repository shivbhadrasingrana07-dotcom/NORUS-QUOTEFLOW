# NORUS QUOTEFLOW — Deployment Architecture & Provider-Neutral Hosting Guide

**Primary Reference Architecture:** Google Cloud Run + Cloud SQL for PostgreSQL 16 + S3-Compatible Private Object Storage (Cloudflare R2 or AWS S3) + Resend + Firebase Authentication  
**Application Runtime:** Node.js `22 LTS` monolith (`Express 4` API + static Vite `dist/` SPA on single `PORT`, default `3000`)

> **Important Repository Note:** The repository currently packages build/start directly via `package.json` (`npm run build && npm start`) and includes **no checked-in `Dockerfile`**. Deploy either with Google Cloud Buildpacks / Render / Railway Node native builders (`npm ci && npm run build`, start command `npm start`) or use the reference multi-stage container pattern in Section 4.

---

## 1. Runtime Request & Data Architecture

```text
  Browser Clients (Desktop / Mobile)
        │ HTTPS (Custom Domain + TLS / Proxy)
        ▼
  Load Balancer / Edge Proxy (sets X-Forwarded-For / X-Forwarded-Proto; TRUST_PROXY_HOPS)
        │ HTTP Keep-Alive (Server keepAliveTimeout=65s > 60s GFE/LB idle)
        ▼
  Express 4 Server (server.ts — Node 22 LTS, Single Container/Process per Replica)
   ├─ Static Vite 8 SPA (dist/) + SSR-matched public SEO metadata
   ├─ Security Middleware: Helmet/CSP (CSP_MODE=enforce), HSTS, CSRF, strict CORS
   ├─ Postgres Rate Limiter (rate_limit_buckets, HMAC-keyed /24 & /64 IP prefixes)
   ├─ Isolated Spreadsheet Worker (child_process.spawn spreadsheetWorker.mjs, 128 MB / 5s)
   └─ Scheduled Maintenance (pg_try_advisory_lock(739104285109) or ops:maintenance CLI)
        │                  │                     │                     │
        ▼                  ▼                     ▼                     ▼
  PostgreSQL 15+/16   Private S3/R2        Resend API           Gemini API
  (21 App Tables +    (AWS SigV4 only;     (Verification,       (server-only
   schema_migrations)  local rejected       Reset, Invites,      @google/genai;
                       in prod; 0003        /contact leads)      AI_* cost guards)
                       outbox retries)
```

### Multi-Replica Horizontal Scaling Design
NORUS QUOTEFLOW is stateless across HTTP replicas when configured for production:
- **Sessions & CSRF:** Persisted in PostgreSQL `sessions` (`nf_session` cookie hashed SHA-256), never in-process memory.
- **Rate Limiting:** Persisted in PostgreSQL `rate_limit_buckets` (`PostgresRateLimitStore`).
- **Uploaded Supplier Files:** Persisted in S3/R2 (`STORAGE_PROVIDER=s3`); local disk fallback is rejected in `NODE_ENV=production`.
- **Quota Reservations:** Atomic row-level `FOR UPDATE` locking on `organizations` + `ai_extraction_reservations`.
- **Background Cleanup:** Protected by PostgreSQL session advisory lock (`pg_try_advisory_lock`) so concurrent replicas never double-run cleanup batches.

---

## 2. Environment Separation Topology (Strict Non-Overlap)

| Resource | Local Dev / CI | Staging (`DEPLOY_ENV=staging`) | Production (`DEPLOY_ENV=production`) |
| :--- | :--- | :--- | :--- |
| **Compute** | Local `tsx server.ts` | Isolated Staging Service | Separate Production Service |
| **Database** | `DEMO_MODE=true` OR disposable `quoteflow_test` | Dedicated `quoteflow_staging` PG16 (Daily backups + 7d PITR) | Dedicated `quoteflow_prod` PG16 (Daily backups + 7d+ PITR) |
| **Object Bucket** | `data/private-storage/` (dev/test only) | Dedicated private staging bucket | Separate private prod bucket (versioning ON, public block ON) |
| **Secrets** | `.env` gitignored / CI ephemeral | Staging Secret Manager set (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, keys) | Distinct Production Secret Manager set (zero shared keys) |
| **Auth / Email** | `DevOutboxEmailProvider` | Staging subdomain in Firebase + Resend | Custom prod domain in Firebase + verified Resend DNS |

Enforce separation automatically before every staging migration or preflight via `PROD_APP_URL`, `PROD_SQL_HOST`, `PROD_SQL_DB_NAME`, and `PROD_S3_BUCKET` checks in `npm run staging:preflight -- --env=staging`.

---

## 3. Provider-Neutral Hosting & Managed Service Comparison

*Cost bands below are **indicative reference ranges only** as of late 2026 (`1 USD ≈ ₹84.5`) and exclude heavy S3 egress, custom compliance add-ons, or high-volume Gemini token spend (`costVerified: false`). Always verify live provider pricing before provisioning.*

### A. Application Compute Hosting

| Platform | Free Tier & Caveats | Cold Start / Sleep Behavior | Disk, Bandwidth & India Latency | Indicative Pilot / Low-Traffic Cost | Fit Assessment |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Cloud Run** *(Primary Target)* | Monthly free tier (`2M` reqs, `180k` vCPU-s, `360k` GiB-s; `1 GB` North America egress). | Scales to `0` by default (`~1–3s` cold start); set `min-instances=1` in prod to eliminate cold starts. | Ephemeral container disk (`STORAGE_PROVIDER=s3` required). Regions: **`asia-south1` (Mumbai)** & `asia-south2` (Delhi). Native Unix socket Cloud SQL integration. | `₹0–₹400/mo` (`$0–$5`) at `min-instances=0`; `~₹1,200–₹2,200/mo` (`$14–$26`) with `min-instances=1` | **Recommended Primary:** Already matches codebase keep-alive (`65s`), `/cloudsql/...` socket path, and Secret Manager flow. |
| **Render** | Free web service spins down after **15 min inactivity** (`750` hrs/mo, `100 GB` bandwidth). | **~30–60s cold-start delay** on free tier; unusable for reliable B2B customer sessions unless paid `Starter ($7+/mo)`. | Ephemeral container FS on standard plans. Nearest Asia region: **Singapore** (higher RTT to Indian plants than Mumbai). | `$7–$25/mo` (`~₹600–₹2,100`) paid always-on instance | Good fast PaaS alternative if Mumbai latency isn't strictly required; set `TRUST_PROXY_HOPS=1`. |
| **Railway** | Trial credits expire (`$5` free trial once, then `$5/mo` Hobby minimum + usage). | Always-on within usage quota (can optionally enable serverless sleep). | Ephemeral default FS; built-in Postgres add-on. Asia-Southeast (Singapore) region. | `$5–$20/mo` (`~₹425–₹1,700`) usage-based | Simple developer UX, though lacks native Indian (`ap-south-1` / `asia-south1`) PoP and GCP Cloud SQL Private VPC parity. |
| **Fly.io** | Legacy free allowance phased out for new orgs (pay-as-you-go; tiny VMs `<$5/mo`). | Auto-stop/auto-start MicroVMs wake in `~300ms–1.5s`. | Ephemeral root disk unless attached volume; Mumbai (**`bom`**) region available. | `$5–$18/mo` (`~₹425–₹1,500`) | Strong Mumbai edge latency; requires explicit Postgres TLS (`SQL_SSL=true`) setup when pairing with Neon/Cloud SQL. |

### B. Managed PostgreSQL 15+/16 Database

| Provider | Free Tier & Retention Caveats | Connection & Scale Limits | India Region & PITR Support | Indicative Starter Paid Cost | Fit Assessment |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Cloud SQL (PG16)** | **No always-free tier** (`$90` trial credits only). | `SQL_HOST="/cloudsql/..."` Auth Proxy socket; `pg` pool max configured per service (`10` default). | **`asia-south1` (Mumbai)**; **7–35 day PITR** & automated daily snapshots. | `~₹900–₹2,800/mo` (`$11–$33`) shared-core `db-f1-micro`/`db-g1-small` (Zonal) | **Recommended Primary** alongside Cloud Run for lowest latency (`<2ms` Mumbai) and PITR reliability. |
| **Neon** | Free tier (`0.5 GB` storage, `190` compute hrs/mo, **5 min auto-suspend**). | Cold wake takes `~0.5–1.5s`; pooled host supported via `pg` TCP TLS (`SQL_SSL=true`). | AWS regions (**Singapore** closest; Mumbai on higher/enterprise plans); `24h` PITR free / `7–30d` paid (`$19+/mo`). | `$0` test / `$19+/mo` (`~₹1,600+`) Launch | Ideal low-cost **non-prod/staging preview** DB (`SQL_SSL=true`); check retention & Mumbai availability for prod. |
| **Supabase (Managed PG)** | Free tier (`500 MB` DB, **pauses after 7 days inactivity**, `2` active free projects). | Direct/Supavisor transaction pooler over TLS (`SQL_SSL=true`). | AWS **`ap-south-1` (Mumbai)** available! **7-day PITR requires Pro + add-on (`~$100+/mo`)**; Pro daily backups `7 days`. | `$25/mo` Pro (`~₹2,100`) without PITR add-on | Viable Postgres host in Mumbai (`ap-south-1`); do NOT rely on Supabase Auth/Storage—only PG `SQL_*` vars. |

### C. Object Storage, Email & Auth Dependencies

| Service | Free Tier & Limits | Production Caveat | Indicative Paid Tier | Fit Assessment |
| :--- | :--- | :--- | :--- | :--- |
| **Cloudflare R2** *(Storage)* | **`10 GB/mo` storage free**, `1M` Class A / `10M` Class B ops free, **`$0` egress fees**. | Requires non-public bucket + SigV4 keys (`S3_REGION=auto`, bucket CORS `GET` for browser previews). | `~$0.015/GB-mo` beyond 10 GB (`<₹200/mo` typical pilot) | **Best price/performance** for supplier quote PDFs/XLSXs with zero egress charges. |
| **AWS S3 (`ap-south-1`)** | No permanent free tier beyond 12-mo trial (`5 GB`). | Strict Mumbai data residency (`ap-south-1`), `Block Public Access`, IAM user policy scoped to bucket prefix. | `~$0.025/GB-mo` + `$0.109/GB` egress (`₹200–₹1,000/mo`) | Best if strict **India (`ap-south-1`) storage residency** is mandated by enterprise buyers. |
| **Resend** *(Email)* | `3,000` emails/mo free (`100/day` cap). | `100/day` limit & 1 verified domain on free tier; requires DNS `SPF`/`DKIM`/`DMARC`. | `$20/mo` Pro (`~₹1,700`, `50k` emails/mo) | Required in `NODE_ENV=production` (`createEmailProvider()` fails closed without it). |
| **Firebase Auth** | Free Spark plan (`50k` MAUs). | Must add staging/prod domains to **Authorized Domains** + grant Cloud Run SA Identity Toolkit read permission (`FIREBASE_CHECK_REVOKED=true`). | Free for early-to-mid B2B scale | Already integrated cleanly for Google Sign-In alongside app-managed `scrypt` login. |

---

## 4. Reference Build & Container Deployment Pattern (No `Dockerfile` Checked In)

If deploying via container registry (Cloud Run, Fly.io, Render Docker), use a minimal Node 22 LTS container image (keep container stateless; do not store `/data` inside the image):

```dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --from=build /app/dist ./dist
COPY server ./server
COPY server.ts tsconfig.json ./
COPY src/types.ts ./src/types.ts
COPY src/db ./src/db
COPY src/lib ./src/lib
COPY drizzle ./drizzle
COPY scripts ./scripts
COPY firebase-applet-config.json metadata.json ./
EXPOSE 3000
CMD ["npm", "start"]
```

> **Note:** `scripts/` and `drizzle/` are copied alongside `src/db` so migration/maintenance jobs (`npm run db:migrate:schema`, `npm run ops:maintenance`, `npm run org:bootstrap-owner`) can execute from the same pinned release image as a Cloud Run Job or one-off operator task.
