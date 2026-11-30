# Task 030 Next Task Recommendation — Staging Environment Cutover, Live Telemetry Calibration & First Pilot Preparation

> **Context:** Following Task 029, the NORUS QUOTEFLOW repository has verified application engineering, hardened multi-tenant security, durable storage deletion recovery, commercial website infrastructure, operational runbooks, 14-day pilot framework, AI unit-economics validation plan, and governance checklist. However, external infrastructure provisioning, live PostgreSQL 16 CI execution for Tasks 021–029, managed Cloud SQL migrations (`0000`–`0003`), live Gemini token calibration, and adult legal signatory pilot approval remain external prerequisites before Customer #1 enters staging/pilot.

---

## Primary Objective for Task 030

Execute the **non-code staging cutover, remote CI verification, and pre-pilot calibration checks** (with authorized GCP/GitHub/Resend/R2 access), resolving every `IMPLEMENTED BUT UNVERIFIED`, `NOT CONFIGURED`, and `BLOCKED` gate identified in `docs/TASK_029_EXECUTIVE_REPORT.md`:

1. **GitHub Remote CI Confirmation:**
   - Push verified Tasks 021–029 commits to GitHub and confirm `.github/workflows/ci.yml` passes both `verify` (PostgreSQL 16 `0000`–`0003` apply/rollback/re-apply + `npm run lint` + `npm test` with zero skipped PG tests + `npm run build`) and `browser-e2e`.
2. **Isolated Staging Provisioning & Database Migration (`docs/STAGING_READINESS_CHECKLIST.md`):**
   - Enable Cloud SQL automated daily backups + 7-day PITR and capture an on-demand pre-migration snapshot (`gcloud sql backups create`).
   - Run `drizzle/0001_tenant_integrity_preflight.sql`, then apply `0000`–`0003` via `psql -v ON_ERROR_STOP=1`.
   - Provision dedicated staging secrets (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `SQL_*`, `GEMINI_API_KEY`), private S3/Cloudflare R2 bucket (`STORAGE_PROVIDER=s3`), Resend verified DNS domain (`RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`), `APP_URL`, `ERROR_WEBHOOK_URL`, and `CSP_MODE=report-only -> enforce`.
   - Add staging URLs to Firebase Console Authorized Domains and verify Identity Toolkit IAM permissions (`FIREBASE_CHECK_REVOKED=true`).
3. **Live Dependency, Gemini Telemetry & Governance Sign-Off:**
   - Verify `GET /api/health/ready` returns `200 ready` (`database.ok: true`, `storage.ok: true`, `email.mode: "resend"`).
   - Execute `RUN_LIVE_GEMINI_TESTS=true` and 5 synthetic document extractions (`PDF`, `XLSX`, `CSV`, image, email) against staging to populate `ai_token_usage_logs` and establish baseline P50/P95 token COGS (`docs/UNIT_ECONOMICS_VALIDATION.md`).
   - Verify `org-kalyani-hydraulics` ownership status (`npm run org:bootstrap-owner -- --inspect`) and keep strictly isolated from external pilot workspaces.
   - Obtain adult legal business owner / guardian-managed signatory approval on the pilot participation consent, NDA, and reviewed legal drafts (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`).
4. **Optional Pre-Pilot UI/Quota Polish (Only After Staging Verified):**
   - Consider surfacing `GET /api/organization/usage` inside `OrganizationView` / `SettingsView` (`docs/TASK_028_NEXT_TASK.md`) so pilot champions can transparently monitor their extraction and storage usage during the 14-day pilot.

---

## Explicit Exit Gate to Begin Pilot Customer #1

Pilot Customer #1 may be onboarded under `docs/CUSTOMER_PILOT_RUNBOOK.md` and `docs/PILOT_PROGRAM.md` **only after** Task 030 confirms:
- Staging `/api/health/ready === 200` with `CSP_MODE=enforce` and `DEMO_MODE=false`
- Remote CI `verify` + `browser-e2e` green
- Live Gemini extraction + S3 upload/deletion outbox + Resend email + Google Sign-In verified on staging
- Adult legal business owner / guardian-managed pilot governance sign-off completed.
