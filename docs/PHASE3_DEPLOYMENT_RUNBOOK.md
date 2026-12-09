# NORUS QUOTEFLOW — Phase 3 Staging Deployment Runbook

**Environment Target:** Strictly `staging` (NEVER run these procedures against `production` without production change control).  
**Execution Principle:** Sequential gated progression — **do not cut over traffic** until preflight, migrations, private bucket checks, Firebase revocation, and synthetic smoke checks pass.

---

## Phase A — Adult Owner & Legal/Billing Prerequisites (External Console Actions)

1. **GCP Billing & Project Quota:** Ensure an adult-owned billing account is attached to the target GCP project; verify Cloud Run, Cloud SQL Admin, Artifact Registry, Secret Manager, Cloud Scheduler, and Cloud Build APIs are enabled.
2. **Gemini Paid Billing Key & Budget Alert:** Create a Paid-Tier Gemini API key linked to a billing project with a low staging budget cap (e.g., `$15/mo`) so zero customer/supplier training applies (`PHASE3_SECURITY_AND_DATA_FLOW.md`). **Never expose as `VITE_GEMINI_API_KEY`.**
3. **Domain & DNS Control:** Reserve a dedicated staging hostname (e.g., `staging.<domain>`) and an authenticated email sending subdomain (e.g., `mail.staging.<domain>`).
4. **Legal Sign-Off Gate (Before Pilot Customer Data):** Route `docs/PHASE3_SECURITY_AND_DATA_FLOW.md` (Section 4) to qualified Indian legal counsel regarding DPDP Act 2023 and cross-border subprocessors.

---

## Phase B — Provision Staging Core Infrastructure

1. **PostgreSQL 16 Provisioning (`asia-south1` or Neon Singapore Staging):**
   - **Minimum-Cost Staging (Neon SG):** Create project `norus-quoteflow-staging` in `aws-ap-southeast-1`, obtain `-pooler` hostname, create dedicated non-owner runtime role `qf_stg_app` (`SELECT/INSERT/UPDATE/DELETE` + sequence usage) and migration role `qf_stg_migrator`, confirm `SQL_SSL=true`.
   - **OR Parity Staging (Cloud SQL PG 16, Mumbai):**
     ```bash
     gcloud sql instances create norus-pg16-staging \
       --database-version=POSTGRES_16 \
       --tier=db-f1-micro \
       --region=asia-south1 \
       --storage-type=SSD --storage-size=10GB \
       --backup-start-time=20:30 --enable-point-in-time-recovery \
       --retained-backups-count=7
     gcloud sql databases create quoteflow_staging --instance=norus-pg16-staging
     ```
2. **Private Object Storage Bucket (`Cloudflare R2` or `GCS asia-south1`):**
   - Create bucket `norus-quoteflow-staging`.
   - Confirm **100% Block Public Access ON** (zero public `r2.dev` subdomain enabled).
   - Enable **Object Versioning**.
   - Configure bucket CORS allowing `GET`/`HEAD` solely from `https://staging.<domain>` (required if UI fetches signed files via browser `fetch()`).
   - Issue bucket-scoped S3 API token (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) and **upload an empty 0-byte `.healthcheck` object** (prevents `403 AccessDenied` on `/api/health/ready` if `ListBucket` is omitted from least-privilege IAM).
3. **Transactional Email (`Resend`):**
   - Add `mail.staging.<domain>` in Resend, publish DNS `SPF`, `DKIM`, and `DMARC` (`p=none` or `quarantine`) records, and verify status = **Verified**.
   - Generate a scoped sending API key (`RESEND_API_KEY`). Set `APPROVED_TEST_EMAILS` to internal QA addresses only.
4. **Google Secret Manager (`STG_*` Secrets):**
   - Create distinct staging secrets (never reuse dev or prod strings):
     - `STG_SESSION_SECRET` (`openssl rand -hex 32`)
     - `STG_RATE_LIMIT_HMAC_SECRET` (`openssl rand -hex 32` — **must differ from `STG_SESSION_SECRET`**)
     - `STG_SQL_PASSWORD`, `STG_S3_ACCESS_KEY_ID`, `STG_S3_SECRET_ACCESS_KEY`
     - `STG_RESEND_API_KEY`, `STG_GEMINI_API_KEY`
     - `STG_MAINTENANCE_WEBHOOK_TOKEN` (`openssl rand -hex 32`)
     - `STG_ERROR_WEBHOOK_URL` (Slack incoming webhook for `#norus-staging-alerts`)
   - Grant `roles/secretmanager.secretAccessor` exclusively to dedicated staging service account `sa-norus-staging@<PROJECT>.iam.gserviceaccount.com`.
5. **Firebase Authentication Wiring:**
   - In Firebase Console (`favorable-emblem-zxq1s`), add `staging.<domain>` (and temporary `*.run.app` URL if testing prior to custom domain) under **Authentication → Settings → Authorized domains**.
   - Grant `sa-norus-staging` **Firebase Authentication Viewer** (`roles/firebaseauth.viewer`) in GCP IAM so `FIREBASE_CHECK_REVOKED=true` token checks succeed.

---

## Phase C — Build Image, Snapshot & Apply PostgreSQL Schema

1. **Verify Clean CI Artifact & Build Container Image:**
   ```bash
   gcloud artifacts repositories create norus-containers \
     --repository-format=docker --location=asia-south1
   gcloud builds submit --tag asia-south1-docker.pkg.dev/<PROJECT>/norus-containers/quoteflow:<GIT_SHA> .
   ```
2. **Mandatory Pre-Migration Snapshot:**
   ```bash
   # Cloud SQL:
   gcloud sql backups create --instance=norus-pg16-staging --description="pre-init-0000-0004"
   # (Or Neon named snapshot in console)
   ```
3. **Run Offline Migration Dry-Run & Apply (`0000`..`0004`):**
   ```bash
   export DEPLOY_ENV=staging
   export SQL_HOST=... SQL_PORT=5432 SQL_DB_NAME=quoteflow_staging \
          SQL_USER=qf_stg_migrator SQL_PASSWORD=... SQL_SSL=true
   npm run db:migrate:schema -- --status --target=staging
   npm run db:migrate:schema -- --dry-run --target=staging
   npm run db:migrate:schema -- --apply --target=staging
   npm run db:migrate:schema -- --status --target=staging
   ```
   Confirm all 5 versions (`0000`–`0004`) report `effectiveState: "applied"` and `healthy: true`.

---

## Phase D — Deploy Staging Cloud Run Service (`--no-traffic` First) & Maintenance Job

1. **Run Offline Preflight Gate Locally Against Non-Production Staging Env:**
   ```bash
   # Provide PROD_APP_URL, PROD_SQL_DB_NAME, PROD_S3_BUCKET to prove zero collision
   npm run staging:preflight -- --env=staging
   ```
   Require `failed: 0` before continuing.
2. **Deploy Cloud Run Staging Revision With Zero Traffic Initially:**
   ```bash
   gcloud run deploy norus-quoteflow-staging \
     --image asia-south1-docker.pkg.dev/<PROJECT>/norus-containers/quoteflow:<GIT_SHA> \
     --region asia-south1 \
     --service-account sa-norus-staging@<PROJECT>.iam.gserviceaccount.com \
     --port 3000 --cpu 1 --memory 512Mi \
     --min-instances 0 --max-instances 3 --concurrency 40 --timeout 120 \
     --no-traffic \
     --add-cloudsql-instances <PROJECT>:asia-south1:norus-pg16-staging \
     --set-env-vars "NODE_ENV=production,DEPLOY_ENV=staging,DEMO_MODE=false,CSP_MODE=enforce,COOKIE_SAMESITE=lax,FIREBASE_CHECK_REVOKED=true,TRUST_PROXY_HOPS=1,STORAGE_PROVIDER=s3,S3_REGION=auto,S3_BUCKET=norus-quoteflow-staging,S3_ENDPOINT=https://<ACCT>.r2.cloudflarestorage.com,APP_URL=https://staging.<domain>,ALLOWED_ORIGINS=https://staging.<domain>,EMAIL_FROM=NORUS Staging <noreply@mail.staging.<domain>>,MAINTENANCE_INTERVAL_MINUTES=0,AI_EXTRACTION_ENABLED=true,AI_MAX_PDF_PAGES=25,AI_MAX_OUTPUT_TOKENS=8192,AI_MAX_RETRIES=2,AI_MONTHLY_TOKEN_BUDGET=600000" \
     --set-secrets "SESSION_SECRET=STG_SESSION_SECRET:latest,RATE_LIMIT_HMAC_SECRET=STG_RATE_LIMIT_HMAC_SECRET:latest,SQL_PASSWORD=STG_SQL_PASSWORD:latest,S3_ACCESS_KEY_ID=STG_S3_ACCESS_KEY_ID:latest,S3_SECRET_ACCESS_KEY=STG_S3_SECRET_ACCESS_KEY:latest,RESEND_API_KEY=STG_RESEND_API_KEY:latest,GEMINI_API_KEY=STG_GEMINI_API_KEY:latest,MAINTENANCE_WEBHOOK_TOKEN=STG_MAINTENANCE_WEBHOOK_TOKEN:latest,ERROR_WEBHOOK_URL=STG_ERROR_WEBHOOK_URL:latest"
   ```
3. **Map Custom Staging Domain (`https://staging.<domain>`) & Route 100% Staging Traffic:**
   ```bash
   gcloud run services update-traffic norus-quoteflow-staging --region=asia-south1 --to-latest
   ```
4. **Create Advisory-Locked Maintenance Cloud Run Job + Cloud Scheduler Trigger (`0 */6 * * *`):**
   ```bash
   gcloud run jobs create norus-maintenance-staging \
     --image asia-south1-docker.pkg.dev/<PROJECT>/norus-containers/quoteflow:<GIT_SHA> \
     --region asia-south1 \
     --service-account sa-norus-staging@<PROJECT>.iam.gserviceaccount.com \
     --command node --args "--import,tsx,scripts/run-maintenance.ts" \
     # Attach same SQL_*, S3_*, and secret bindings as web service

   gcloud scheduler jobs create http norus-maintenance-staging-cron \
     --location asia-south1 --schedule "0 */6 * * *" \
     --uri "https://asia-south1-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/<PROJECT>/jobs/norus-maintenance-staging:run" \
     --http-method POST --oauth-service-account-email sa-norus-staging@<PROJECT>.iam.gserviceaccount.com
   ```

---

## Phase E — Live Staging Verification, Benchmark & Sign-Off

1. **Liveness & Readiness Smoke Checks:**
   - `curl -sS https://staging.<domain>/api/health` -> `200 {"status":"ok",...}`
   - `curl -sS https://staging.<domain>/api/health/ready` -> `200 {"status":"ready","checks":{"database":{"ok":true},"storage":{"ok":true,"mode":"s3"},...}}`
   - `curl -sS https://staging.<domain>/api/public/config` -> `{"demoModeEnabled":false,...}`
2. **Execute Automated Live Staging Gate (`scripts/verify-staging.ts`):**
   ```bash
   export STAGING_LIVE_VERIFY_AUTHORIZED=true
   npm run staging:verify -- \
     --mode=live-staging \
     --confirm-live-staging \
     --operator-authorized \
     --target=staging \
     --staging-url="https://staging.<domain>" \
     --send-test-email \
     --test-email="<approved-qa@internal>" \
     --enable-live-gemini \
     --strict-gate \
     --out=reports/staging-verify-evidence.json
   ```
3. **Browser Check for SEC-04 (Signed PDF Preview under Enforced CSP):**
   - Log in with synthetic staging user -> upload synthetic PDF -> open quotation preview -> verify DevTools Console shows **0 CSP violations** and signed R2/GCS download loads cleanly.
4. **Execute Gemini 10-Document Benchmark (`docs/PHASE3_GEMINI_COST_BENCHMARK.md`):**
   - Measure actual tokens/cost (`costVerified: true`), adjust `AI_MONTHLY_TOKEN_BUDGET` if needed.
5. **Execute Isolated PITR Restore Drill (`docs/PHASE3_DATABASE_BACKUP_RESTORE.md`):**
   - Clone -> verify SQL counts & FKs -> record actual RPO/RTO -> delete clone.
6. **Verify Scheduled Maintenance Job Run:**
   - Manually trigger `gcloud run jobs execute norus-maintenance-staging --region=asia-south1` and verify `ops_maintenance_cli_succeeded` in Cloud Logging.

---

## Phase F — Rollback & Teardown

- **Instant App Rollback:** `gcloud run services update-traffic norus-quoteflow-staging --region=asia-south1 --to-revisions=<PREV_REVISION>=100`
- **Emergency AI Cost Kill-Switch:** `gcloud run services update norus-quoteflow-staging --region=asia-south1 --update-env-vars AI_EXTRACTION_ENABLED=false`
- **Teardown After QA (If Minimum-Cost Ephemeral Staging):** Delete Cloud Run service/job + Neon test branch / Cloud SQL instance + R2 staging objects to drop recurring spend back to `$0`.
