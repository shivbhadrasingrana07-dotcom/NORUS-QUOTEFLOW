# NORUS QUOTEFLOW — Phase 3 Staging Deployment Runbook (Phase 3A Corrected)

**Environment Target:** Strictly **`staging`** using **SYNTHETIC DATA ONLY** until all 16 Staging Gates (`docs/PHASE3_SECURITY_AND_DATA_FLOW.md`) pass.  

---

## Phase A — Prerequisites & Pre-Deploy Code Fix (`E.2` Blocker)

1. **Resolve Confirmed `E.2` Code Defect Before Testing PDF Previews:**
   - Verified in `server.ts:532` and `src/components/ExtractionReviewPane.tsx:599-600`: under enforced production CSP, direct presigned S3/R2 URLs inside `<iframe src={resolvedDocumentUrl}>` will be blocked because `s3Origin` is omitted from `frame-src`. Either update `ExtractionReviewPane` to fetch signed PDFs into an object `blob:` URL (honoring `connect-src` + `frame-src blob:`) OR add `s3Origin` to `frame-src` alongside bucket CORS `GET`/`HEAD`.
2. **Adult Owner Billing, GSTIN & Legal Prerequisites:**
   - Attach adult-owned GCP Billing account (add Indian business **GSTIN** to Cloud Billing profile prior to first invoice for GSTR-2B ITC).
   - Issue Paid-Tier Gemini API key (`GEMINI_API_KEY`) with tight staging spend limit (`~$15/mo`). Never set `VITE_GEMINI_API_KEY`.
   - Reserve `staging.<domain>` and `mail.staging.<domain>`, and route `docs/PHASE3_SECURITY_AND_DATA_FLOW.md` to qualified Indian legal counsel before any customer pilot.

---

## Phase B — Provision Staging Core Infrastructure

1. **PostgreSQL 16 Provisioning:**
   - **Track 1 (Min-Cost Synthetic Staging — Neon SG):** Create project `norus-quoteflow-staging` (`aws-ap-southeast-1`), capture **both** `-pooler` endpoint (web app) AND **direct non-`-pooler` endpoint** (required by `migrationRunner.ts` and `maintenance.ts` advisory locks `E.6`!), set `SQL_POOL_MAX=5`, `SQL_SSL=true`.
   - **OR Track 2 (Parity Staging — Cloud SQL `db-f1-micro` Mumbai, No SLA):**
     ```bash
     gcloud sql instances create norus-pg16-staging \
       --database-version=POSTGRES_16 --tier=db-f1-micro --region=asia-south1 \
       --storage-type=SSD --storage-size=10GB \
       --backup-start-time=20:30 --enable-point-in-time-recovery --retained-backups-count=7
     gcloud sql databases create quoteflow_staging --instance=norus-pg16-staging
     ```
     *(Remember: `db-f1-micro` has `max_connections=25` and NO Cloud SQL SLA — set `SQL_POOL_MAX=5` & `max-instances=3` (`E.5`) and NEVER use shared-core instances for paid customer pilots or production.)*
2. **Private Object Storage (`Cloudflare R2` Synthetic OR `GCS asia-south1` Mumbai):**
   - Enable **100% Block Public Access** & **Object Versioning**.
   - **Configure Bucket CORS (`E.3`):** Allow `GET`, `HEAD` from exact origin `https://staging.<domain>`, exposing `Content-Type` and `Content-Disposition`.
   - **Seed 0-Byte `.healthcheck` Object (`E.1`):** Upload an empty `.healthcheck` key via authenticated CLI/console so `/api/health/ready` returns `200 OK` even when least-privilege IAM omits `ListBucket` (preventing `403 AccessDenied`).
3. **Resend Domain & Allowlist:** Add `mail.staging.<domain>` (`SPF`, `DKIM`, `DMARC` verified) and restrict `APPROVED_TEST_EMAILS` to internal QA addresses.
4. **Google Secret Manager (`STG_*`):** Provision distinct `STG_SESSION_SECRET`, `STG_RATE_LIMIT_HMAC_SECRET`, `STG_SQL_PASSWORD`, `STG_S3_ACCESS_KEY_ID`, `STG_S3_SECRET_ACCESS_KEY`, `STG_RESEND_API_KEY`, `STG_GEMINI_API_KEY`, `STG_MAINTENANCE_WEBHOOK_TOKEN`, `STG_ERROR_WEBHOOK_URL` readable solely by `sa-norus-staging@<PROJECT>.iam.gserviceaccount.com`.
5. **Firebase Console & IAM (`E.4`):** Add `staging.<domain>` to Firebase Authorized Domains (`favorable-emblem-zxq1s`) and grant `sa-norus-staging` **`roles/firebaseauth.viewer`** for `FIREBASE_CHECK_REVOKED=true`.

---

## Phase C — Build Image, Snapshot & Apply Migrations (`0000`–`0004`)

1. Build & push container image (`gcloud builds submit` -> `asia-south1-docker.pkg.dev/<PROJECT>/norus-containers/quoteflow:<GIT_SHA>`).
2. Capture mandatory pre-migration snapshot (`gcloud sql backups create` or Neon snapshot).
3. Verify & apply migrations using direct non-pooler session (`SQL_ADMIN_USER`):
   ```bash
   export DEPLOY_ENV=staging
   npm run db:migrate:schema -- --status --target=staging
   npm run db:migrate:schema -- --dry-run --target=staging
   npm run db:migrate:schema -- --apply --target=staging --confirm-backup-id=<BACKUP_ID>
   npm run db:migrate:schema -- --status --target=staging
   ```

---

## Phase D — Deploy Cloud Run (`--no-traffic` First) & Maintenance Job

1. Run offline isolation gate: `npm run staging:preflight -- --env=staging` (supplying `PROD_*` variables; require `failed: 0`).
2. Deploy Cloud Run service (`asia-south1`, `min=0`, `max=3`, `SQL_POOL_MAX=5`, `NODE_ENV=production`, `DEMO_MODE=false`, `CSP_MODE=enforce`, `COOKIE_SAMESITE=lax`, `FIREBASE_CHECK_REVOKED=true`, `MAINTENANCE_INTERVAL_MINUTES=0`, `AI_MONTHLY_TOKEN_BUDGET=600000`) with `--no-traffic`, map custom domain `https://staging.<domain>`, then shift traffic.
3. Deploy Cloud Run Job `norus-maintenance-staging` (`node --import tsx scripts/run-maintenance.ts` connected to Cloud SQL socket or Neon **direct non-`-pooler` host**) + Cloud Scheduler `0 */6 * * *`.

---

## Phase E — Gate Execution (`GATE-01`..`GATE-15`), Benchmark & Restore Drill

1. Verify `GET /api/health` (`200`), `GET /api/health/ready` (`200 ready`, confirming `.healthcheck`), and `GET /api/public/config` (`demoModeEnabled: false`).
2. Execute `npm run staging:verify -- --mode=live-staging --confirm-live-staging --operator-authorized --target=staging --staging-url="https://staging.<domain>" --send-test-email --test-email="<qa@internal>" --enable-live-gemini --strict-gate`.
3. Validate `GATE-07` & `GATE-08`: Open uploaded synthetic PDF in `ExtractionReviewPane` under Chrome DevTools — confirm **zero CSP `frame-src` console errors**, smooth CORS fetch/preview, and functional PDF download.
4. Run 10-fixture synthetic benchmark (`docs/PHASE3_GEMINI_COST_BENCHMARK.md`) and update `AI_MONTHLY_TOKEN_BUDGET`.
5. Run timed isolated PITR clone restore drill (`docs/PHASE3_DATABASE_BACKUP_RESTORE.md`) and delete temporary clone immediately after verification.
6. Manually execute `gcloud run jobs execute norus-maintenance-staging --region=asia-south1` and confirm exit `0`.

---

## Phase F — Rollback & Production Promotion Guard

- **Instant Rollback:** `gcloud run services update-traffic norus-quoteflow-staging --region=asia-south1 --to-revisions=<PREV_REVISION>=100`
- **AI Cost Kill-Switch:** `gcloud run services update norus-quoteflow-staging --region=asia-south1 --update-env-vars AI_EXTRACTION_ENABLED=false`
- **Promotion Rule:** Upgrading to paying customer pilot requires migrating DB to **Cloud SQL Dedicated Core (`db-custom-1-3840` Regional HA for 99.95% SLA)**, selecting GCS `asia-south1` / Vertex AI `asia-south1` if mandated by counsel/contracts, and completing `GATE-16`.
