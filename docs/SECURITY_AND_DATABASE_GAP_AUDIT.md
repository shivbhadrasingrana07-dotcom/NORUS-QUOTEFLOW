# NORUS QUOTEFLOW — Security & Database Gap Audit (Domains B & C)

**Audit Task:** Task 033 (Read-Only Engineering & Security/DB Audit)  
**Date:** 2026-12-01  
**Scope:** Application security controls (`server.ts`, `server/security.ts`, `server/rateLimiter.ts`, `server/firebase-admin.ts`, `server/objectStorage.ts`, `server/storageDeletionOutbox.ts`, `server/spreadsheetWorker.mjs`) + PostgreSQL schema & migrations (`src/db/schema.ts`, `src/db/index.ts`, `drizzle/0000`–`0003`, `server/pgStore.ts`).

---

## 1. Domain B — Security & Data Protection Findings

| ID | Area / Control | Status | Severity | Evidence & Observed Gap |
|---|---|---|---|---|
| SEC-01 | Production Startup Fail-Closed Configuration | `VERIFIED` | Info | `server.ts:294-370` & `src/db/index.ts:41-55` fail closed in `NODE_ENV=production` if `DEMO_MODE=true`, `SESSION_SECRET < 32`, `RATE_LIMIT_HMAC_SECRET < 32` or equal to `SESSION_SECRET`, placeholder `APP_URL`/`SQL_*`/`RESEND_API_KEY`/`EMAIL_FROM`, `STORAGE_PROVIDER !== 's3'`, or `FIREBASE_CHECK_REVOKED === 'false'`. |
| SEC-02 | CSP `style-src 'unsafe-inline'` & Default `report-only` Mode | `PARTIALLY VERIFIED` | `P1` | `buildProductionCspPolicy()` (`server.ts:130-165`) sets `style-src 'self' 'unsafe-inline'` (no CSS nonces/hashes) and defaults `CSP_MODE` to `'report-only'` unless `CSP_MODE=enforce` is explicitly configured in production env. |
| SEC-03 | Unthrottled Authenticated Endpoints | `PARTIALLY VERIFIED` | `P2` | Login/register/forgot-password/reset-password/resend-verification/contact/extract use `PostgresRateLimitStore`, **but `POST /api/organizations/switch`, `GET /api/workspace`, `GET /api/organization/usage`, and `GET /api/documents/:id/signed-url` rely solely on session auth without explicit rate limiters**. |
| SEC-04 | Invitation & `resend-verification` Email Error Handling | `PARTIALLY VERIFIED` | `P2` | Unlike `/register` and `/forgot-password`, `POST /api/auth/resend-verification` and `POST /api/organizations/current/invitations` lack dedicated `try/catch` error isolation around `emailProvider.send()`. In `POST /api/organizations/current/invitations`, `pgStore.createInvitation` commits the DB invitation row before `emailProvider.send()`, so transient Resend outages return `500` while leaving an undelivered pending DB invitation. |
| SEC-05 | Local Signed Document URL TTL vs Immediate Revocation | `PARTIALLY VERIFIED` | `P2` | `signLocalDocumentUrl` (`server/objectStorage.ts:63-91`) issues stateless HMAC URLs valid for `300s`; `/api/documents/:docId/content` verifies signature/expiry without re-checking session revocation during that 5-minute window (production uses S3/R2 `300s` presigned URLs, which also inherently remain valid until expiry). |
| SEC-06 | `audit_logs` Immutability Enforced at App Layer Only | `PARTIALLY VERIFIED` | `P2` | Application code provides insert-only audit writes, **but PostgreSQL `audit_logs` has no `BEFORE UPDATE OR DELETE` trigger preventing direct SQL tampering** (explicitly deferred in `drizzle/0001_tenant_integrity.sql` comments). |
| SEC-07 | CSRF, Cookie Security, Session Cap & OAuth Pre-Hijack Guard | `VERIFIED` | Info | Timing-safe `X-CSRF-Token` verification (`server/security.ts`), `HttpOnly; SameSite=Lax` (`Secure` in prod), `MAX_ACTIVE_SESSIONS_PER_USER = 10` (`server/pgStore.ts`), `AUD-P1-01` `409 Conflict` blocking Google login hijack over unverified password accounts (`server.ts`), and email-verification/reset token SHA-256 hashing + session revocation on reset. |
| SEC-08 | Upload Validation & Spreadsheet Subprocess Sandbox | `VERIFIED` | Info | Magic-byte inspection (`server.ts`), `128 MB / 5s` isolated `spreadsheetWorker.mjs` child process with empty env (`NODE_OPTIONS: ''`), OOXML ZIP bomb ratio (`<= 20x`), LFH/CD parity, encrypted ZIP rejection, XXE entity blocking, macro rejection, and `415` legacy `.xls` rejection. |
| SEC-09 | `npm audit` Dependency Advisories (`8` Total, `0` Critical) | `VERIFIED` | `P2` | Direct `npm audit --json` & `npm audit --omit=dev --json` run reported **8 advisories (`4` high, `4` moderate, `0` critical)**: `firebase -> @firebase/firestore -> @grpc/grpc-js <1.13.6` (`high`, unreachable because `src/lib/firebase.ts` imports `firebase/auth` only) and `drizzle-kit -> @esbuild-kit/* -> old esbuild` (`moderate`, CLI/dev-only; app build uses `esbuild@^0.28.2`). `xlsx` package is completely absent. |
| SEC-10 | Error Redaction, Request IDs & Monitoring Hook | `VERIFIED` | Info | `redactSensitiveText` strips secrets/keys/tokens before logging and before `ErrorTrackerHook` dispatch; `X-Request-Id` and `Cross-Origin-Opener-Policy: same-origin-allow-popups` set (`server/monitoring.ts`). |

---

## 2. Domain C — Database & Migrations Findings

### 2.1 Schema Inventory (`src/db/schema.ts` — 21 Tables Verified)
`src/db/schema.ts` defines exactly **21 PostgreSQL tables**:
1. `users`
2. `organizations`
3. `organization_memberships`
4. `invitations`
5. `sessions`
6. `suppliers`
7. `catalog_items`
8. `price_history`
9. `rfqs`
10. `rfq_items`
11. `stored_documents`
12. `quotations`
13. `quotation_lines`
14. `awards`
15. `award_allocations`
16. `audit_logs`
17. `rate_limit_buckets`
18. `organization_monthly_usage`
19. `ai_extraction_reservations`
20. `ai_token_usage_logs`
21. `storage_deletion_outbox`

*(Note: Some older docs before Task 021/025 referenced `17` tables; the verified current count in `src/db/schema.ts` and `.github/workflows/ci.yml:110-115` is `21`.)*

### 2.2 Migration & Structural Gap Register

| ID | Area | Status | Severity | Evidence & Observed Gap |
|---|---|---|---|---|
| DB-01 | Managed Cloud SQL Migrations `0001`–`0003` Unapplied / Unverified | `BLOCKED` | `P0` | `drizzle/0000`–`0003` + rollback scripts exist and pass CI workflow scripts locally in SQL syntax/design, **but none of `0001`–`0003` are verified applied to the live staging/production Cloud SQL instance**, and `org-kalyani-hydraulics` requires `npm run org:bootstrap-owner` owner assignment after `0001`–`0003` application. |
| DB-02 | Local PG16 Database Tests Skipped Without Disposable DB | `BLOCKED` | `P0` | All `17` PostgreSQL integration/concurrency tests (`apiAndDb`, `authAndMultiTenancy`, `opsAndMonitoring`, `usageQuotas`, `task025PrePilotBlockers`, `objectStorageAndRateLimit`, `authSecurityTask023`, `authSecurityTask021`, `e2eWorkflow`) skipped locally due to absent `TEST_DATABASE_URL` / `TEST_SQL_*`. |
| DB-03 | `drizzle/meta/_journal.json` Tracks Only `0000` | `VERIFIED` | `P1` | `drizzle/meta/_journal.json` contains **only `0000_illegal_major_mapleleaf`**. Migrations `0001`, `0001_preflight`, `0002`, and `0003` are raw SQL files applied sequentially via `psql` (`ci.yml:64-102`). Running `drizzle-kit migrate` alone would silently omit `0001`–`0003`, creating high operational drift risk unless consolidated or documented/automated via a single verified migration runner script. |
| DB-04 | Storage Deletion Outbox Worker Scheduling Unprovisioned | `PARTIALLY VERIFIED` | `P1` | `server/storageDeletionOutbox.ts` & `server/maintenance.ts` implement transactional outbox enqueue + `6`-attempt exponential backoff + `failed_permanent` alerting, **but production cron/Cloud Scheduler execution of `npm run ops:maintenance` and monitoring alerts on `failed_permanent` are not provisioned**. |
| DB-05 | `price_history` Intentional Non-FK Snapshot Columns | `VERIFIED` | `P3` | Documented exception in `0001_tenant_integrity.sql`: `price_history.rfq_id` and `price_history.supplier_id` lack foreign-key constraints so historical price-memory survives deleted/archived RFQs or suppliers. |
| DB-06 | Composite Tenant Integrity FKs & Row Locking | `VERIFIED` *(Code/SQL)* / `BLOCKED` *(PG16 Live Run)* | Info | `0001_tenant_integrity.sql` enforces composite `(id, organization_id)` uniqueness and cross-table tenant FKs (`rfq_items`, `quotations`, `quotation_lines`, `awards`, `award_allocations`, `stored_documents`); `0002` + `pgStore` enforce `SELECT ... FOR UPDATE` on `organizations` and atomic quota checks. |
| DB-07 | `scripts/migrate-json-to-postgres.ts` & Backup/PITR Verification | `PARTIALLY VERIFIED` | `P1` | `db:migrate` script exists, while automated Cloud SQL daily backups, `7`-day PITR retention, and a real staging restore drill (`docs/BACKUP_AND_RECOVERY_RUNBOOK.md`) remain unexecuted (`NOT STARTED`). |
