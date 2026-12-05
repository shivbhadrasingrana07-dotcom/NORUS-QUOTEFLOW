# Next Task — Operator Sync, Adult Legal Governance, Live Staging Verification & Production Cutover

## Final Release Execution Closure Complete (`FINAL_RELEASE_EXECUTION_REPORT.md`, `MULTI_PLATFORM_PUBLISHING_PACKAGE.md`, `FINAL_PUBLISHING_CHECKLIST.md`)
- **Application Feature Scope Frozen (`CODE_READY` / `CI_VERIFIED` [`be525241`, Run `#42`] / `SECURITY_READY` [Code] / `WORKFLOW_READY`; `NO-GO` Public Launch):**
  - **Verified Remote GitHub `main`:** `be52524191690aeb55a352cac99fe3ff059d6bcf` (`2026-12-05T05:30:38Z`) — **CI Run `#42`** (`47484187916`) **passed** `verify`, `browser-e2e`, and `prod-csp-pg-e2e` cleanly.
  - **Verified Local Parity & Final Safe Fixes:** `219/219` files match `be525241`, with local `bun.lock` now fully synchronized (`tsx` in `dependencies` + patched `dompurify@3.5.1` & `websocket-driver@0.8.3`, dropping `bun audit` from `9` to `3` transitive entries), `npm ci --ignore-scripts` synced `node_modules` cleanly to `package-lock.json`, and `tests/task041HardeningAndA11y.test.ts` updated to guard `bun.lock` parity alongside `package-lock.json`.

## Immediate External Operator Sequence (`docs/FINAL_PUBLISHING_CHECKLIST.md`)

1. **Sync `bun.lock`, Test Guard & Final Docs to `main` & Confirm Follow-Up CI:** Copy updated local `bun.lock`, `tests/task041HardeningAndA11y.test.ts`, `README.md`, `walkthrough.md`, and updated `docs/*.md` into a clean clone of `main`, commit, push, and confirm GitHub Actions passes `verify`, `browser-e2e`, and `prod-csp-pg-e2e`.
2. **Establish Adult (`18+`) Legal Governance & Replace `REVIEW DRAFT` Policies:** Complete entity formation / adult signatory designation (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`) and legal counsel sign-off removing `REVIEW DRAFT` disclaimers (`docs/TRUST_AND_LEGAL_REVIEW.md`).
3. **Provision Isolated Staging Infrastructure & Capture `STAGING_VERIFIED` Evidence:** Provision staging Cloud SQL PG16 (daily backups + `7`-day PITR + backup snapshot ID), private S3/R2 bucket, Resend verified DNS domain + `APPROVED_TEST_EMAILS`, staging Cloud Run (`NODE_ENV=production`, `DEPLOY_ENV=staging`, `CSP_MODE=enforce`, `DEMO_MODE=false`), Secret Manager entries, Firebase Authorized Domains + Identity Toolkit IAM, and `ERROR_WEBHOOK_URL`; execute `staging:preflight`, `db:migrate:schema --apply --target=staging`, PITR clone restore drill, and `staging:verify --mode=live-staging ... --enable-live-gemini --strict-gate` until `STAGING_VERIFIED` & `costVerified: true`.
4. **Execute Separate Production Cutover (`docs/TASK_047_PRODUCTION_READINESS.md`) & Track A Design-Partner Pilots Before Track B Commercial Billing & Multi-Platform Publishing.**

