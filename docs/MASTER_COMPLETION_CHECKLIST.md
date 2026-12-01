# NORUS QUOTEFLOW — Master Completion Checklist & Pre-Launch Roadmap

**Audit Task:** Task 033 (Read-Only Master Readiness Audit)  
**Date:** 2026-12-01  
**Allowed Statuses Used Strictly:**  
- `COMPLETE — VERIFIED` *(Observed passing/implemented directly in Task 033)*  
- `COMPLETE — REPORTED ONLY` *(Prior tasks/CI reported pass; not re-executed live in Task 033)*  
- `PARTIALLY COMPLETE` *(Substantial progress exists, with concrete code, test, or operational gaps)*  
- `NOT STARTED` *(Not yet built or provisioned)*  
- `BLOCKED` *(Cannot proceed/verify until external credential, infra, git push, or adult legal prerequisite is resolved)*

---

## 1. Master Completion Checklist

| ID | Workstream / Item | Status | Missing Work | Impact | Priority | Dependencies | Recommended Next Task | Acceptance Criteria | Independent Verification Method |
|---|---|---|---|---|---|---|---|---|---|
| **CHK-01** | Core Normalization, Math Gate (`max(1.5, 0.5%)`), UOM, ITC & Ranking | `COMPLETE — VERIFIED` | None in core calculation logic. | High (Core value) | `P3` | None | N/A | Deterministic math gate, pro-rata overhead, 0-base FOC split, ITC unwinding, L1 exclusions pass. | `npm test` (`tests/normalization.test.ts` verified passing in Task 033). |
| **CHK-02** | Comparative Statement A4 PDF & 4-Sheet Formula Excel Export | `COMPLETE — VERIFIED` | Lazy-load heavy export bundles for faster landing TTI. | Medium | `P3` | None | `Task 034/035` | Valid A4 PDF + ECMA-376 `<f>` Excel without `xlsx` package. | `npm test` (`tests/exporters.test.ts` verified passing in Task 033) + manual file open in Excel/LibreOffice. |
| **CHK-03** | Upload Hardening & Isolated Spreadsheet Worker (`128 MB / 5s`) | `COMPLETE — VERIFIED` | None on CSV/TSV/XLSX/ZIP/XXE/macro/legacy `.xls` 415 guards. | High (Security) | `P3` | None | N/A | Malicious ZIP/XXE/macro/`.xls` rejected; empty env passed to worker. | `npm test` (`tests/extractionValidation.test.ts` offline tests verified passing). |
| **CHK-04** | Extraction Review, Split-Award Allocation & Price Memory Workflow | `COMPLETE — VERIFIED` | Live PG concurrency tests unrun locally (covered under CHK-13). | High (Core UX) | `P2` | CHK-13 | `Task 034/Staging` | Buffered drafts, lock after approval/pending, Kahan split-award, historical rejections. | `npm test` + Playwright `browserE2E.mjs` + PG16 integration tests. |
| **CHK-05** | RFQ, Supplier & Catalog Item Edit / Archive / Close CRUD | `PARTIALLY COMPLETE` | Add `PATCH`/`DELETE`/archive routes (`server.ts`, `pgStore.ts`) + edit/close UI (`RfqWorkspace`, `SecondaryViews`). | High (Daily usability & pilot blockers) | `P1` | None (App code) | **Task 034 (App Completeness)** | Buyers/admins can edit/close RFQs, edit/archive suppliers, and edit/archive catalog items with audit logging & lock guards. | Unit + PG integration CRUD tests + Playwright UI check. |
| **CHK-06** | In-App Usage & Quota Meter UI (`GET /api/organization/usage`) | `NOT STARTED` *(UI)* / `COMPLETE — VERIFIED` *(API)* | Build Quota & Storage banner/card in `OrganizationView` & warning banner in `RfqWorkspace`/`Sidebar` calling `GET /api/organization/usage`. | High (Prevents blind `429` surprises) | `P1` | None (App code) | **Task 034 (App Completeness)** | Org usage %, remaining extractions, storage used/limit, and plan tier visible in-app; warning shown at `>=80%`. | `tsc --noEmit`, `vite build`, and Playwright assertion against `/api/organization/usage`. |
| **CHK-07** | Workspace Pagination, Audit Log API Pagination & Audit Export | `PARTIALLY COMPLETE` | `loadTenantWorkspace` loads full org dataset and hard-caps `audit_logs` at `300`. Add paginated `GET /api/audit-logs`, filter/CSV export, and paged/scoped RFQ queries. | Medium–High (Scale & audit compliance) | `P1` | None (App code) | **Task 034 (App Completeness)** | Audit trail supports >300 events via server pagination + CSV/JSON export; workspace load bounded. | PG test with >350 audit rows verifying cursor/offset pagination and tenant isolation. |
| **CHK-08** | Self-Serve Profile Edit, Password Change & Account/Data Export | `NOT STARTED` | Add `PATCH /api/auth/me`, `POST /api/auth/change-password`, and owner tenant JSON export / deletion request flow. | Medium (User & DPDPA autonomy) | `P2` | None (App code) | **Task 035** | Logged-in user can change password (revoking other sessions) & update name; owner can export org JSON. | Route + PG session revocation tests. |
| **CHK-09** | Seat Limits (`3`/`10`/`25`) Enforcement & Live/Org FX Rate Table | `NOT STARTED` | Enforce `maxUsers` from `usagePolicy.ts` across invites/member activation; allow org FX defaults/dates instead of hardcoded constants only. | Medium (Tier integrity & FX accuracy) | `P1` | CHK-19 | **Task 034/035** | Invites/activations exceeding tier seat cap return clear `402`/`403`/`429`; org FX rates configurable. | Unit + PG concurrency test on simultaneous member invites. |
| **CHK-10** | Security Hardening: Missing Throttles, Invite Email Handling, `audit_logs` DB Trigger & CSP | `PARTIALLY COMPLETE` | Add `PostgresRateLimitStore` to `switch`, `workspace`, `usage`, `signed-url`; wrap `resend-verification` & invite email send cleanly (`try/catch`/warning); add DB `BEFORE UPDATE OR DELETE` trigger on `audit_logs`; enforce `CSP_MODE=enforce` & reduce `'unsafe-inline'`. | High (Security hardening) | `P1` | None (App code) + Infra env | **Task 034 + Staging** | No unhandled 500 on transient Resend failure; SQL `UPDATE audit_logs` fails at DB level; CSP passes in `enforce` mode. | Unit + PG trigger test + Playwright console check under `CSP_MODE=enforce`. |
| **CHK-11** | Drizzle `_journal.json` vs `0001`–`0003` Migration Parity | `PARTIALLY COMPLETE` | `_journal.json` tracks only `0000`; create unified idempotent `scripts/apply-pg-migrations.ts` (or recorded migration table) used by both CI and deploy. | High (Prevents prod schema drift) | `P1` | None | **Task 034** | Fresh DB and incremental Cloud SQL upgrade run exact same ordered SQL + index assertions cleanly. | Ephemeral PG16 fresh + incremental run in CI. |
| **CHK-12** | Public Website CI Wiring & Real-PG Browser E2E | `PARTIALLY COMPLETE` | Add `tests/browserPublicWebsiteE2E.mjs` to `.github/workflows/ci.yml` + add real PG16 + `NODE_ENV=production` Playwright smoke test. | Medium–High (Release confidence) | `P1` | CHK-14 | **Task 034** | CI runs all 3 Playwright scripts and fails on broken links, mobile overflow, or real-PG auth/CSP failures. | Green GitHub Actions `verify` + `browser-e2e` job logs. |
| **CHK-13** | Full PG16 Integration/Concurrency Verification (`17` Local Skipped Tests) | `BLOCKED` | Run `npm test` against real `postgres:16-alpine` (`TEST_SQL_*` configured) on current Task 021–032+ code. | **Critical (`P0`)** | `P0` | Disposable PG16 / CI push | **Staging / CI Push** | `0` failed and `0` PG16-skipped tests (`17` PG tests execute and pass). | Observe `npm test` output showing all `17` PG tests `ok` (`skip=0` for DB). |
| **CHK-14** | Push Tasks 021–032 to GitHub & Observe Remote CI Pass | `BLOCKED` | Remote GitHub `main` stopped at Task 020 (`Run #12`, `REPORTED`). Push pending explicit operator authorization. | High | `P1` | Git push approval | **Operator Action** | GitHub Actions passes `verify` + `browser-e2e` on latest HEAD commit. | GitHub Actions workflow URL/status showing green run on latest commit. |
| **CHK-15** | Live Gemini Extraction & Token Cost Calibration (`gemini-4-hydrogen`) | `BLOCKED` | Execute `RUN_LIVE_GEMINI_TESTS=true` with real `GEMINI_API_KEY`; test real manufacturing PDF/image/XLSX quotes; calibrate `UNIT_ECONOMICS_VALIDATION.md` (`tokenCostVerified: true`). | **Critical (`P0`)** | `P0` | Valid `GEMINI_API_KEY` | **Staging / Live AI Check** | Live smoke test passes; actual token usage logged in `ai_token_usage_logs`; cost per quote verified positive margin. | Test run output (`ok` on `tests/extractionValidation.test.ts:283`) + DB `ai_token_usage_logs` row inspection. |
| **CHK-16** | Managed Cloud SQL Schema (`0001`–`0003`), `org-kalyani-hydraulics` Bootstrap, Daily Backups & PITR Restore Drill | `BLOCKED` | Take pre-migration snapshot, apply `0001`–`0003`, run `org:bootstrap-owner`, enable `7`-day PITR, perform real restore drill into staging DB. | **Critical (`P0`)** | `P0` | Cloud SQL access + Backup | **Staging Cutover** | `21` tables present, `requiresFirstOwnerBootstrap === false`, PITR restore verified end-to-end. | `psql` table/index verification + `org:bootstrap-owner` inspect JSON + restore drill timestamped record. |
| **CHK-17** | Production Domain/TLS, S3/R2 Bucket, Resend DNS, Firebase Domains, Secret Manager, `CSP_MODE=enforce`, Monitoring & Maintenance Cron | `NOT STARTED` | Provision custom domain (`APP_URL`), private S3/R2 (`STORAGE_PROVIDER=s3`), Resend DNS + `CONTACT_NOTIFICATION_EMAIL`, Firebase Authorized Domains + IAM, distinct secrets, `ERROR_WEBHOOK_URL`, and Cloud Scheduler (`ops:maintenance`). | **Critical (`P0`)** | `P0` | External cloud accounts & DNS | **Staging / Prod Infra Provisioning** | `NODE_ENV=production` boots cleanly; `/api/ready` returns `200`; real email, file upload/presign, Google sign-in, and maintenance job succeed. | Live smoke tests on staging/prod URL + `ERROR_WEBHOOK_URL` test alert + outbox check. |
| **CHK-18** | Adult (`18+`) Legal Owner / Corporate Entity, CA GST/LUT & Final Legal Policies | `BLOCKED` | Establish adult (`18+`) legal operator/entity, obtain counsel + CA sign-off, replace `REVIEW DRAFT` banners & bracketed placeholders on `/privacy`, `/terms`, `/refund-policy`, `/security`. | **Critical (`P0`)** | `P0` | Adult owner / legal counsel / CA | **Founder Governance Milestone** | Zero `REVIEW DRAFT` banners; named legal entity, jurisdiction, Grievance Officer & GST/LUT ready. | Visual/DOM check of all 4 legal routes + signed governance checklist. |
| **CHK-19** | Billing, Subscriptions, Invoices, Plan Upgrades & MoR Webhooks | `NOT STARTED` | Implement checkout session, customer portal, subscription state table/columns, idempotent MoR webhook verification, and self-serve upgrade UI. | **Critical (`P0` for public SaaS)** | `P0` | CHK-18 (Adult entity/bank/MoR KYB) | **Task 036 (Commercial Billing)** | Test upgrade `pilot_free -> starter -> growth` updates `organizations.plan_tier` cleanly via webhook; refund/cancel works. | Webhook signature unit + PG integration test + sandbox MoR checkout test. |
| **CHK-20** | Isolated Public `DEMO_MODE` Sandbox Host, GitHub Media & YouTube Demo | `PARTIALLY COMPLETE` | Optionally host isolated read-safe `demo.<domain>`; capture clean screenshots & record 90s YouTube video (`YOUTUBE_DEMO_PACKAGE.md`) after git push. | Medium | `P2` | CHK-14, CHK-17 | **Launch Assets Milestone** | Public visitors can watch walkthrough and test isolated sandbox with zero PII exposure. | Live YouTube link + sandbox URL curl/browser verification. |
| **CHK-21** | Controlled Pilot Onboarding (`1–3` Manufacturing SMEs) & Pricing Validation | `NOT STARTED` | Conduct buyer discovery outreach (`Task 030`), onboard 1–3 assisted manufacturing design partners on staging/prod, collect willingness-to-pay & `>=5` verified reviews before `G2`/`Capterra`. | **Critical (`P0` before global launch)** | `P0` | CHK-05, CHK-06, CHK-15..18 | **Pilot Execution** | At least 1–3 manufacturing procurement teams complete live RFQ -> CS export cycles and provide documented feedback/WTP. | Documented pilot usage metrics (`quotations`, `awards`) + signed buyer feedback / review links. |

---

## 2. Ordered Pre-Launch Execution Roadmap

```text
PHASE 1 — Application & CI Completeness (Safe Repo Engineering — Task 034)
  ├── CHK-06: In-app Quota & Usage Meter UI (wire GET /api/organization/usage)
  ├── CHK-05: RFQ, Supplier & Catalog Item Edit / Close / Archive CRUD
  ├── CHK-07: Paginated GET /api/audit-logs + CSV/JSON audit export + bounded workspace load
  ├── CHK-10: Missing endpoint rate limiters, invite/resend email try-catch, audit_logs DB trigger
  ├── CHK-11: Idempotent SQL migration runner resolving _journal.json drift
  └── CHK-12: Wire browserPublicWebsiteE2E.mjs + real-PG browser E2E into .github/workflows/ci.yml

PHASE 2 — Independent Verification & Infrastructure Staging Cutover (Operator + Infra)
  ├── CHK-14: Authorize git push -> run full CI on GitHub Actions (postgres:16-alpine) [CHK-13]
  ├── CHK-17: Provision staging/prod Domain+TLS, Private S3/R2, Resend DNS, Firebase Domains, Secret Manager
  ├── CHK-16: Snapshot Cloud SQL -> apply 0001-0003 -> bootstrap owner -> enable 7-day PITR + restore drill
  ├── CHK-15: Run live Gemini smoke + calibration tests (RUN_LIVE_GEMINI_TESTS=true) -> verify unit economics
  └── CHK-09/10: Flip CSP_MODE=enforce + Cloud Scheduler maintenance + ERROR_WEBHOOK_URL alert test

PHASE 3 — Adult Legal Governance & Assisted Manufacturing Pilot
  ├── CHK-18: Establish adult (18+) legal operator/entity, CA/GST sign-off, remove REVIEW DRAFT banners
  ├── CHK-20: Publish pushed README + screenshots + 90s YouTube demo + optional isolated demo.<domain>
  └── CHK-21: Run assisted 1–3 SME manufacturing pilots -> validate workflow ROI & willingness to pay

PHASE 4 — Commercial Billing & Global Distribution Launch
  ├── CHK-19: Implement MoR Billing / Checkout / Webhooks + seat-cap enforcement [CHK-09]
  ├── CHK-08: Complete self-serve password change, profile edit & DPDPA data export/delete
  └── Launch publicly on Product Hunt, SaaSHub, AlternativeTo, Show HN -> G2/Capterra once >=5 reviews exist
```
