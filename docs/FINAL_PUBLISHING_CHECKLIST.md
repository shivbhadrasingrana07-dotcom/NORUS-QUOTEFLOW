# NORUS QUOTEFLOW — Final Pre-Publish & Operator Release Checklist

**Scope:** Exact sequential external actions covering all 12 external blocker domains required from the authorized technical owner and legal adult (`18+`) signatory before onboarding pilot customers or publishing to commercial directories.  
**Precondition:** Remote `main` at `deb4ee5499946985378a6252766b7aa18af27da3` (`CODE_READY` `100%` / `CI_VERIFIED` on Run `#43`) + local AI operational safeguards (`server.ts`, `server/usagePolicy.ts`, `server/pgStore.ts`, `server/geminiExtractor.ts`, `.env.example`), regression tests (`tests/extractionValidation.test.ts`, `tests/usageQuotas.test.ts`), `8` new deployment/audit/recovery guides, `README.md`, and synchronized `docs/*.md`.  
**Strict Guardrails:** Do **NOT** skip staging verification, bypass adult (`18+`) legal governance, activate self-serve billing without counsel/MoR verification, or submit to lifetime-deal platforms (`AppSumo`).

---

## Stage 1 — Git Synchronization & Closure CI Confirmation

- [ ] Clone `https://github.com/shivbhadrasingrana07-dotcom/NORUS-QUOTEFLOW` cleanly and copy all modified and new files from this workspace.
- [ ] Inspect `git status` and `git diff --cached` to confirm zero `.env`, database files, build artifacts (`dist/`), or secret tokens are staged.
- [ ] Commit and push the production-readiness closure commit to `main`.
- [ ] Verify the resulting GitHub Actions workflow run passes `verify`, `browser-e2e`, and `prod-csp-pg-e2e` cleanly (`100%` green).

---

## Stage 2 — Adult (`18+`) Governance & Legal Finalization *(Blocker #10)*

- [ ] Complete adult (`18+`) parent/guardian co-founder authorization or incorporated business entity formation (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`).
- [ ] Designate adult bank account, tax/PAN/GST compliance registration, and domain/marketplace KYC ownership.
- [ ] Engage qualified legal counsel to replace `REVIEW DRAFT — NOT FINAL LEGAL ADVICE` banners on `/privacy`, `/terms`, `/refund-policy`, and `/security` with jurisdiction-accurate DPDP Act 2023 notices, grievance officer contact, corporate address, and subprocessor disclosures (`docs/TRUST_AND_LEGAL_REVIEW.md`).
- [ ] Prepare pilot NDA / design-partner agreement templates before onboarding any external factory buyer (`docs/DESIGN_PARTNER_PROGRAM.md`).

---

## Stage 3 — Isolated Staging Provisioning & `STAGING_VERIFIED` Gate *(Blockers #1–#6)*

- [ ] **[Blocker #1] Isolated Staging Compute & Runtime Env:** Provision dedicated staging Cloud Run service (`NODE_ENV=production`, `DEPLOY_ENV=staging`, `DEMO_MODE=false`, `CSP_MODE=enforce`, staging `APP_URL`, `ALLOWED_ORIGINS`) and verify `npm run staging:preflight -- --env=staging` exits `0`.
- [ ] **[Blocker #2] Managed Cloud SQL PG16 + Backups + PITR + Restore Drill:** Provision isolated `quoteflow_staging` instance with automated daily backups and `7`-day PITR; create on-demand snapshot (`gcloud sql backups create`), run `--status` and `--dry-run`, apply `0001`–`0004` via `npm run db:migrate:schema -- --apply --target=staging --confirm-backup-id=<BACKUP_ID>`, inspect `org:bootstrap-owner`, and execute a PITR clone restore timing drill.
- [ ] **[Blocker #3] Private Object Storage (`S3/R2`):** Provision private staging bucket (`STORAGE_PROVIDER=s3`) with 100% public access blocked and versioning enabled.
- [ ] **[Blocker #4] Transactional Email (`Resend`):** Verify staging DNS domain (`SPF`, `DKIM`, `DMARC`), configure `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`, and `APPROVED_TEST_EMAILS`.
- [ ] **[Blocker #5] Firebase Auth Console & IAM:** Add staging hostname to Firebase Authorized Domains and confirm Cloud Run service account Identity Toolkit read permission.
- [ ] **[Blocker #6] Secret Manager & Budget-Capped Gemini API:** Mount `SESSION_SECRET`, distinct `RATE_LIMIT_HMAC_SECRET`, `SQL_*`, `S3_*`, `RESEND_API_KEY`, budget-capped `GEMINI_API_KEY`, and `ERROR_WEBHOOK_URL`, then run:
  ```bash
  npm run staging:verify -- --mode=live-staging --confirm-live-staging --operator-authorized \
    --target=staging --staging-url="https://<staging-domain>" \
    --send-test-email --test-email="<approved-ops-mailbox>" \
    --approved-test-recipients="<approved-ops-mailbox>" \
    --enable-live-gemini --strict-gate --json --out=reports/staging-verification-evidence.json
  ```
- [ ] Confirm `releaseGate.status === "STAGING_VERIFIED"`, `connectivityVerified === true`, `costVerified === true`, and record empirical Gemini token COGS in `docs/UNIT_ECONOMICS_VALIDATION.md`.

---

## Stage 4 — Separate Production Cutover, Monitoring & Track A Pilots *(Blockers #7, #11)*

- [ ] **[Blocker #7] Isolated Production Infra, Monitoring & Canary Cutover:** Repeat isolated Secret Manager, private prod `S3/R2` bucket, Resend domain, Firebase Authorized Domains/IAM, Cloud SQL prod + `7`-day PITR + restore timing check, `db:migrate:schema -- --apply --target=production --confirm-backup-id=<PROD_BACKUP_ID> --confirm-production`, `org:bootstrap-owner` for `org-kalyani-hydraulics`, `/api/health/ready` Cloud Monitoring uptime alerting, `ERROR_WEBHOOK_URL`, `ops:maintenance` Cloud Scheduler, and zero-traffic Cloud Run canary probe (`200` + enforced CSP/HSTS/COOP headers) before `100%` shift.
- [ ] **[Blocker #11] Design-Partner Pilots (Track A):** Onboard `1–3` Indian SME manufacturing plants under adult-signed pilot agreements (`$0` / manual GST invoice) to measure RFQ throughput, real Gemini COGS, and willingness to pay (`docs/DESIGN_PARTNER_PROGRAM.md`, `docs/PRICING_VALIDATION_PLAN.md`).

---

## Stage 5 — Track B Commercial Billing, Seat Limits & Marketplace Publishing *(Blockers #8, #9, #12)*

- [ ] **[Blocker #9] Server-Side Seat & Multi-Org Caps:** Implement SQL/API enforcement in `server/pgStore.ts` and `POST /api/organizations` for member seat limits (`3` / `10` / `25`) and org counts (`1` / `1` / `3`) matching validated plans.
- [ ] **[Blocker #8] Payment / MoR Webhook Lifecycle & Tax:** Integrate adult/entity-verified MoR (`Dodo Payments` / `Paddle`) with raw-body cryptographic signature checks, `300s` replay guard, idempotent `billing_webhook_events` SQL persistence, upgrade/downgrade/cancellation states, and GST/LUT invoicing (`docs/MULTI_PLATFORM_PUBLISHING_PACKAGE.md`).
- [ ] **[Blocker #12] Publishing Visual Assets, Support SLA & Adult Publisher KYC:** Configure live custom domain, `support@` SLA inbox, capture `3–5` `1270×760` screenshots + `90s` walkthrough video (`DEMO_MODE=true` synthetic data only, `docs/YOUTUBE_DEMO_PACKAGE.md`), collect `2–5` real pilot reviews, complete adult publisher KYC, and submit in channel order (`GitHub -> YouTube -> SaaSHub -> AlternativeTo -> Product Hunt -> G2 / Capterra`). **Do NOT list on AppSumo / LTD marketplaces.**
