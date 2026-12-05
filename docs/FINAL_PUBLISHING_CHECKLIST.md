# NORUS QUOTEFLOW — Final Pre-Publish & Operator Release Checklist

**Scope:** Exact sequential external actions required from the authorized technical owner and legal adult (`18+`) signatory before onboarding pilot customers or publishing to commercial directories.  
**Precondition:** Codebase at `14572360060246174da5c170975f1fe77d6b3efc` (`CODE_READY` / `CI_VERIFIED` on Run `#41`) + local `bun.lock`, `docs/FINAL_RELEASE_EXECUTION_REPORT.md`, `docs/MULTI_PLATFORM_PUBLISHING_PACKAGE.md`, and synchronized canonical docs.  
**Strict Guardrails:** Do **NOT** skip staging verification, bypass adult legal governance, activate self-serve billing without counsel/MoR verification, or submit to lifetime-deal platforms (`AppSumo`).

---

## Stage 1 — Git Synchronization & Closure CI Confirmation

- [ ] Clone `https://github.com/shivbhadrasingrana07-dotcom/NORUS-QUOTEFLOW` cleanly and copy updated local `bun.lock` and final release `docs/*.md` files from this sandbox.
- [ ] Inspect `git status` and `git diff --cached` to confirm zero `.env`, database files, build artifacts (`dist/`), or secret tokens are staged.
- [ ] Commit and push documentation/lockfile closure commit to `main`.
- [ ] Verify the resulting GitHub Actions workflow run passes `verify`, `browser-e2e`, and `prod-csp-pg-e2e` cleanly (`100%` green).

---

## Stage 2 — Adult (`18+`) Governance & Legal Finalization (Mandatory Before Pilot / Revenue)

- [ ] Complete adult (`18+`) parent/guardian co-founder authorization or incorporated business entity formation (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`).
- [ ] Designate adult bank account, tax/PAN/GST compliance registration, and domain/marketplace KYC ownership.
- [ ] Engage qualified legal counsel to replace `REVIEW DRAFT — NOT FINAL LEGAL ADVICE` banners on `/privacy`, `/terms`, `/refund-policy`, and `/security` with jurisdiction-accurate DPDP Act 2023 notices, grievance officer contact, corporate address, and subprocessor disclosures (`docs/TRUST_AND_LEGAL_REVIEW.md`).
- [ ] Prepare pilot NDA / design-partner agreement templates before onboarding any external factory buyer (`docs/DESIGN_PARTNER_PROGRAM.md`).

---

## Stage 3 — Isolated Staging Provisioning & `STAGING_VERIFIED` Gate

- [ ] Provision **isolated staging resources** (strictly separate from production names, keys, buckets, and databases):
  - Cloud SQL PostgreSQL `16` staging instance + `quoteflow_staging` database, automated daily backups, and `7`-day Point-in-Time Recovery (PITR).
  - Private S3 or Cloudflare R2 staging bucket (`STORAGE_PROVIDER=s3`) with `100%` public access blocked and versioning enabled.
  - Resend verified staging sending domain (`SPF`, `DKIM`, `DMARC`) + `EMAIL_FROM` + `CONTACT_NOTIFICATION_EMAIL` + `APPROVED_TEST_EMAILS`.
  - Google Secret Manager entries (`SESSION_SECRET`, distinct `RATE_LIMIT_HMAC_SECRET`, `SQL_*`, `S3_*`, `RESEND_API_KEY`, `GEMINI_API_KEY` with budget cap, `ERROR_WEBHOOK_URL`).
  - Firebase Console Authorized Domains (`staging` hostname) and Cloud Run service account Identity Toolkit read role.
- [ ] Capture pre-migration snapshot (`gcloud sql backups create`) and verify `npm run staging:preflight -- --env=staging` reports zero `FAIL`s.
- [ ] Run non-mutating migration checks (`npm run db:migrate:schema -- --status --target=staging` and `--dry-run --target=staging`) followed by backed-up apply (`--apply --target=staging --confirm-backup-id=<BACKUP_ID>`).
- [ ] Inspect/verify first-owner bootstrap if migrated org is present (`npm run org:bootstrap-owner -- --inspect --org-id=org-kalyani-hydraulics --target=staging`).
- [ ] Execute PITR clone restore drill in staging Cloud SQL and record actual RTO/RPO timing.
- [ ] Deploy staging Cloud Run (`NODE_ENV=production`, `DEPLOY_ENV=staging`, `DEMO_MODE=false`, `CSP_MODE=enforce`) and execute:
  ```bash
  npm run staging:verify -- --mode=live-staging --confirm-live-staging --operator-authorized \
    --target=staging --staging-url="https://<staging-domain>" \
    --send-test-email --test-email="<approved-ops-mailbox>" \
    --approved-test-recipients="<approved-ops-mailbox>" \
    --enable-live-gemini --strict-gate --json --out=reports/staging-verification-evidence.json
  ```
- [ ] Confirm `releaseGate.status === "STAGING_VERIFIED"`, `connectivityVerified === true`, `costVerified === true`, and update `docs/UNIT_ECONOMICS_VALIDATION.md` with measured real Gemini token usage & INR cost ranges.

---

## Stage 4 — Separate Production Cutover & Track A Assisted Pilots

- [ ] Repeat isolated resource provisioning for production (`Cloud SQL` prod with `7`-day PITR, separate `S3/R2` bucket, separate `SESSION_SECRET` / `RATE_LIMIT_HMAC_SECRET`, custom production domain `APP_URL` + `ALLOWED_ORIGINS`, Firebase Authorized Domains, Cloud Monitoring uptime alert on `/api/health/ready`, `ERROR_WEBHOOK_URL`, and `ops:maintenance` Cloud Scheduler if `MAINTENANCE_INTERVAL_MINUTES=0`).
- [ ] Run `npm run staging:preflight -- --env=production`.
- [ ] Create production backup snapshot and execute `npm run db:migrate:schema -- --apply --target=production --confirm-backup-id=<PROD_BACKUP_ID> --confirm-production`.
- [ ] Bootstrap `org-kalyani-hydraulics` (`npm run org:bootstrap-owner -- --issue-token --org-id=org-kalyani-hydraulics --target=production --confirm-org=org-kalyani-hydraulics --email="<founder-verified-email>"`) if retained in prod.
- [ ] Deploy production Cloud Run revision at `0%` traffic, probe `/api/health/ready` -> `200`, inspect security headers (`CSP`, `HSTS`, `COOP`), then shift traffic (`100%`).
- [ ] Onboard `1–3` Track A design-partner Indian SME manufacturers under adult-signed pilot agreements (`$0` / manual GST invoice) to measure actual RFQ volume, token COGS, and willingness to pay (`docs/PRICING_VALIDATION_PLAN.md`).

---

## Stage 5 — Track B Commercial Billing & Marketplace Publishing Readiness

- [ ] Implement server-side member seat caps (`3` / `10` / `25`) and multi-org limits matching final validated pricing tiers.
- [ ] Integrate adult/entity-verified payment gateway / Merchant of Record webhooks, automated upgrade/downgrade/cancellation handling, and GST/LUT invoicing.
- [ ] Capture `3–5` high-resolution `1270×760` screenshots and record the `90s` walkthrough video (`docs/YOUTUBE_DEMO_PACKAGE.md`) using `DEMO_MODE=true` synthetic data only.
- [ ] Confirm support SLA mailbox, published customer onboarding FAQ, and cancellation flow match live production terms (`docs/MARKETPLACE_LISTING_PACKAGE.md`).
- [ ] Submit listings in disciplined order (`GitHub README/Topics -> YouTube Demo -> SaaSHub -> AlternativeTo -> Product Hunt -> G2 / Capterra` after `2–3` verified pilot reviews). **Do NOT list on AppSumo / LTD marketplaces.**
