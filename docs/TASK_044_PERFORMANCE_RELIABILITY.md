# NORUS QUOTEFLOW — TASK 044: Performance, Scalability & Reliability Engineering Report

**Audit Date:** 2026-12-04  
**Scope:** Directly measured bundle artifacts, browser timing probes, server lifecycle hardening, database indexing, subprocess worker boundaries, and concurrency controls.  
**Honesty Constraint:** No synthetic multi-hundred-RPS load tests were executed against managed Cloud SQL; all figures below represent directly measured local build/test/Chromium outputs or verified code-level bounds.

---

## 1. Directly Measured Build, Test & Browser Timings

### Production Frontend Bundle (`npm run build`, Vite `v8.3.8`)
- **Modules Transformed:** `1984` modules in `2.05s`.
- **Emitted Assets:**
  - `dist/index.html`: `1.43 kB` (`0.72 kB` gzip)
  - `dist/assets/index-M-0OHLdE.css`: `37.30 kB` (`7.48 kB` gzip)
  - `dist/assets/purify.es-Dzkdzyfv.js`: `28.50 kB` (`11.42 kB` gzip — lazy PDF chunk)
  - `dist/assets/index.es-xIjXFESy.js`: `151.37 kB` (`48.88 kB` gzip — lazy PDF chunk)
  - `dist/assets/html2canvas-B65yqQ1z.js`: `199.39 kB` (`46.73 kB` gzip — lazy PDF chunk)
  - `dist/assets/index-29V3oTvz.js`: `1,497.39 kB` (`403.90 kB` gzip — primary application bundle)
- **Bundle Finding:** The main JS chunk (`1,497.39 kB` minified / `403.90 kB` gzip) exceeds Vite's `500 kB` minified chunk advisory due to eager inclusion of `jspdf`, `write-excel-file`, `firebase/auth`, and workspace views. Recommended post-pilot improvement: dynamic-import `exporters.ts` and secondary routes.

### Headless Chromium Navigation & API Timings (Local `DEMO_MODE=true` + Vite Dev Middleware, `1440x900`)
- Initial root load to `networkidle`: `1835 ms`
- Navigation `domContentLoadedEventEnd`: `1030 ms`
- Navigation `loadEventEnd`: `1033 ms`
- `/api/public/config` HTTP response: `1–3 ms`
- `/api/auth/me` HTTP response: `1–2 ms`
- `/api/demo-workspace` HTTP response: `60 ms`
- `/api/public/contact` POST (dev outbox): `21 ms`
- Full Playwright E2E download verification (`browserE2E.mjs`): generated `21,821 B` PDF and `7,666 B` XLSX cleanly with `0` runtime errors.

### Test Suite Execution Durations (`npm test`, `node scripts/run-tests.mjs`)
- **Phase 1 (`17` parallel files):** `110` subtests (`96` pass, `0` fail, `14` skip) completed in `114,243.81 ms` (`114.24 s`).
- **Phase 2 (`4` serial shared-DB files, `--test-concurrency=1`):** `32` subtests (`25` pass, `0` fail, `7` skip) completed in `13,980.56 ms` (`13.98 s`).

---

## 2. Database Indexing, Query & Memory Bounds

| Component | Verified Architecture & Bounds | Status |
| :--- | :--- | :--- |
| **PostgreSQL Connection Pool** | `src/db/index.ts` configures `pg.Pool` (`max: 10`, `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 10000`, Cloud SQL Unix socket support + optional TLS `SQL_SSL`). | **Verified** |
| **Audit Log Pagination & Streaming Export** | `0004_supplier_archival_and_audit_index.sql` creates composite index `audit_logs_org_created_id_idx (organization_id, created_at DESC, id DESC)`. `GET /api/audit-logs` uses keyset `(created_at, id)` cursors (`limit <= 100`), and `GET /api/audit-logs/export` streams chunked batches (`500` rows/page) with an explicit `25,000`-row export cap rather than loading entire tenant audit history into Node memory. | **Verified** |
| **Transmutation & Concurrency Locks** | `submitAward`, `decideAward`, `withdrawAward`, `updateMemberRole`, `acceptInvitation`, `verifyEmailByToken`, `resetPasswordByToken`, and `reserveExtractionQuota` execute inside PostgreSQL transactions with row locks / unique atomic updates to prevent TOCTOU double-awards, ownerless orgs, or quota overruns. | **Verified (Code + CI PG16)** |
| **Upload & Worker Isolation** | Multer caps raw uploads at `25 MB`; `server/spreadsheetWorker.mjs` runs `read-excel-file` in a dedicated Node subprocess (`--max-old-space-size`, wall-clock kill timer, row/column limits) so malformed `.xlsx`/`.csv` files cannot block the main Express event loop or crash the HTTP server. | **Verified** |
| **Background Maintenance Locking** | `server/maintenance.ts` acquires PostgreSQL advisory lock (`pg_try_advisory_lock`) before pruning expired sessions/tokens/rate buckets/orphaned temp files or retrying `storage_deletion_outbox` rows, safe across multi-instance Cloud Run autoscaling. | **Verified** |

---

## 3. Cloud Run / Production Process Reliability Hardening (Added in Task 041)

1. **Runtime Dependency Integrity (`package.json`):** Moved `"tsx": "^4.21.0"` into runtime `dependencies` so Cloud Run container builds using `npm ci --omit=dev && npm start` resolve `tsx` cleanly.
2. **GFE / Load Balancer Keep-Alive Alignment (`server.ts`):** Set `httpServer.keepAliveTimeout = 65_000` and `httpServer.headersTimeout = 66_000` (exceeding Cloud Run / Google Front End's 60-second idle keep-alive timer) to eliminate sporadic HTTP 502 connection-reset races.
3. **Graceful Signal Shutdown (`server.ts`):** Added `SIGTERM` and `SIGINT` handlers that clear `maintenanceTimer`, call `httpServer.closeIdleConnections?.()`, wait cleanly for active HTTP requests to close within a 10-second timeout budget, and drain `defaultPool.end()` before exiting.

---

## 4. Reliability Caveats Requiring Live Environment Validation

- Sustained concurrency load testing (`k6` / Cloud Run autoscaling behavior under concurrent PDF uploads and Gemini API latency spikes) has **not** been executed because managed Cloud Run / Cloud SQL / Gemini API keys are not provisioned in this environment.
- Single-instance rate limiting uses PostgreSQL `rate_limit_buckets`; at very high request rates (>1,000 req/s across orgs), monitoring DB lock contention on `rate_limit_buckets` during pilot traffic is recommended.
