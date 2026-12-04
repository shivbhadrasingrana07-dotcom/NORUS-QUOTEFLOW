# Security Summary

**Product:** NORUS QUOTEFLOW  
**Audit Date:** 2026-12-04  
**Reviewed Baseline:** GitHub `main` (`688ad11362a5ed5ee12e66ec0182b044766a6b11`) + Task 041 local hardening patches  
**Scope:** Complete backend (`server.ts`, `server/*`), database schema & migrations (`src/db/schema.ts`, `drizzle/*`), frontend (`src/*`), CI/CD (`.github/workflows/ci.yml`), and dependencies (`package.json`, `package-lock.json`).

## Executive Risk & Control Posture

NORUS QUOTEFLOW implements strong production fail-closed defaults across authentication, session management, multi-tenant database constraints, file-upload inspection, spreadsheet subprocess isolation, secret redaction, CSP enforcement, and rate limiting. During this audit, **two concrete application security defects** in the `688ad113` baseline were identified, fixed, and regression-tested locally:

1. **Unredacted Exception Details in Auth & Storage Failure Logs (Fixed Locally):** Six warning log entries in `server.ts` (`register_verification_email_failed`, `forgot_password_email_failed`, `storage_rollback_delete_failed`, `quota_reservation_release_failed`, and both `storage_post_delete_failed` handlers) passed raw `err.message` strings directly into structured JSON logs without `redactSensitiveText(...)`. Any downstream Postgres DSN, bearer secret, or provider credential embedded in an SDK exception would have been emitted to stdout logs. **Remediation:** Wrapped all six call sites with `redactSensitiveText(...)`.
2. **Programmatic `options.appUrl` Ignored by CORS Allowlist (Fixed Locally):** `createApp({ appUrl })` validated `options.appUrl` at production startup, yet `getAllowedOrigins()` only read `process.env.APP_URL`, risking false-positive CORS blocks (`403`) or inconsistent origin validation when initialized programmatically with an explicit `appUrl`. **Remediation:** Threaded `validatedProdAppUrl ?? options.appUrl` into `getAllowedOrigins(explicitAppUrl)` and `isOriginAllowed(...)`.

No unpatched Critical or High application-code vulnerabilities remain in the inspected source code. Live staging/production security controls (Cloud SQL SSL/socket IAM, S3/R2 public-access block policies, Resend SPF/DKIM/DMARC, Firebase Console Authorized Domains, and Secret Manager KMS separation) remain **unverified externally** (`connectivityVerified: false`).

---

## Security Architecture Review by Domain

| Security Domain | Controls Verified | Status |
| :--- | :--- | :--- |
| **Authentication & Passwords** | `crypto.scrypt` salted password hashing with `crypto.timingSafeEqual`; uniform login error; atomic single-use email verification & password-reset tokens; active session revocation on password reset; pre-hijack `409` guard between unverified password accounts and Google login; `FIREBASE_CHECK_REVOKED=true` forced in production. | **Verified (Code)** |
| **Session, CSRF & Cookies** | `HttpOnly` SHA-256-hashed server session cookies (`nf_session`), HTTPS `Secure` flag, configurable `SameSite` (`lax` recommended on standalone domains), CSRF double-submit header (`X-CSRF-Token`) checked on all state-changing routes via `crypto.timingSafeEqual`. | **Verified (Code)** |
| **CORS & HTTP Security Headers** | Strict `/api/*` origin check against request `Host`, `APP_URL` / `options.appUrl`, and `ALLOWED_ORIGINS`; `CSP_MODE=enforce` header (verified in CI `prod-csp-pg-e2e` against PG16); HSTS (`max-age=31536000; includeSubDomains`) in production; `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`. | **Verified (Code + CI PG16)** |
| **Multi-Tenant Authorization** | Composite `organization_id` foreign keys in `0001_tenant_integrity.sql`, server-derived `req.auth.activeOrganization.id` (never trusting client org IDs), role-based middleware (`server/rbac.ts`), transactional last-owner lock, and atomic invite acceptance. | **Verified (Code + CI PG16)** |
| **Rate Limiting & Abuse Protection** | Two-tier rate limiter (`server/rateLimiter.ts`): HMAC-SHA256 keyed Postgres `rate_limit_buckets` + IP throttling with `TRUST_PROXY_HOPS` validation. Production fails closed unless `RATE_LIMIT_HMAC_SECRET` (`>=32` chars, non-placeholder, distinct from `SESSION_SECRET`) is set. | **Verified (Code + Unit/CI)** |
| **File Upload & Worker Isolation** | 25 MB upload limit, strict magic-byte signature verification (rejecting spoofed extensions/MIME), bounded ZIP entry/decompression inspection (`server/fileSecurity.ts`), child-process spreadsheet worker (`server/spreadsheetWorker.mjs`) with heap and wall-clock timeouts, `Content-Disposition: inline/attachment` with filename sanitization + `Cache-Control: private, no-store`, and transactional storage deletion outbox (`0003`). | **Verified (Code + Tests)** |
| **HTML/Export & Injection Safety** | Parameterized Drizzle SQL queries (`src/db/schema.ts`); CSV formula-injection prefix escaping (`=`, `+`, `-`, `@`, `\t`, `\r`); React safe JSX text binding without raw `dangerouslySetInnerHTML` on user/extracted data; Gemini prompt-injection sanitization. | **Verified (Code + Tests)** |

---

## Dependency Audit (`npm audit --json`)

Direct execution of `npm audit --json` on 2026-12-04 reported **10 advisories (`0` critical, `6` high, `4` moderate)**:

| Package Chain | Severity | Direct Usage / Reachability Assessment |
| :--- | :--- | :--- |
| `jspdf@4.2.1 -> dompurify@3.4.18` (`GHSA-hrxw-jjj6-2g2j`) | High | `src/lib/exporters.ts` uses structured `jsPDF` + `jspdf-autotable` tables only; `doc.html()` is **never called** on supplier or user input. |
| `firebase@13.4.0 -> @firebase/firestore* -> @grpc/grpc-js` (`GHSA-m9gg-hp2v-232j`, `GHSA-f596-whhp-79r4`) | High | Client only uses `firebase/app` and `firebase/auth` (`src/lib/firebase.ts`); Firestore/gRPC runtime is unimported. |
| `firebase@13.4.0 -> @firebase/database -> faye-websocket -> websocket-driver@0.8.0` (`GHSA-7487-9gcw-9w8w`, `GHSA-v674-7268-hvqh`, `GHSA-j7r2-xppq-m353`) | High | Firebase Realtime Database is not imported or initialized anywhere in client or server code. |
| `drizzle-kit@0.31.11 -> esbuild <= 0.24.2` (`GHSA-67mh-4wv8-2f99`) | Moderate | Dev/CLI schema tooling only; production runtime executes `tsx server.ts` + compiled `dist/` assets. |

**Recommendation:** Monitor upstream `jspdf` patch releases adopting `dompurify >= 3.5.0` and prune unused Firebase SDK submodules or move `drizzle-kit` to `devDependencies` post-pilot if Cloud Run builds no longer invoke Drizzle CLI inside runtime images.

---

## PoC Verification

All findings fixed during Task 041 plus core security invariants were verified with automated, executable PoC tests in `tests/task041HardeningAndA11y.test.ts`, `tests/authSecurity.test.ts`, `tests/fileSecurity.test.ts`, and `tests/task037Hardening.test.ts`:

### PoC 1: Structured Log Secret Redaction on Email Dispatch Failure (`T041-SEC-02`)
- **Vector:** Simulated `emailProvider.send()` throwing an exception containing both a PostgreSQL connection string (`postgres://norus_user:SuperSecretPgPass123@10.0.0.5:5432/quoteflow`) and an API token (`Bearer re_test_secret_token_9876543210`) during `POST /api/auth/register` and `POST /api/auth/forgot-password`.
- **Verification (`tests/task041HardeningAndA11y.test.ts`):** Intercepted `console.warn` output and asserted `register_verification_email_failed` and `forgot_password_email_failed` emitted `[REDACTED]` while containing zero occurrence of `SuperSecretPgPass123` or `re_test_secret_token_9876543210`. **Result: PASS.**

### PoC 2: Programmatic `options.appUrl` CORS Enforcement (`T041-SEC-01`)
- **Vector:** Booted `createApp({ enableVite: false, demoMode: false, appUrl: 'https://portal.norus-pilot.example', ... })` without `APP_URL` set in `process.env` and issued requests with `Origin: https://portal.norus-pilot.example` vs `Origin: https://evil-cross-origin.example`.
- **Verification (`tests/task041HardeningAndA11y.test.ts`):** Verified allowed origin returns HTTP `200` with `Access-Control-Allow-Origin: https://portal.norus-pilot.example`, while untrusted cross-origin requests return HTTP `403 Cross-origin request blocked by CORS policy.` **Result: PASS.**

### PoC 3: Production Fail-Closed Rate-Limit & CSP Enforcement (`tests/task037Hardening.test.ts` & CI `prod-csp-pg-e2e`)
- **Vector:** Attempted `createApp()` in `NODE_ENV=production` without a distinct `>=32`-character `RATE_LIMIT_HMAC_SECRET`, and with `CSP_MODE=enforce` configured against PostgreSQL 16.
- **Verification:** Missing/shared `RATE_LIMIT_HMAC_SECRET` throws startup failure; valid distinct secret succeeds and serves enforced `Content-Security-Policy` headers (`script-src 'self' https://apis.google.com` without `unsafe-inline` scripts), confirmed both locally in unit tests and end-to-end in CI Run `#38` (`prod-csp-pg-e2e`). **Result: PASS.**
