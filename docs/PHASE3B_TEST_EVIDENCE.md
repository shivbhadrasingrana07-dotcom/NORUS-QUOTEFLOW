# NORUS QUOTEFLOW — Phase 3B Verification & Test Evidence

**Verification Date:** 2026-12-09 (Post-Phase 3B Edits)  
**Environment:** Local build/test sandbox (`/app/applet`) — no external cloud DB, private S3 bucket, Resend domain, or live Gemini API connected.  

---

## 1. Command Execution Summary

| Command | Purpose | Exit Code | Key Observed Result |
| :--- | :--- | :---: | :--- |
| `compile_applet` (`npm run build`) | Production TypeScript + Vite SPA bundle build | `0` | Build succeeded cleanly (`dist/` compiled) |
| `lint_applet` (`tsc --noEmit`) | Whole-repo strict TypeScript check | `0` | Zero TypeScript diagnostics across server, scripts, client, and tests |
| `npx tsx --test tests/phase3bBlockers.test.ts` | Phase 3B regression suite (`E.1`, `E.2`, `E.3`, `E.5`, `E.6`, `E.8`) | `0` | **`6 / 6` PASS**, `0` fail, `0` skipped |
| `npm test` (`node scripts/run-tests.mjs`) | Full unit + HTTP security + contract test suite (`22` test files) | `0` | **`133` PASS, `0` FAIL, `21` SKIPPED** *(see exact breakdown below)* |
| `npm run staging:verify -- --mode=synthetic` | Synthetic staging readiness & offline configuration verification | `0` | **`PASS=21 \| FAIL=6 \| BLOCKED=0 \| NOT_RUN=12 \| WARNING=4`** |

---

## 2. Exact Test Suite Counts (`npm test`)

`scripts/run-tests.mjs` executes in two phases across `22` test files:

- **Phase 1 — Parallel Isolated Suites (`18` files):**
  - `# tests 120` | `# suites 3` | **`# pass 106`** | **`# fail 0`** | `# cancelled 0` | **`# skipped 14`** | `# todo 0`
  - Includes `tests/phase3bBlockers.test.ts` (**6/6 PASS**), `tests/task039StagingReadiness.test.ts`, `tests/task040StagingVerification.test.ts`, `tests/task041HardeningAndA11y.test.ts`, `tests/stabilizationUnit.test.ts`, `tests/objectStorageAndRateLimit.test.ts`, `tests/extractionValidation.test.ts`, etc.
- **Phase 2 — Serialized Shared-DB Maintenance Suites (`4` files):**
  - Files: `tests/migrationRunner.test.ts`, `tests/opsAndMonitoring.test.ts`, `tests/task025PrePilotBlockers.test.ts`, `tests/usageQuotas.test.ts`
  - `# tests 34` | `# suites 0` | **`# pass 27`** | **`# fail 0`** | `# cancelled 0` | **`# skipped 7`** | `# todo 0`
- **Combined Total:** **`133` PASS | `0` FAIL | `21` SKIPPED** (`TEST_DATABASE_URL` / `TEST_SQL_*` disposable PG16 test DB not configured in local sandbox; live PG16 suites remain tested in CI workflow `verify` / `prod-csp-pg-e2e`).

---

## 3. Phase 3B Regression Cases (`tests/phase3bBlockers.test.ts` — 6/6 PASS)

1. **`E.2` CSP PDF Preview (`PASS`):** Verified `buildProductionCspPolicy()` injects exact validated `S3_ENDPOINT` origin into `frame-src`, excludes URL paths and `*` wildcards, preserves `object-src 'none'` and absence of `'unsafe-eval'`, rejects wildcard/malformed storage & Firebase hosts, and emits the enforced `Content-Security-Policy` header on HTTP responses from `createApp`.
2. **`E.1` Storage Healthcheck Fail-Closed (`PASS`):** Verified `S3CompatibleStorageProvider.checkReadiness()` returns `ok: true` on `200`/`404` and **fails closed** (`ok: false`) with explicit `.healthcheck` / `s3:GetObject` diagnostics on `403`, HTTP `500`, and fetch abort timeout.
3. **`E.5` SQL Pool Sizing (`PASS`):** Verified `DEFAULT_SQL_POOL_MAX === 10` preserved, `evaluatePoolCapacityForTier()` models `db-f1-micro` (`25`), `db-g1-small` (`50`), `db-custom-1-3840` (`100`) limits cleanly (`3 × 5 = 15 <= 25` safe; `3 × 10 = 30 > 25` unsafe), and `runStagingPreflight()` emits `WARNING` for `SQL_POOL_MAX=10` in staging and `FAIL` on invalid `SQL_POOL_MAX=0`.
4. **`E.6` PgBouncer `-pooler` Guards (`PASS`):** Verified `assertDirectPostgresForAdvisoryLocks()` throws on `-pooler` endpoints while allowing direct Neon and `/cloudsql/...` sockets; verified `runStagingPreflight()`, `POST /api/ops/maintenance` (`503`), `scripts/apply-pg-migrations.ts --apply`, and `scripts/run-maintenance.ts` all fail closed / flag `-pooler` endpoints without network side effects.
5. **`E.3` Attachment Download Disposition (`PASS`):** Verified `S3CompatibleStorageProvider.createSignedDownloadUrl()`, `LocalPrivateStorageProvider`, `GET /api/documents/:docId/signed-url?disposition=attachment`, and `GET /api/documents/:docId/content` emit `response-content-disposition=attachment` / `Content-Disposition: attachment` cleanly while keeping `inline` as default.
6. **`E.8` Gemini Timeout & Retry Telemetry Failsafe (`PASS`):** Verified `504` timeouts and `429` exhausted retries attach explicit `usageAvailable: false` with `null` token counts (`promptTokenCount`, `candidatesTokenCount`, `totalTokenCount`, `thoughtsTokenCount`) without fabricating counts, and confirmed `ai_extraction_failed` structured logs preserve real metadata on malformed JSON (`220`) while logging `usageAvailable: false` (`null`) on `504` / `429`.

---

## 4. `npm run staging:verify -- --mode=synthetic` Exact Output Counts

- **Totals:** **`PASS=21` | `FAIL=6` | `BLOCKED=0` | `NOT_RUN=12` | `WARNING=4`** (Exit code `0` in synthetic isolation mode)
- **Passed Code & Synthetic Workflow Checks (`21` PASS):** Including `code_migration_manifest_integrity`, `cfg_database_pool_config`, `synthetic_db_migration_and_redaction`, `synthetic_storage_roundtrip_and_token_guard`, `synthetic_email_guard_and_outbox`, `synthetic_firebase_revocation_policy`, `synthetic_gemini_extraction_quality`, `synthetic_app_http_security_workflow`, `operational_test_cleanup`.
- **Expected Local Environment Config Fails (`6` FAIL — sandbox `.env` omits production cloud secrets):**
  1. `cfg_runtime_node_env` (`NODE_ENV="development"`)
  2. `cfg_secrets_session_secret`
  3. `cfg_secrets_rate_limit_hmac`
  4. `cfg_storage_s3_config` (`STORAGE_PROVIDER=local`)
  5. `cfg_email_resend_config`
  6. `cfg_gemini_api_key`
- **Local Environment Config Warnings (`4` WARNING):** `cfg_runtime_allowed_origins`, `cfg_email_contact_notification`, `cfg_monitoring_error_webhook`, `cfg_isolation_staging_vs_prod`.
- **Deferred Live Checks (`12` NOT_RUN — requires provisioned cloud staging):** `db_live_connectivity`, `db_live_migration_state`, `db_live_tenant_integrity`, `storage_live_roundtrip`, `storage_live_public_access_blocked`, `email_live_resend_domain`, `email_live_test_delivery`, `firebase_live_auth_revocation`, `gemini_live_extraction_quality`, `app_live_health_ready`, `app_live_security_headers_csp`, `app_live_auth_rbac_isolation`.
