# NORUS QUOTEFLOW — Phase 3B Technical Blocker Resolution Report

**Date:** 2026-12-09  
**Baseline:** Phase 3A Read-Only Architecture Correction (`82 / 100`, `E.1`–`E.8` open)  
**Scope Boundary:** Code-level technical blocker resolution and local synthetic verification only. Zero cloud provisioning, zero billing changes, zero live Gemini calls, zero IAM/Firebase Console mutations, zero customer data.

---

## Summary of Workstreams (`E.1`–`E.8`)

| ID | Blocker / Workstream | Resolution Implemented Locally | Remaining External Action | Local Status |
| :---: | :--- | :--- | :--- | :---: |
| **E.2** | **Production CSP `frame-src` Blocks Signed PDF Previews** | Updated `buildProductionCspPolicy()` (`server.ts:488-563`) to parse and validate `S3_ENDPOINT` (`http:`/`https:`, zero `*` wildcards, non-placeholder) and inject its `.origin` into `frame-src` alongside `'self' blob: <firebase> https://accounts.google.com`. Normalized `FIREBASE_AUTH_DOMAIN` parsing to reject wildcards and placeholders. | Verify rendered PDF `<iframe>` in live staging browser DevTools under `NODE_ENV=production` + `CSP_MODE=enforce` (`GATE-07`). | **Code Resolved** |
| **E.1** | **Object Storage `.healthcheck` (`403` vs `404`) & Least-Privilege IAM** | Preserved fail-closed `403` readiness rejection in `S3CompatibleStorageProvider.checkReadiness()` (`server/objectStorage.ts:431-462`), canceled unused fetch response bodies, and sharpened diagnostic errors explicitly calling out `.healthcheck` seeding and `s3:GetObject` when `s3:ListBucket` is withheld. Documented least-privilege IAM JSON/policy omitting `s3:ListBucket` alongside mandatory 0-byte `.healthcheck` object seeding. | Apply least-privilege bucket IAM (`GetObject`, `PutObject`, `DeleteObject`) + seed empty `.healthcheck` marker object during bucket provisioning (`GATE-06`). | **Hardened + Documented** |
| **E.5** | **SQL Pool Limits vs Cloud SQL `max_connections`** | Preserved `DEFAULT_SQL_POOL_MAX = 10` (`src/db/index.ts:91`) for dedicated-core parity/prod compatibility, exported `CLOUD_SQL_TIER_LIMITS` (`db-f1-micro`: `25`, `db-g1-small`: `50`, `db-custom-1-3840`: `100`, `db-custom-2-7680`: `200`) and `evaluatePoolCapacityForTier()` (`src/db/index.ts:98-158`), added `database_pool_config` validation to `server/stagingPreflight.ts` (warns when staging sets `SQL_POOL_MAX > 5`), and documented tier guidance in `.env.example`. | Set `SQL_POOL_MAX="5"` with `max-instances<=3` when deploying shared-core staging tiers (`GATE-05`). | **Code Resolved** |
| **E.6** | **PgBouncer (`-pooler`) Session Advisory Lock Incompatibility** | Exported `assertDirectPostgresForAdvisoryLocks()` (`src/db/index.ts:210-219`) and enforced fail-closed guards blocking PgBouncer `-pooler` endpoints on advisory-locked operations across `scripts/apply-pg-migrations.ts` (`--apply`, `--baseline`, `--rollback-to`), `scripts/run-maintenance.ts`, `POST /api/ops/maintenance` (`server.ts:3291-3297`, HTTP `503`), background timer startup (`server.ts:3427-3442`), and `server/stagingPreflight.ts` (`monitoring_maintenance_schedule`). | Point Cloud Run Jobs (`db:migrate:apply`, `ops:maintenance`) at a direct PostgreSQL host or Cloud SQL Auth Proxy socket, never a `-pooler` host (`GATE-12`). | **Code Resolved** |
| **E.3** | **Bucket CORS & Cross-Origin Signed PDF/Document Downloads** | Added optional `disposition?: 'inline' \| 'attachment'` to `ObjectStorageProvider.createSignedDownloadUrl`, `S3CompatibleStorageProvider`, and `signLocalDocumentUrl` (`server/objectStorage.ts`). Updated `/api/documents/:docId/signed-url`, `/content`, and `/api/demo-workspace/documents/:docId/*` (`server.ts`) to issue `attachment` disposition on demand, and updated `ExtractionReviewPane.tsx` Download actions to request `?disposition=attachment` signed URLs rather than relying on cross-origin `<a download>`. | Configure private bucket CORS allowing `GET` and `HEAD` from exact `APP_URL` only (zero `*` wildcards) and keep 100% public block enabled (`GATE-08`). | **Code Resolved** |
| **E.4** | **Firebase Revocation Check IAM & Authorized Domains** | Audited `server/firebase-admin.ts` (`checkRevoked=true` mandatory in production, `aud`/`iss` verification) and `firebase-applet-config.json` (`projectId: "favorable-emblem-zxq1s"`, `authDomain: "favorable-emblem-zxq1s.firebaseapp.com"`). Confirmed zero hardcoded secrets or client-side bypasses. | Grant Cloud Run SA `roles/firebaseauth.viewer` (+ `roles/serviceusage.serviceUsageConsumer` if cross-project) and register staging/prod hostnames in Firebase Console Authorized Domains (`GATE-09`). | **Verified Code / External Config** |
| **E.7** | **Isolated PITR Restore Drill & Storage Version Recovery** | Expanded `docs/PHASE3_DATABASE_BACKUP_RESTORE.md` Section 3 & Section 5 with a reproducible step-by-step **Synthetic-Data PITR Restore Drill Runbook** covering preconditions, `T0`/`T1` loss simulation, Cloud SQL/Neon clone restore, non-current object version SHA-256 verification, SQL integrity suite (`Sec 4`), signed URL readiness validation, RPO/RTO calculation, cleanup, and sign-off template. | Execute timed synthetic PITR drill against provisioned staging infrastructure prior to paid customer pilot promotion (`GATE-14`). | **Runbook Complete / Execution External** |
| **E.8** | **Gemini Retry/Timeout Telemetry & Null Accounting** | Added `createUnknownTokenUsage()` (`server/geminiExtractor.ts:78-89`) and attached explicit `usageAvailable: false` (`null` prompt/candidates/total/thoughts tokens) to all `504` timeout, `429`, `403`, and exhausted retry `ExtractionServiceError` paths (`server/geminiExtractor.ts:690-738`). Added structured `ai_extraction_failed` log event in `server.ts:2898-2926` recording `statusCode`, `model`, `usageAvailable`, and `null`/observed tokens during quota rollback without ever fabricating token counts or costs. | Execute controlled `RUN_LIVE_GEMINI_TESTS=true` benchmark in staging to measure real per-quote token cost and `thoughtsTokenCount` billing behavior (`GATE-13`). | **Code Resolved / Live Benchmark Pending** |

---

## Workstream Deep-Dive & Policy Specifications

### 1. Workstream 1 (`E.2`) — Production CSP `frame-src` Details
- Previously, `server.ts:2844` passed `skipInlineDataUrl: true`, causing `ExtractionReviewPane.tsx:599-600` to render `<iframe src={resolvedDocumentUrl}>` pointing directly to the presigned `S3_ENDPOINT` URL, while `buildProductionCspPolicy()` included `s3Origin` in `img-src` and `connect-src` only.
- **Smallest Secure Fix:** `buildProductionCspPolicy()` now injects `s3Origin` into `frame-src` after validating that `S3_ENDPOINT` is non-placeholder, free of `*` wildcards, and uses `http:` or `https:` protocol, extracting strictly `.origin` (no path prefixes or wildcard subdomains). All restrictions (`object-src 'none'`, `base-uri 'self'`, zero `'unsafe-eval'`, zero `*`) remain intact.

### 2. Workstream 2 (`E.1`) — Least-Privilege Storage IAM & `.healthcheck` Guidance
- Why keeping `403` fail-closed matters: Silently treating HTTP `403` as healthy in `checkReadiness()` would mask expired HMAC keys, revoked IAM roles, or wrong bucket bindings—converting real outages into false-green `/api/health/ready` (`200`) responses.
- Recommended Bucket Policy (R2 / S3 / GCS HMAC SA scoped strictly to the private bucket, **without** `s3:ListBucket`):
  - Actions: `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on `<BUCKET_ARN>/*` only.
  - Mandatory Provisioning Step: Seed a `0`-byte `.healthcheck` object (`echo -n "" | aws s3 cp - s3://<bucket>/.healthcheck`) so `checkReadiness()` receives HTTP `200 OK` without needing `s3:ListBucket`.

### 3. Workstream 5 (`E.3`) — Required S3 / R2 Bucket CORS Policy
Configure exact-origin CORS on the private bucket (no `*` wildcards):
```json
[
  {
    "AllowedOrigins": ["https://<STAGING_OR_PROD_APP_HOST>"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Range", "If-None-Match", "If-Modified-Since"],
    "ExposeHeaders": ["Content-Disposition", "Content-Length", "Content-Type", "ETag"],
    "MaxAgeSeconds": 300
  }
]
```
- Inline `<iframe>` PDF viewing uses default `response-content-disposition=inline`, while direct UI Download buttons request `/api/.../signed-url?disposition=attachment` so S3/R2 sets `response-content-disposition=attachment; filename="..."` cleanly without leaving the active SPA workspace tab or loosening bucket privacy.

### 4. Workstream 6 (`E.4`) — Firebase Verification Boundaries
- **Verified locally (`server/firebase-admin.ts` & `firebase-applet-config.json`):**
  - Project: `favorable-emblem-zxq1s` (`authDomain: favorable-emblem-zxq1s.firebaseapp.com`).
  - `resolveFirebaseCheckRevoked()` enforces `checkRevoked = true` in `NODE_ENV=production`; `verifyFirebaseIdToken()` checks `aud === projectId`, `iss === https://securetoken.google.com/<projectId>`, token signature via Google JWKS, and Identity Toolkit account revocation status.
- **External Console/IAM Prerequisites:** Cloud Run SA requires `roles/firebaseauth.viewer` (plus `roles/serviceusage.serviceUsageConsumer` if Cloud Run deploys in a different GCP project), and staging/prod domains must be added to Firebase Authentication -> Settings -> Authorized domains.
