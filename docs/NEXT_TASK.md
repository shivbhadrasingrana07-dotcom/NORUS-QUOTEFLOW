# Next Task — Controlled Staging Cutover, Live Gemini Calibration, Legal Governance & Design-Partner Pilots

## Completed Through Task 038
- **Task 038 Final Engineering Closure & Zero Known P0/P1 Code Blockers (`ENGINEERING CODE COMPLETE`):**
  - Verified exact `187/187` parity with pushed GitHub `main` @ `1977956cdfd304480e8e3471b851a32c4e96a0d8` and confirmed **GitHub Actions CI Run `#35`** (`47169274190`, `2026-12-03`) passed all 3 jobs (`verify`, `prod-csp-pg-e2e`, `browser-e2e`).
  - Audited authentication, sessions, invitation lifecycle, tenant isolation, RBAC, procurement CRUD/archival/awards, landed-cost math & discount validation, usage quotas/token telemetry, rate limiting, keyset streaming audit exports, dependency supply chain, and documentation parity — closing zero remaining repo-level P0/P1 code defects and synchronizing operational documentation.
- **Tasks 037 & 037.1:** Delivered true keyset streaming audit export, `'sending'`/`'delivery_failed'` invite lifecycle + `502` / `/retry`, comprehensive route rate limiters, `deleteSupplier` active-RFQ `FOR UPDATE` `409` guard, excess-discount rejection & non-negative landed validation, consolidated SHA-256 `schema_migrations` runner (`npm run db:migrate:schema`), and `prod-csp-pg-e2e` real PG16 production-mode CSP Chromium CI verification.
- **Tasks 027–036:** Delivered public commercial site, pilot runbooks, marketplace assets, Task 035 P1 UI/CRUD/audit completion, and Task 036 independent audit.

## Highest-Priority Next Sequence (Staging Cutover -> AI Calibration -> Legal Governance -> Design Partners)

1. **Provision External Backing Services & Secrets (Required for `NODE_ENV=production`):**
   - Provision custom staging/prod domains + TLS (`APP_URL`, `ALLOWED_ORIGINS`), private S3/R2 bucket (`STORAGE_PROVIDER=s3` + `S3_*`), verified Resend DNS (`SPF`/`DKIM`/`DMARC` + `RESEND_API_KEY` + `EMAIL_FROM` + `CONTACT_NOTIFICATION_EMAIL`), Secret Manager secrets (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `GEMINI_API_KEY`), Firebase Console Authorized Domains + Identity Toolkit IAM permission (`FIREBASE_CHECK_REVOKED=true`), `ERROR_WEBHOOK_URL`, and Cloud Scheduler cron (`npm run ops:maintenance`).
2. **Execute Cloud SQL Backup, Consolidated `0001`–`0004` Migration Window & PITR Restore Drill:**
   - Enable automated daily backups + `7`-day PITR, take on-demand Cloud SQL snapshot (`gcloud sql backups create`), run `npm run db:migrate:schema -- --status` (`--baseline=0000` if upgrading an unrecorded `0000` DB), run `npm run db:migrate:schema -- --apply`, claim `org-kalyani-hydraulics` via `npm run org:bootstrap-owner`, and execute a real PITR restore drill into a staging clone.
3. **Validate Live Staging Canary (`RUN_LIVE_GEMINI_TESTS=true` + `CSP_MODE=enforce`):**
   - Deploy staging revision at `0%` traffic (`NODE_ENV=production`, `DEMO_MODE` unset), verify `GET /api/health/ready` (`200`), run `RUN_LIVE_GEMINI_TESTS=true` against `gemini-4-hydrogen` on synthetic manufacturing quotes (`docs/UNIT_ECONOMICS_VALIDATION.md` -> `costVerified: true`), confirm zero console CSP violations under `CSP_MODE=report-only`, then enforce `CSP_MODE=enforce`.
4. **Adult (`18+`) Legal Governance, Assisted Manufacturing Pilots & Post-Pilot Billing:**
   - Establish adult (`18+`) business signatory/entity & CA GST/LUT sign-off, replace `REVIEW DRAFT` banners on `/privacy`, `/terms`, `/refund-policy`, `/security`, onboard `1–3` assisted SME manufacturing design partners (`docs/CUSTOMER_PILOT_RUNBOOK.md`), and subsequently build MoR checkout/webhooks + seat-cap enforcement (`3`/`10`/`25`) + P2 self-serve profile/DPDPA exports before public directory/marketplace launch.
