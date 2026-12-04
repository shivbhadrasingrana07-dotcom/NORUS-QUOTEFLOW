# Next Task — Operator-Only External Cutover, Live Staging Verification & Adult Legal Governance

## Completed Through Tasks 041–050 (`MASTER_COMPLETION_REPORT.md` & `FINAL_RELEASE_GATE_REPORT.md`)
- **Tasks 041–050 Program Closure (`CODE_READY` / `WORKFLOW_READY` / `SECURITY_READY` Locally; `NO-GO` Public Launch):**
  - Audited remote `main` @ `688ad11362a5ed5ee12e66ec0182b044766a6b11` (CI Run `#38` passing all 3 jobs: `verify`, `browser-e2e`, `prod-csp-pg-e2e`).
  - Remediated 6 verified repo-level gaps locally (`package.json` `tsx` runtime packaging, `server.ts` Cloud Run `keepAliveTimeout = 65s` + `SIGTERM`/`SIGINT` graceful shutdown, programmatic `options.appUrl` CORS matching, `redactSensitiveText(...)` on 6 remaining error log branches, `src/components/ErrorBoundary.tsx`, and keyboard/ARIA accessibility across modals, tables, and forms) with regression coverage in `tests/task041HardeningAndA11y.test.ts`.
  - Produced complete Tasks `041`–`049` reports, `docs/MASTER_COMPLETION_REPORT.md`, and `docs/FINAL_RELEASE_GATE_REPORT.md` enforcing explicit gate separation (`connectivityVerified: false`, `costVerified: false`, under-18 founder legal signatory gate, `NO-GO` public marketplace launch).

## Immediate Operator-Only Action Sequence (Zero Further Repo Edits Needed for Staging)

1. **Push Local Commits & Confirm CI:** Push local Tasks 041–050 commits to `main` and verify GitHub Actions Run `#39+` passes `verify`, `browser-e2e`, and `prod-csp-pg-e2e`.
2. **Establish Adult (`18+`) Legal Governance & Replace `REVIEW DRAFT` Terms/Privacy:** Complete entity formation / adult legal signatory designation (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`) and legal counsel sign-off (`docs/TRUST_AND_LEGAL_REVIEW.md`).
3. **Provision Isolated Staging Infrastructure & Capture `STAGING_VERIFIED` Evidence (`docs/TASK_046_STAGING_VERIFICATION.md`):**
   - Provision isolated staging Cloud SQL PG16 (daily backups + `7`-day PITR + initial backup ID), private S3/R2 bucket, Resend verified DNS domain (`SPF`/`DKIM`/`DMARC`) + `APPROVED_TEST_EMAILS`, staging Cloud Run service (`NODE_ENV=production`, `DEPLOY_ENV=staging`, `CSP_MODE=enforce`, `DEMO_MODE=false`), Secret Manager bindings, Firebase Authorized Domains + Identity Toolkit IAM, and `ERROR_WEBHOOK_URL`.
   - Run `npm run staging:preflight -- --env=staging`, `npm run db:migrate:schema -- --apply --target=staging --confirm-backup-id=<BACKUP_ID>`, Cloud SQL PITR clone restore drill, `npm run org:bootstrap-owner -- --inspect --org-id=org-kalyani-hydraulics --target=staging`, and `npm run staging:verify -- --mode=live-staging --confirm-live-staging --operator-authorized --target=staging --staging-url="https://<staging-domain>" --send-test-email --test-email="<approved-ops-mailbox>" --enable-live-gemini --strict-gate --json` until `STAGING_VERIFIED`.
4. **Execute Separate Production Cutover (`docs/TASK_047_PRODUCTION_READINESS.md`) & Track A Pilots Before Track B Commercial Launch.**
