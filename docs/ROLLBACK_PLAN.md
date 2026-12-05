# NORUS QUOTEFLOW — Production & Staging Rollback Plan

**Objective:** Provide clear, low-risk, pre-tested recovery triggers and execution procedures for application revisions, AI extraction incidents, database migrations, and environment misconfigurations.

---

## 1. Rollback Decision Matrix

| Incident Type | Trigger Symptom | Fastest Safe Action | Target Recovery Time |
| :--- | :--- | :--- | :--- |
| **AI Spend / Gemini Outage or Anomaly** | Unexpected token burn, upstream Gemini latency spike, or abuse pattern | Set **`AI_EXTRACTION_ENABLED="false"`** (or lower `AI_MONTHLY_TOKEN_BUDGET`) via Cloud Run env / revision update | **< 2 minutes** *(Zero code change; app stays up cleanly, returns HTTP `503` on extract)* |
| **Application Regression (No Schema Change)** | Elevated `5xx`, broken UI bundle, or failed `/api/health/ready` after deploy | Shift `100%` Cloud Run traffic back to prior known-good revision | **< 2 minutes** |
| **Bad Schema Migration (`0001`–`0004`)** | Queries failing due to schema constraint or column change immediately after cutover | Pause traffic / put service in maintenance, run `npm run db:migrate:schema -- --rollback-to=<target> --confirm-destructive-rollback`, roll back app revision | **5–15 minutes** |
| **Data Corruption / Accidental Bulk Loss** | Bad write or unwanted deletion persisted after migration window | Clone Cloud SQL to pre-incident UTC timestamp via **PITR** (`gcloud sql instances clone`), reconcile `stored_documents` vs S3 versioning, swap `SQL_HOST` | **15–45 minutes** *(verify during staging drill)* |
| **Secret / Credential Compromise** | Suspected leak of `SESSION_SECRET`, `SQL_PASSWORD`, `S3_*`, `GEMINI_API_KEY`, or `RESEND_API_KEY` | Rotate compromised secret in Secret Manager -> deploy fresh revision -> revoke active `sessions` rows (`DELETE FROM sessions`) if auth compromised | **5–10 minutes** |

---

## 2. Immediate AI Extraction Kill-Switch (Zero-Downtime Cost Control)

To halt live Gemini API usage immediately while keeping RFQ viewing, comparison, approvals, exports, login, and health probes online:
1. Update environment variable on the running service:
   ```bash
   AI_EXTRACTION_ENABLED="false"
   ```
2. `POST /api/rfqs/:rfqId/quotes/extract` immediately returns HTTP `503` (`AI quotation extraction is temporarily disabled by an operator safeguard`) **before** reserving quota or invoking `@google/genai`.
3. Optionally tighten per-org caps with `AI_MONTHLY_TOKEN_BUDGET` or `AI_MAX_TEXT_CHARS` before restoring `AI_EXTRACTION_ENABLED="true"`.

---

## 3. Application Revision Rollback (Cloud Run Reference)

1. Identify the last healthy revision from Cloud Run revision list (or release log).
2. Route `100%` traffic back immediately:
   ```bash
   gcloud run services update-traffic <SERVICE_NAME> \
     --region=<REGION> \
     --to-revisions=<PREVIOUS_HEALTHY_REVISION>=100
   ```
3. Verify recovery:
   ```bash
   curl -sf https://<APP_DOMAIN>/api/health/ready
   ```

---

## 4. Database Schema Rollback Procedure (`server/migrationRunner.ts`)

> **Warning:** `0002`, `0003`, and `0004` rollback scripts drop columns/tables and discard data written to those structures. `0000` has **no automated SQL rollback** (use snapshot/PITR restore instead). Always export/verify a snapshot first.

1. Shift traffic off write endpoints or scale down to zero active request handlers.
2. Execute targeted rollback cleanly:
   ```bash
   # Staging:
   npm run db:migrate:schema -- \
     --rollback-to=<0003|0002|0001|0000> \
     --confirm-destructive-rollback \
     --target=staging \
     --confirm-backup-id=<BACKUP_ID>

   # Production:
   npm run db:migrate:schema -- \
     --rollback-to=<0003|0002|0001|0000> \
     --confirm-destructive-rollback \
     --target=production \
     --confirm-production \
     --confirm-backup-id=<BACKUP_ID>
   ```
3. Roll back the application container revision to match the schema version and verify `/api/health/ready`.

---

## 5. Post-Rollback Verification Checklist

- [ ] `GET /api/health` and `GET /api/health/ready` return HTTP `200` (`database.ok: true`, `storage.ok: true`).
- [ ] `GET /api/auth/me` returns `demoMode: false`.
- [ ] Login, RFQ listing, Comparative Statement render, and PDF/XLSX export function cleanly.
- [ ] `CSP_MODE=enforce` header remains active on HTML responses.
- [ ] Incident timeline and root cause recorded before re-attempting rollout.
