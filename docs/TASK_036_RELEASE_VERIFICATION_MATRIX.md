# NORUS QUOTEFLOW — Task 036 Release Verification Matrix

**Date:** 2026-12-02  
**Audited Baseline:** Remote `main` @ `54914d5977aac893d5976b828614e5653bd1898c`

---

## 1. Directly Observed Commands & Checks (Executed in Task 036 on `2026-12-02`)

| Check / Tool | Command / Target | Environment | Observed Result | Exact Scope & Caveats |
|---|---|---|---|---|
| **GitHub Repo Parity** | GitHub API tree vs `/app/applet` SHA-1 blobs | Workspace (`NO_GIT_DIR`) vs Remote `main` (`54914d59`) | **VERIFIED (`174/174` match)** | `0` modified, `0` local-only, `0` remote-only prior to Task 036 reports. |
| **Remote GitHub CI Metadata** | GitHub Actions Run `#32` (`id: 46728843304`, `54914d59`) | `ubuntu-latest` + `postgres:16-alpine` | **REPORTED `success` (`verify` + `browser-e2e`)** | **Raw job logs returned `HTTP 403` unauthenticated** — exact subtest pass/skip counts inside CI `npm test` could not be inspected; `1` post-fix run only. |
| **TypeScript Check** | `npm run lint` (`tsc --noEmit`) | Local Node `v22` | **VERIFIED PASS (`exit 0`, `0` errors)** | Full client + server + test typecheck clean. |
| **Production Frontend Build** | `npm run build` (`vite build`) | Local Node `v22` | **VERIFIED PASS (`exit 0`, `1,983` modules, `3.08s`)** | Emits chunk-size warning (`index-CCcgIoWj.js` `1,489.89 kB`) & `vite.config.ts:22` `__dirname`. |
| **Automated Test Suite** | `npm test` (`node scripts/run-tests.mjs`) | Local Node `v22` *(no PG16, no Gemini key)* | **PARTIAL (`107` total: `88` pass, `0` fail, `19` skip)** | Phase 1 (`13` files): `68` pass / `13` skip (`12` PG16 + `1` Gemini); Phase 2 (`3` serialized files): `20` pass / `6` skip (`6` PG16). |
| **Demo Browser E2E** | `node tests/browserE2E.mjs` | Local Chromium vs `127.0.0.1:3000` (`DEMO_MODE=true`) | **VERIFIED PASS (`BROWSER_E2E_PASSED`)** | Validated math gate, award lock/withdraw/reject/approve, `%PDF-` (`21,821` B), `PK` `.xlsx` (`7,659` B), `0` console/page errors. |
| **Auth & Invite Browser E2E** | `node tests/browserAuthInvitationE2E.mjs` | Local Chromium vs `dist/` + stub auth Express server | **VERIFIED PASS (`AUTH_INVITATION_BROWSER_E2E_PASSED`)** | Tests UI over mocked `/api/auth/*` and `/api/invitations/accept` handlers (not real PostgreSQL). |
| **Public Website Browser E2E** | `node --import tsx tests/browserPublicWebsiteE2E.mjs` | Local Chromium vs `dist/` | **VERIFIED PASS (`PUBLIC_WEBSITE_BROWSER_E2E_PASSED`)** | All `10` public routes, desktop (`1440x900`) & mobile (`390x844`) zero overflow, `/api/public/contact` dev-outbox path. |
| **Dependency Vulnerability Scan** | `npm audit --json` & `npm ls websocket-driver` | Local `package-lock.json` | **OBSERVED (`9` advisories: `5` high, `4` mod, `0` crit)** | New `websocket-driver <=0.8.0` (`high` via `firebase -> @firebase/database`), `@grpc/grpc-js` (`high`), nested `esbuild` (`mod` via `drizzle-kit`); `xlsx` absent. |
| **Disposable PG16 Execution** | `18` PG16 tests (`TEST_SQL_*`) & `0000`–`0004` DDL | Local Container | **BLOCKED (`18` skipped)** | Local container lacks `psql` / PostgreSQL 16; CI Run `#32` passed at job level, raw logs `403`. |
| **Live Gemini Extraction** | `RUN_LIVE_GEMINI_TESTS=true` (`tests/extractionValidation.test.ts:286`) | Local & CI | **BLOCKED (`1` skipped everywhere)** | Never executed live against `gemini-4-hydrogen`; `costVerified: false`. |
| **Live Cloud Infra & PITR Drill** | Cloud SQL `0001`–`0004`, S3/R2, Resend DNS, Firebase Domains, PITR clone | GCP / Cloud Vendors | **NOT EXECUTED** | No backing production/staging resources provisioned or probed in Task 036. |

---

## 2. Production & Marketplace Gate Matrix

| Gate | Verdict Today | Minimum Unblockers Required |
|---|---|---|
| **Controlled Design-Partner Pilot (`1–3` SMEs)** | **NOT YET READY (`C` -> unblock via `Task 037` + Staging Gate)** | Close `MCR-05`..`MCR-10` (`Task 037`), pass readable PG16 + production-CSP CI, apply Cloud SQL `0001`–`0004` + PITR drill, provision S3/R2/Resend/domain/monitoring, execute `RUN_LIVE_GEMINI_TESTS=true`, and establish adult (`18+`) legal operator + non-draft pilot terms. |
| **Direct Global Self-Serve SaaS (Dodo / Paddle MoR)** | **NOT READY (`NOT STARTED`)** | Pilot completion, `tokenCostVerified: true`, adult-owned corporate entity + CA GST/LUT, non-draft `/privacy` `/terms` `/refund-policy` `/security`, MoR checkout/webhooks, and enforced tier seat caps (`3`/`10`/`25`). |
| **Product Hunt / Hacker News / YouTube Launch** | **NOT READY (`PARTIALLY COMPLETE`)** | Live production site + isolated public `demo.<domain>`, non-draft legal pages, working self-serve signup/trial, crisp product screenshots, and recorded 90s walkthrough video. |
| **G2 / Capterra / GetApp / TrustRadius** | **NOT READY (`BLOCKED`)** | Public GA commercial product + corporate email/domain + **`>= 5` verified paying/pilot customer reviews**. |
| **AppSumo / Enterprise Cloud Marketplaces (`AWS` / `GCP`)** | **NOT READY (Explicitly Deferred)** | Validated unit economics + adult GST/e-invoicing entity + standalone seller account + `ResolveCustomer`/`GetEntitlement`/SNS fulfillment (`AWS` deferred until explicit enterprise demand). |
