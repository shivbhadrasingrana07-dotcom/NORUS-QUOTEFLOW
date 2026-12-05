# Next Task — Operator Sync, Adult Legal Governance, Live Staging Verification & Production Cutover

## Project Engineering Closure Complete Through Task 060 (`TASK_052_TO_060_CLOSURE_REPORT.md`, `FINAL_PUBLISHING_CHECKLIST.md`, & `FINAL_RELEASE_GATE_REPORT.md`)
- **Application Feature Scope Frozen (`CODE_READY` / `WORKFLOW_READY` / `SECURITY_READY (CODE)` / `CI_VERIFIED` on `b834a38d`; `NO-GO` Public Launch):**
  - **Verified Remote GitHub `main`:** `b834a38d99e524e35d4e6c0bb6e8bf3e75982f25` (`2026-12-04T19:09:53Z`) — **CI Run `#40` (`47405402054`) passed** `verify`, `browser-e2e`, and `prod-csp-pg-e2e` cleanly.
  - **Verified Local Parity & Fresh Execution:** `214/215` files match `b834a38d` byte-for-byte (with local `bun.lock` already aligned with runtime `tsx` + Tasks 052–060 docs updated). Fresh local runs passed `npm ci --ignore-scripts --dry-run` (`0`), `npm run lint` (`0` errors), `npm run build` (`1,984` modules in `1.77s`), `NODE_ENV=test SESSION_SECRET=... npm test` (`143` subtests: `122` pass, `0` fail, `21` explicit env-skips [`20` PG16 passed in CI `#40` + `1` live Gemini]), 3 Playwright Chromium E2E suites + `1440x900`/`390x844` overflow checks, and `staging:preflight` / `staging:verify` (`RELEASE_BLOCKED`, `connectivityVerified: false`, `costVerified: false`).

## Immediate External Operator Sequence (`docs/FINAL_PUBLISHING_CHECKLIST.md`)

1. **Sync Closure Docs & `bun.lock` to `main` & Confirm Follow-Up CI:** Copy local `bun.lock` and Tasks 052–060 `docs/*.md` into a clean clone of `main`, commit, push, and confirm GitHub Actions passes `verify`, `browser-e2e`, and `prod-csp-pg-e2e`.
2. **Establish Adult (`18+`) Legal Governance & Replace `REVIEW DRAFT` Policies:** Complete entity formation / adult signatory designation (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`) and legal counsel sign-off removing `REVIEW DRAFT` disclaimers (`docs/TRUST_AND_LEGAL_REVIEW.md`).
3. **Provision Isolated Staging Infrastructure & Capture `STAGING_VERIFIED` Evidence:** Provision staging Cloud SQL PG16 (daily backups + `7`-day PITR + backup snapshot ID), private S3/R2 bucket, Resend verified DNS domain + `APPROVED_TEST_EMAILS`, staging Cloud Run (`NODE_ENV=production`, `DEPLOY_ENV=staging`, `CSP_MODE=enforce`, `DEMO_MODE=false`), Secret Manager entries, Firebase Authorized Domains + Identity Toolkit IAM, and `ERROR_WEBHOOK_URL`; execute `staging:preflight`, `db:migrate:schema --apply --target=staging`, PITR clone restore drill, and `staging:verify --mode=live-staging ... --enable-live-gemini --strict-gate` until `STAGING_VERIFIED` & `costVerified: true`.
4. **Execute Separate Production Cutover (`docs/TASK_047_PRODUCTION_READINESS.md`) & Track A Design-Partner Pilots Before Track B Commercial Launch.**

